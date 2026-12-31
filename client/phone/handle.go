package phone

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/localapi"
)

// The web app reads a space that is on the device by the routes it knows, below
// /device. The app hands such a request over as it is, and nothing listens on
// the network.

// prefix comes before a route of the engine's.
const prefix = "/device"

// passed are the headers of a request that a route may see. What says who asks
// is the server's business, not the device's, and the engine has nothing that
// a browser would have to ask about again.
var passed = []string{"Accept", "Accept-Language", "Range", "If-Range", "Content-Type", localapi.RequestHeader}

// lastWord is how long a request that ends by itself when the engine closes may
// still answer and be read.
const lastWord = time.Second

// Request is a request of the web app.
type Request struct {
	Method string
	// Path is the path with the query: /device/api/...
	Path   string
	Header map[string]string
	// Body is the whole body, nil for none. It is bytes and no stream: what may
	// be written here is text of a bounded size, a file in parts (files.go), and an
	// app has it in one piece before it hands it over. It is only read, and only until Handle returns.
	Body []byte
}

// Response is the answer. Body is a stream: the caller closes it, read to its
// end or not.
type Response struct {
	Status int
	Header map[string]string
	Body   io.ReadCloser
}

// desk is where an engine takes the requests of the web app: the account's
// (Engine) and the one of the device's own pages (Local) alike.
type desk struct {
	api      *localapi.Local
	web      http.Handler // what a request is answered by: api behind an engine's own routes
	readOnly bool         // nothing but reading is answered

	stop context.Context // ends the requests
	end  context.CancelFunc

	mu     sync.Mutex
	closed bool
	busy   sync.WaitGroup // requests, and what else has to be over before the files are closed
}

// Handle answers a request for /device/api/... from what is on the device. Only
// reading is answered without Options.Writes, and with it what writes.go lists. A
// write that is answered is on the disk. An error is no answer: the engine is
// closed, or ctx has ended, and then a write may have been made or not. The body
// ends with ctx too.
func (e *Engine) Handle(ctx context.Context, r Request) (*Response, error) { return e.handle(ctx, r) }

// enter counts somebody in until busy.Done, and says false once it is closed.
func (d *desk) enter() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.closed {
		d.busy.Add(1)
	}
	return !d.closed
}

func (d *desk) handle(ctx context.Context, r Request) (*Response, error) {
	u, err := url.ParseRequestURI(r.Path)
	if err != nil || u.Host != "" || !strings.HasPrefix(u.Path, prefix+"/api/") || path.Clean(u.Path) != strings.TrimSuffix(u.Path, "/") {
		return refuse(http.StatusNotFound, "not_found", "No such endpoint."), nil
	}
	if d.readOnly && r.Method != http.MethodGet && r.Method != http.MethodHead {
		return refuse(http.StatusForbidden, "no_permission", "Spaces on this device can only be read."), nil
	}
	target := strings.TrimPrefix(u.EscapedPath(), prefix)
	if u.RawQuery != "" {
		target += "?" + u.RawQuery
	}
	ctx, cancel := context.WithCancel(ctx)
	// The body is copied: with an end of ctx the handler may read it for longer
	// than this call takes.
	req, err := http.NewRequestWithContext(ctx, r.Method, "http://localhost"+target, bytes.NewReader(bytes.Clone(r.Body)))
	if err != nil {
		cancel()
		return nil, err
	}
	req.RequestURI = target
	for name, v := range r.Header {
		for _, p := range passed {
			if strings.EqualFold(name, p) {
				req.Header.Set(p, v)
			}
		}
	}
	if !d.enter() {
		cancel()
		return nil, ErrClosed
	}
	un := context.AfterFunc(d.stop, func() {
		// A delete of what another account left says what it freed (storage.go).
		if r.Method == http.MethodDelete && strings.HasPrefix(u.Path, prefix+"/api/storage/others/") {
			time.AfterFunc(lastWord, cancel)
			return
		}
		cancel()
	})
	in, out := io.Pipe()
	// A reader that is gone, or an end of ctx, lets the handler go.
	context.AfterFunc(ctx, func() { out.CloseWithError(context.Cause(ctx)) })
	a := &answer{header: http.Header{}, out: out, started: make(chan struct{}), noBody: r.Method == http.MethodHead}
	go func() {
		defer d.busy.Done()
		defer cancel()
		defer un()
		defer func() {
			if recover() != nil {
				out.CloseWithError(io.ErrUnexpectedEOF)
			}
			a.WriteHeader(http.StatusInternalServerError) // when nothing was said
			out.Close()
		}()
		// Not every route is the api's own, and the web app takes no answer
		// without this for the engine's.
		d.api.Mark(a, req)
		d.web.ServeHTTP(a, req)
		a.WriteHeader(http.StatusOK)
	}()
	select {
	case <-a.started:
	case <-ctx.Done():
		// The handler may have ended, and its answer be there.
		select {
		case <-a.started:
		default:
			in.Close()
			return nil, ctx.Err()
		}
	}
	return &Response{Status: a.status, Header: a.sent, Body: &body{in, cancel}}, nil
}

type body struct {
	*io.PipeReader
	cancel context.CancelFunc
}

func (b *body) Close() error {
	b.cancel()
	return b.PipeReader.Close()
}

// answer is the http.ResponseWriter of a request.
type answer struct {
	header  http.Header
	out     *io.PipeWriter
	noBody  bool
	once    sync.Once
	started chan struct{} // closed when the two below are set
	status  int
	sent    map[string]string
}

func (a *answer) Header() http.Header { return a.header }

func (a *answer) WriteHeader(status int) {
	if status < 200 {
		return
	}
	a.once.Do(func() {
		a.status, a.sent = status, map[string]string{}
		for name, v := range a.header {
			if name != "Set-Cookie" {
				a.sent[name] = strings.Join(v, ", ")
			}
		}
		close(a.started)
	})
}

func (a *answer) Write(b []byte) (int, error) {
	a.WriteHeader(http.StatusOK)
	if a.noBody {
		return len(b), nil
	}
	return a.out.Write(b)
}

// refuse is an answer of the engine's own, in the form of the API's.
func refuse(status int, code, msg string) *Response {
	b, err := json.Marshal(localapi.ErrorBody{Error: code, Message: msg})
	if err != nil {
		panic(errors.Join(errors.New("phone: a refusal cannot be written"), err))
	}
	return &Response{Status: status, Header: map[string]string{"Content-Type": "application/json", "Cache-Control": "no-store", http.CanonicalHeaderKey(localapi.APIHeader): "1"}, Body: io.NopCloser(bytes.NewReader(b))}
}
