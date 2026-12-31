package copies

// The server over HTTP: JSON, a tar of attachments, and Git's own protocol for
// the fetch. Every name of the wire is in this file.

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

const (
	// answerTimeout bounds a request that sends and brings little.
	answerTimeout = 30 * time.Second
	// sendIdle and filesIdle bound the time in which nothing moves while a
	// change or a file is sent, and while attachments come: how long the whole
	// takes is up to the line. After a change the server may push it to a remote
	// of its own before it answers, and what is sent is in the system's buffers
	// long before it is there.
	sendIdle  = 5 * time.Minute
	filesIdle = 2 * time.Minute
	// maxAnswer bounds a JSON answer.
	maxAnswer = 32 << 20
	// maxApplied bounds that to an apply, which may have every text that was sent,
	// merged, and written as JSON.
	maxApplied = 2 * space.MaxApplyText
)

type httpUpstream struct {
	origin string
	cred   Credential
	client *http.Client
	now    func() time.Time
	says   string // ClientHeader's value
	// install is InstallHeader's value, "" while it is not known whose token it is.
	install string
	// stop ends the requests when the service closes.
	stop                context.Context
	sendIdle, filesIdle time.Duration
}

// ParseOrigin checks the address of a server and returns its origin. Only
// https, except to this machine itself, or with unsafe (tests).
func ParseOrigin(raw string, unsafe bool) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.Trim(u.Path, "/") != "" {
		return "", errors.New("that is not the address of a server")
	}
	switch h := u.Hostname(); {
	case u.Scheme == "https":
	case u.Scheme == "http" && (unsafe || h == "localhost" || h == "127.0.0.1" || h == "::1"):
	default:
		return "", errors.New("the address of a server begins with https://")
	}
	return strings.ToLower(u.Scheme + "://" + u.Host), nil
}

func newHTTPUpstream(stop context.Context, origin string, cred Credential, rt http.RoundTripper, now func() time.Time) *httpUpstream {
	return &httpUpstream{origin: origin, cred: cred, now: now, stop: stop, sendIdle: sendIdle, filesIdle: filesIdle, client: &http.Client{Transport: rt,
		// The token is for this origin only: a redirect is an answer that is
		// not the server's.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

type wireError struct {
	Error   string   `json:"error"`
	Message string   `json:"message"`
	Path    string   `json:"path"`
	Allowed []string `json:"allowed"`
	Copies  *string  `json:"copies"`
	Remove  []string `json:"remove"`
	Files   []struct {
		Page string `json:"page"`
		Path string `json:"path"`
	} `json:"files"`
}

// send makes one request with a token. body is asked for again when the token
// was refused and there is a fresh one. The caller closes the answer's body;
// an answer that is not 2xx is an error. moved, when not nil, is called for
// each piece that goes or comes.
func (h *httpUpstream) send(ctx context.Context, moved func(), method, path, ctype string, body func() (io.ReadCloser, int64, error)) (*http.Response, error) {
	var last string
	for try := 0; ; try++ {
		tok, err := h.cred.Token(ctx, try > 0)
		if err != nil {
			var ended *Ended
			if errors.As(err, &ended) {
				return nil, ended
			}
			if errors.As(err, new(*Unavailable)) {
				return nil, err // it says when to come again
			}
			return nil, offline(err)
		}
		req, err := http.NewRequestWithContext(ctx, method, h.origin+path, nil)
		if err != nil {
			return nil, err
		}
		if body != nil {
			rc, n, err := body()
			if err != nil {
				return nil, err
			}
			req.Body, req.ContentLength = watched{rc, moved}, n
			req.Header.Set("Content-Type", ctype)
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Accept", "application/json")
		if h.says != "" {
			req.Header.Set(ClientHeader, h.says)
		}
		if h.install != "" {
			req.Header.Set(InstallHeader, h.install)
		}
		resp, err := h.client.Do(req)
		if err != nil {
			return nil, offline(scrubbed(err, tok))
		}
		if resp.StatusCode/100 == 2 {
			if !ours(resp) {
				resp.Body.Close()
				return nil, offline(fmt.Errorf("what answered (%d) is not the server", resp.StatusCode))
			}
			resp.Body = watched{resp.Body, moved}
			return resp, nil
		}
		err = h.refused(resp)
		resp.Body.Close()
		if resp.StatusCode == http.StatusUnauthorized && try == 0 {
			last = tok
			if next, terr := h.cred.Token(ctx, true); terr == nil && next != last {
				continue
			} else if ended := new(Ended); errors.As(terr, &ended) && (ended.Copies != "" || len(ended.Remove) > 0 || !errors.As(err, new(*Ended))) {
				return nil, ended // one that says nothing of the copies leaves the server's word
			}
		}
		return nil, err
	}
}

// watched is a body that says when something of it is read.
type watched struct {
	io.ReadCloser
	moved func()
}

func (w watched) Read(p []byte) (int, error) {
	n, err := w.ReadCloser.Read(p)
	if n > 0 && w.moved != nil {
		w.moved()
	}
	return n, err
}

// ours reports whether the server itself answered: it marks every answer. A
// network's sign-in page, or a proxy, is no answer, whatever it says.
func ours(resp *http.Response) bool { return resp.Header.Get(localapi.APIHeader) == "1" }

func scrubbed(err error, tok string) error {
	return errors.New(strings.ReplaceAll(gitstore.Scrub(err.Error()), tok, "***"))
}

// maxRefused is how much is read of a refusal: one that names every file of the
// largest change is a few megabytes.
const maxRefused = 16 << 20

// refused reads an answer that is not a success.
func (h *httpUpstream) refused(resp *http.Response) error {
	after := retryAfter(resp.Header.Get("Retry-After"), h.now())
	var e wireError
	ct, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	data, rerr := io.ReadAll(io.LimitReader(resp.Body, maxRefused))
	well := rerr == nil && ct == "application/json" && json.Unmarshal(data, &e) == nil && e.Error != ""
	switch {
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode/100 == 5 && resp.StatusCode != http.StatusInsufficientStorage:
		if !well {
			e.Error = "no reason given"
		}
		return &Unavailable{Status: resp.StatusCode, RetryAfter: after, Err: fmt.Errorf("%d %s", resp.StatusCode, e.Error)}
	case !well || !ours(resp) || resp.StatusCode/100 == 3:
		return &Unavailable{Offline: true, TooLarge: resp.StatusCode == http.StatusRequestEntityTooLarge, RetryAfter: after, Err: fmt.Errorf("what answered (%d) is not the server", resp.StatusCode)}
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden && (e.Copies != nil || len(e.Remove) > 0) {
		ended := &Ended{Remove: e.Remove, Code: e.Error, Msg: e.Message}
		if e.Copies != nil {
			ended.Copies = *e.Copies
		}
		return ended
	}
	re := &Refusal{Status: resp.StatusCode, Code: e.Error, Msg: e.Message, Path: e.Path, Allowed: e.Allowed, RetryAfter: after}
	for _, f := range e.Files {
		re.Files = append(re.Files, RefusedFile{Page: f.Page, Path: f.Path})
	}
	return re
}

// retryAfter reads the header, in seconds or as a date; 0 for none. A day is
// the most that is believed.
func retryAfter(v string, now time.Time) time.Duration {
	v = strings.TrimSpace(v)
	var d time.Duration
	if n, err := strconv.Atoi(v); err == nil {
		d = time.Duration(min(n, 86400)) * time.Second
	} else if t, err := http.ParseTime(v); err == nil {
		d = t.Sub(now)
	}
	return max(0, min(d, 24*time.Hour))
}

// call sends in (nil for no body) as JSON and reads the answer into out (nil
// when it does not matter).
func (h *httpUpstream) call(ctx context.Context, timeout time.Duration, method, path string, in, out any) error {
	ctx, cancel := h.within(ctx, timeout)
	defer cancel()
	return h.exchange(ctx, nil, method, path, in, out, maxAnswer)
}

func (h *httpUpstream) exchange(ctx context.Context, moved func(), method, path string, in, out any, most int64) error {
	var body func() (io.ReadCloser, int64, error)
	if in != nil {
		data, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = func() (io.ReadCloser, int64, error) {
			return io.NopCloser(bytes.NewReader(data)), int64(len(data)), nil
		}
	}
	resp, err := h.send(ctx, moved, method, path, "application/json", body)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if out == nil {
		io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		return nil
	}
	if ct, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type")); ct != "application/json" {
		return offline(fmt.Errorf("the answer is %q, not JSON", ct))
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, most))
	if err != nil {
		return offline(err)
	}
	if err := json.Unmarshal(data, out); err != nil {
		return offline(errors.New("the answer cannot be read"))
	}
	return nil
}

func (h *httpUpstream) within(ctx context.Context, d time.Duration) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithTimeout(ctx, d)
	if h.stop == nil {
		return ctx, cancel
	}
	un := context.AfterFunc(h.stop, cancel)
	return ctx, func() { un(); cancel() }
}

// moving is a context that ends when nothing has moved for idle, which moved is
// to be told of.
func (h *httpUpstream) moving(ctx context.Context, idle time.Duration) (c context.Context, moved func(), done func()) {
	ctx, cancel := context.WithCancel(ctx)
	t := time.AfterFunc(idle, cancel)
	un := func() bool { return true }
	if h.stop != nil {
		un = context.AfterFunc(h.stop, cancel)
	}
	return ctx, func() { t.Reset(idle) }, func() { t.Stop(); un(); cancel() }
}

func (h *httpUpstream) Session(ctx context.Context) (Session, error) {
	var a struct {
		User struct {
			ID          string `json:"id"`
			DisplayName string `json:"displayName"`
		} `json:"user"`
	}
	if err := h.call(ctx, answerTimeout, "GET", "/api/session", nil, &a); err != nil {
		return Session{}, err
	}
	if a.User.ID == "" {
		return Session{}, offline(errors.New("the server does not say whose sign-in this is"))
	}
	return Session{Person: a.User.ID, Name: a.User.DisplayName}, nil
}

type wireCopy struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Branch      string `json:"branch"`
	Personal    bool   `json:"personal"`
	Role        string `json:"role"`
	State       string `json:"state"`
	Permissions struct {
		Write bool `json:"write"`
	} `json:"permissions"`
	Sizes *struct {
		Text        int64 `json:"text"`
		Attachments int64 `json:"attachments"`
		History     int64 `json:"history"`
	} `json:"sizes"`
	Attachments string `json:"attachments"`
	MaxFile     int64  `json:"maxFileBytes"`
	// AttachmentTypes is what may be attached.
	AttachmentTypes []string `json:"attachmentTypes"`
}

func (w wireCopy) info() Info {
	i := Info{Space: w.ID, Name: w.Name, Branch: w.Branch, Personal: w.Personal, Role: w.Role, Write: w.Permissions.Write, State: w.State, Assets: w.Attachments, MaxFile: w.MaxFile, AttachmentTypes: w.AttachmentTypes}
	if w.Sizes != nil {
		i.Known, i.Text, i.Attachments, i.History = true, w.Sizes.Text, w.Sizes.Attachments, w.Sizes.History
	}
	return i
}

func (h *httpUpstream) List(ctx context.Context) ([]Info, error) {
	var a struct {
		Copies []wireCopy `json:"copies"`
	}
	if err := h.call(ctx, answerTimeout, "GET", "/api/app/copies", nil, &a); err != nil {
		return nil, err
	}
	out := make([]Info, 0, len(a.Copies))
	for _, c := range a.Copies {
		out = append(out, c.info())
	}
	return out, nil
}

func (h *httpUpstream) Info(ctx context.Context, space string) (Info, error) {
	var a wireCopy
	if err := h.call(ctx, answerTimeout, "GET", "/api/app/copies/"+url.PathEscape(space), nil, &a); err != nil {
		return Info{}, err
	}
	if a.ID != space {
		return Info{}, offline(errors.New("the answer is not about the space asked for"))
	}
	return a.info(), nil
}

func (h *httpUpstream) Register(ctx context.Context, space, install, device string) error {
	return h.call(ctx, answerTimeout, "PUT", "/api/app/copies/"+url.PathEscape(space), map[string]string{"install": install, "deviceName": device}, nil)
}

func (h *httpUpstream) Unregister(ctx context.Context, space, install string) error {
	return h.call(ctx, answerTimeout, "DELETE", "/api/app/copies/"+url.PathEscape(space), map[string]string{"install": install}, nil)
}

func (h *httpUpstream) Heads(ctx context.Context, ask []Ask) ([]Head, error) {
	type q struct {
		ID     string `json:"id"`
		Unsent int    `json:"unsent"`
	}
	in := struct {
		Spaces []q `json:"spaces"`
	}{Spaces: []q{}}
	for _, a := range ask {
		in.Spaces = append(in.Spaces, q{a.Space, a.Unsent})
	}
	var a struct {
		Spaces []struct {
			ID     string  `json:"id"`
			Tip    *string `json:"tip"`
			Role   string  `json:"role"`
			State  string  `json:"state"`
			Reason string  `json:"reason"`
			Rules  string  `json:"rules"`
		} `json:"spaces"`
	}
	if err := h.call(ctx, answerTimeout, "POST", "/api/app/copies/heads", in, &a); err != nil {
		return nil, err
	}
	var out []Head
	for _, s := range a.Spaces {
		hd := Head{Space: s.ID, Role: s.Role, State: s.State, Reason: s.Reason, Rules: s.Rules}
		if s.Tip != nil && isCommit(*s.Tip) {
			hd.Tip = *s.Tip
		}
		out = append(out, hd)
	}
	return out, nil
}

func (h *httpUpstream) ConfirmRemoved(ctx context.Context, install string, spaces []string) error {
	in := map[string]any{"install": install}
	if len(spaces) == 0 {
		in["all"] = true
	} else {
		in["spaces"] = spaces
	}
	return h.call(ctx, answerTimeout, "POST", "/api/app/copies/removed", in, nil)
}

func (h *httpUpstream) Fetch(space string) string {
	return h.origin + "/api/app/git/" + url.PathEscape(space)
}

func (h *httpUpstream) Stage(ctx context.Context, sum string, size int64, open func() (io.ReadCloser, error)) error {
	p := "/api/app/blobs/" + url.PathEscape(sum)
	ctx, moved, done := h.moving(ctx, h.sendIdle)
	defer done()
	resp, err := h.send(ctx, moved, "HEAD", p, "", nil)
	if err == nil {
		resp.Body.Close()
		return nil
	}
	// A HEAD has no body to say why: only the PUT's answer counts.
	resp, err = h.send(ctx, moved, "PUT", p, "application/octet-stream", func() (io.ReadCloser, int64, error) {
		rc, err := open()
		return rc, size, err
	})
	if err != nil {
		return err
	}
	resp.Body.Close()
	return nil
}

func (h *httpUpstream) Apply(ctx context.Context, space string, c Change) (Applied, error) {
	type base struct {
		Commit  string  `json:"commit"`
		Path    string  `json:"path"`
		Blob    string  `json:"blob,omitempty"`
		Change  string  `json:"change,omitempty"`
		Content *string `json:"content,omitempty"`
	}
	type file struct {
		Page    string  `json:"page,omitempty"`
		Path    string  `json:"path,omitempty"`
		Content *string `json:"content,omitempty"`
		SHA256  string  `json:"sha256,omitempty"`
		Deleted bool    `json:"deleted,omitempty"`
		Base    *base   `json:"base,omitempty"`
	}
	in := struct {
		Form   int    `json:"form"`
		Change string `json:"change"`
		Files  []file `json:"files"`
	}{ApplyForm, c.ID, make([]file, 0, len(c.Files))}
	text := func(b []byte) *string { s := string(b); return &s }
	for _, f := range c.Files {
		w := file{Page: f.Page, Path: f.Path, SHA256: f.SHA256, Deleted: f.Delete}
		if f.Data != nil && !f.Delete {
			w.Content = text(f.Data)
		}
		if b := f.Base; b != nil {
			w.Base = &base{Commit: b.Commit, Path: b.Path, Blob: b.Blob, Change: b.Change}
			if b.Change != "" {
				w.Base.Content = text(b.Content)
			}
		}
		in.Files = append(in.Files, w)
	}
	var a struct {
		Commit string `json:"commit"`
		Files  []struct {
			Page    string  `json:"page"`
			Path    string  `json:"path"`
			Blob    string  `json:"blob"`
			Deleted bool    `json:"deleted"`
			Content *string `json:"content"`
		} `json:"files"`
		Conflicts []json.RawMessage `json:"conflicts"`
		Written   int               `json:"written"`
	}
	ctx, moved, done := h.moving(ctx, h.sendIdle)
	defer done()
	if err := h.exchange(ctx, moved, "POST", "/api/app/spaces/"+url.PathEscape(space)+"/apply", in, &a, maxApplied); err != nil {
		return Applied{}, err
	}
	if !isCommit(a.Commit) {
		return Applied{}, offline(errors.New("the answer names no commit"))
	}
	out := Applied{Commit: a.Commit, Files: make([]filestore.AnsweredFile, len(a.Files)), Conflicts: make([]Conflict, len(a.Conflicts)), Written: a.Written}
	for i, f := range a.Files {
		out.Files[i] = filestore.AnsweredFile{Page: f.Page, Path: f.Path, Blob: f.Blob, Deleted: f.Deleted}
		if f.Content != nil {
			out.Files[i].Text = []byte(*f.Content)
		}
	}
	for i, c := range a.Conflicts {
		if json.Unmarshal(c, &out.Conflicts[i]) != nil {
			out.Conflicts[i] = Conflict{} // of a later server: it counts as one, and no more is known
		}
	}
	return out, nil
}

func (h *httpUpstream) Files(ctx context.Context, space string, paths []string, each func(string, int64, io.Reader) error) error {
	outer := ctx
	ctx, moved, done := h.moving(ctx, h.filesIdle)
	defer done()
	in, err := json.Marshal(map[string]any{"paths": paths})
	if err != nil {
		return err
	}
	resp, err := h.send(ctx, moved, "POST", "/api/app/spaces/"+url.PathEscape(space)+"/files", "application/json", func() (io.ReadCloser, int64, error) {
		return io.NopCloser(bytes.NewReader(in)), int64(len(in)), nil
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if ct, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type")); ct != "application/x-tar" {
		return offline(fmt.Errorf("the answer is %q, not files", ct))
	}
	asked := map[string]bool{}
	for _, p := range paths {
		asked[p] = true
	}
	tr := tar.NewReader(resp.Body)
	for {
		hd, err := tr.Next()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return offline(err)
		}
		if hd.Typeflag != tar.TypeReg || !asked[hd.Name] {
			continue // never a place the answer chose
		}
		if err := each(hd.Name, hd.Size, tr); err != nil {
			if ctx.Err() != nil && outer.Err() == nil {
				return offline(err)
			}
			return err
		}
	}
}

func isCommit(s string) bool {
	if len(s) != 40 {
		return false
	}
	for _, c := range s {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}
