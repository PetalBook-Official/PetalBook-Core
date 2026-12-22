// Package unreliable is a server for tests that misbehaves on purpose. It
// stands between a client and a PetalBook server, as a bad network, a portal or
// a broken proxy does, passes requests on, and treats those a Fault names as the
// fault says: it hangs, trickles, cuts and resets, answers in the server's
// place, or hands a request on long after the caller has gone.
//
// Tests in Go use New. Other programs run scripts/unreliable and set the faults
// with requests to ControlPath. Every client of PetalBook is tried against this
// one server, so that a network fails in the same ways for all of them.
package unreliable

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ControlPath is where a program that is not in Go reads and sets the faults:
// GET answers {"faults": […], "requests": […]}, PUT takes a list of faults in
// place of those there are, DELETE removes them all and what was noted.
const ControlPath = "/.unreliable"

// Kind is how a request is treated.
type Kind string

const (
	// Hang gives no answer at all; the connection stays open.
	Hang Kind = "hang"
	// Stall sends the headers and Bytes of the body, then nothing more.
	Stall Kind = "stall"
	// Trickle sends the headers at once and the body a byte each Every.
	Trickle Kind = "trickle"
	// Cut sends the headers and Bytes of the body, then closes the connection.
	Cut Kind = "cut"
	// Reset resets the connection with no answer.
	Reset Kind = "reset"
	// Redirect sends the caller to a sign-in page elsewhere.
	Redirect Kind = "redirect"
	// Portal answers 200 with a sign-in page, as the network of a hotel does.
	Portal Kind = "portal"
	// Answer answers with Status and Body, and none of the server's headers.
	Answer Kind = "answer"
	// Late resets the connection at once, and passes the request on after Delay.
	Late Kind = "late"
)

// Fault is what happens to some requests.
type Fault struct {
	Kind Kind `json:"kind"`
	// Method and Path name the requests: every method when empty, and every path
	// that begins with Path.
	Method string `json:"method,omitempty"`
	Path   string `json:"path,omitempty"`
	// Times is how many requests it happens to; all of them when 0.
	Times int `json:"times,omitempty"`
	// Deliver passes the request on to the server before the fault, for the
	// kinds that would not (Hang, Reset, Redirect, Portal, Answer): what is lost is
	// then the answer and not the request.
	Deliver bool `json:"deliver,omitempty"`
	// Bytes is how much of the body goes out before a Stall or a Cut.
	Bytes int `json:"bytes,omitempty"`
	// EveryMS is the wait before each byte of a Trickle, DelayMS that of Late, in
	// milliseconds.
	EveryMS int `json:"everyMs,omitempty"`
	DelayMS int `json:"delayMs,omitempty"`
	// Status, Type and Body are an Answer; 200 when Status is 0, and
	// application/json when Type is empty.
	Status int    `json:"status,omitempty"`
	Type   string `json:"type,omitempty"`
	Body   string `json:"body,omitempty"`
}

// Seen is a request that arrived.
type Seen struct {
	Method string `json:"method"`
	Path   string `json:"path"`
	// ID is its PetalBook-Request.
	ID string `json:"id,omitempty"`
	// Fault is what it met; "" when it was passed on.
	Fault Kind `json:"fault,omitempty"`
}

// Server is the misbehaving server. Its zero value is not usable; see New.
type Server struct {
	target *url.URL
	proxy  *httputil.ReverseProxy
	http   *http.Client

	mu     sync.Mutex
	faults []Fault
	seen   []Seen
	// ctx ends with Close: what hangs is let go, and what is late is not sent.
	ctx    context.Context
	cancel context.CancelFunc
	late   sync.WaitGroup
}

// New stands in front of the server at target ("http://127.0.0.1:8080").
func New(target string) (*Server, error) {
	u, err := url.Parse(target)
	if err != nil {
		return nil, err
	}
	s := &Server{target: u}
	s.ctx, s.cancel = context.WithCancel(context.Background())
	// A connection for each request: one of them broken says nothing of the next.
	tr := &http.Transport{DisableKeepAlives: true, DisableCompression: true}
	s.http = &http.Client{Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	s.proxy = &httputil.ReverseProxy{Transport: tr, FlushInterval: -1, Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(u)
		p.Out.Host = p.In.Host // the server judges the origin of a page by it
	}}
	return s, nil
}

// Set puts faults in place of those there are. The first that names a request
// is what it meets.
func (s *Server) Set(faults ...Fault) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.faults = append([]Fault(nil), faults...)
}

// Seen is every request that arrived, in order.
func (s *Server) Seen() []Seen {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Seen(nil), s.seen...)
}

// Close lets go of what hangs and waits for what is late. Call it before the
// http.Server in front of it is closed, which waits for its requests.
func (s *Server) Close() {
	s.cancel()
	s.late.Wait()
}

// fault is what the request meets.
func (s *Server) fault(r *http.Request) (Fault, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	seen := Seen{Method: r.Method, Path: r.URL.RequestURI(), ID: r.Header.Get("PetalBook-Request")}
	defer func() { s.seen = append(s.seen, seen) }()
	for i, f := range s.faults {
		if f.Method != "" && f.Method != r.Method || !strings.HasPrefix(r.URL.Path, f.Path) {
			continue
		}
		seen.Fault = f.Kind
		if f.Times == 1 {
			s.faults = append(s.faults[:i:i], s.faults[i+1:]...)
		} else if f.Times > 1 {
			s.faults[i].Times--
		}
		return f, true
	}
	return Fault{}, false
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == ControlPath {
		s.control(w, r)
		return
	}
	f, ok := s.fault(r)
	if !ok {
		s.proxy.ServeHTTP(w, r)
		return
	}
	switch f.Kind {
	case Stall, Trickle, Cut:
		resp, body, err := s.pass(r.Context(), r, r.Body)
		if err != nil {
			reset(w)
			return
		}
		s.broken(w, f, resp, body)
		return
	case Late:
		body, err := io.ReadAll(r.Body)
		if err != nil {
			reset(w)
			return
		}
		late := r.Clone(s.ctx)
		s.late.Add(1)
		go func() {
			defer s.late.Done()
			if s.wait(s.ctx, time.Duration(f.DelayMS)*time.Millisecond) {
				_, _, _ = s.pass(s.ctx, late, bytes.NewReader(body))
			}
		}()
		reset(w)
		return
	}
	if f.Deliver {
		if _, _, err := s.pass(s.ctx, r, r.Body); err != nil {
			reset(w)
			return
		}
	} else {
		_, _ = io.Copy(io.Discard, r.Body)
	}
	switch f.Kind {
	case Reset:
		reset(w)
	case Redirect:
		http.Redirect(w, r, "http://portal.invalid/sign-in", http.StatusFound)
	case Portal:
		give(w, http.StatusOK, "text/html; charset=utf-8", "<!doctype html><title>Welcome</title><p>Sign in to use this network.</p>")
	case Answer:
		if f.Type == "" {
			f.Type = "application/json"
		}
		if f.Status == 0 {
			f.Status = http.StatusOK
		}
		give(w, f.Status, f.Type, f.Body)
	default: // Hang
		s.hang(r)
	}
}

// pass sends the request to the server and reads its whole answer.
func (s *Server) pass(ctx context.Context, r *http.Request, body io.Reader) (*http.Response, []byte, error) {
	u := *r.URL
	u.Scheme, u.Host = s.target.Scheme, s.target.Host
	out, err := http.NewRequestWithContext(ctx, r.Method, u.String(), body)
	if err != nil {
		return nil, nil, err
	}
	out.Header, out.Host, out.ContentLength = r.Header.Clone(), r.Host, r.ContentLength
	if r.ContentLength == 0 {
		out.Body = http.NoBody
	}
	resp, err := s.http.Do(out)
	if err != nil {
		return nil, nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	return resp, b, err
}

// broken sends the server's answer in one of the ways it does not arrive.
func (s *Server) broken(w http.ResponseWriter, f Fault, resp *http.Response, body []byte) {
	conn, _, err := http.NewResponseController(w).Hijack()
	if err != nil {
		panic(http.ErrAbortHandler)
	}
	defer conn.Close()
	var head bytes.Buffer
	head.WriteString("HTTP/1.1 " + strconv.Itoa(resp.StatusCode) + " " + http.StatusText(resp.StatusCode) + "\r\n")
	h := resp.Header.Clone()
	h.Set("Content-Length", strconv.Itoa(len(body)))
	h.Set("Connection", "close")
	_ = h.Write(&head)
	head.WriteString("\r\n")
	if _, err := conn.Write(head.Bytes()); err != nil {
		return
	}
	if f.Kind == Trickle {
		for i := range body {
			if !s.wait(s.ctx, time.Duration(f.EveryMS)*time.Millisecond) {
				return
			}
			if _, err := conn.Write(body[i : i+1]); err != nil {
				return
			}
		}
		return
	}
	_, _ = conn.Write(body[:min(max(f.Bytes, 0), len(body))])
	if f.Kind == Stall {
		// Until the caller hangs up, or Close.
		gone := make(chan struct{})
		go func() { _, _ = io.Copy(io.Discard, conn); close(gone) }()
		select {
		case <-gone:
		case <-s.ctx.Done():
		}
	}
}

func (s *Server) hang(r *http.Request) {
	select {
	case <-r.Context().Done():
	case <-s.ctx.Done():
	}
	panic(http.ErrAbortHandler)
}

// wait reports false when ctx ended first.
func (s *Server) wait(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}

func give(w http.ResponseWriter, status int, contentType, body string) {
	if status != http.StatusNoContent && status != http.StatusNotModified {
		w.Header().Set("Content-Type", contentType)
	}
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// reset closes the connection so that the caller sees it reset, not closed.
func reset(w http.ResponseWriter) {
	conn, _, err := http.NewResponseController(w).Hijack()
	if err != nil {
		panic(http.ErrAbortHandler) // HTTP/2: the stream is reset
	}
	if c, ok := conn.(*net.TCPConn); ok {
		_ = c.SetLinger(0)
	}
	_ = conn.Close()
}

func (s *Server) control(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
	case http.MethodPut:
		var faults []Fault
		if err := json.NewDecoder(r.Body).Decode(&faults); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		s.Set(faults...)
	case http.MethodDelete:
		s.mu.Lock()
		s.faults, s.seen = nil, nil
		s.mu.Unlock()
	default:
		http.Error(w, "GET, PUT or DELETE", http.StatusMethodNotAllowed)
		return
	}
	s.mu.Lock()
	out, err := json.Marshal(struct {
		Faults   []Fault `json:"faults"`
		Requests []Seen  `json:"requests"`
	}{append([]Fault{}, s.faults...), append([]Seen{}, s.seen...)})
	s.mu.Unlock()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(out)
}
