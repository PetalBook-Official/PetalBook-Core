package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/spf13/cobra"

	"petalbook.app/core/client/cmdenv"
	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/datalock"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/phone"
	"petalbook.app/core/client/phone/wire"
)

// "account" is the engine of the phones' apps (client/phone) for a desktop
// shell: one signed-in person's kept spaces, over loopback. It is started as
// --app-launch of serve is (launch.go): the secret on stdin, the ready line on
// stdout, and the end of stdin stops it. Every request carries the secret as a
// bearer token. The page's requests are below /device/api; the shell's calls are
// below /account. After the ready line, stdout carries the engine's requests for
// a token and its word that the state changed, one JSON object in a line
// (docs/api.md, "The engine of an account").

const (
	// desktopCacheLimit bounds the attachments kept of an account.
	desktopCacheLimit = 1 << 30
	// tokenWait bounds one request for a token.
	tokenWait = 30 * time.Second
	// accountEnd bounds the closing of the account, and after it of the server.
	accountEnd = 10 * time.Second
	// maxControlBody bounds the body of a call of the shell's.
	maxControlBody = 1 << 20
)

type accountConfig struct {
	dir, listen string
	lockWait    time.Duration
	stdin       io.Reader
	stdout      io.Writer
	logger      *slog.Logger
}

func newAccount() *cobra.Command {
	var c accountConfig
	var appLaunch bool
	cmd := &cobra.Command{
		Use:   "account",
		Short: "Keep one signed-in account's spaces on this device, for a desktop app",
		Long: `Keep spaces of one person of one PetalBook server in the folder --dir, so that
a desktop app can read and write them without a network. Only a desktop shell
can run it: it needs --app-launch, and every request needs the launch secret
(see docs/api.md).`,
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if !appLaunch {
				return errors.New("account is run by a desktop app, with --app-launch")
			}
			c.logger = slog.New(slog.NewTextHandler(cmd.ErrOrStderr(), nil))
			c.stdin, c.stdout = cmd.InOrStdin(), cmd.OutOrStdout()
			ctx, stop := signal.NotifyContext(cmd.Context(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			return runAccount(ctx, c)
		},
	}
	f := cmd.Flags()
	f.StringVar(&c.dir, "dir", "", "the folder of the accounts (created if missing)")
	f.StringVar(&c.listen, "listen", "127.0.0.1:0", "loopback address to listen on")
	f.DurationVar(&c.lockWait, "lock-wait", defaultLockWait, "how long to wait for another process that is using the folder to stop, before giving up")
	f.BoolVar(&appLaunch, "app-launch", false, "run as the child of a desktop shell (see docs/api.md)")
	_ = f.MarkHidden("app-launch")
	return cmd
}

// runAccount runs until ctx is cancelled or stdin ends. Then it takes no more
// requests but the answers to its own for a token, which the closing of the
// account still needs to send what it can, and stops listening last.
func runAccount(ctx context.Context, c accountConfig) error {
	if c.dir == "" {
		return errors.New("give the folder of the accounts with --dir")
	}
	if c.lockWait < 0 {
		return errors.New("--lock-wait must not be negative")
	}
	if !cmdenv.IsLoopback(c.listen) {
		return fmt.Errorf("refusing to listen on %s; listen on 127.0.0.1", c.listen)
	}
	defer outliveShell()()
	secret, rest, err := readLaunchSecret(c.stdin)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		io.Copy(io.Discard, rest)
		cancel()
	}()
	if err := os.MkdirAll(c.dir, 0o700); err != nil {
		return err
	}
	// An engine of an app that was killed may still be closing.
	release, err := datalock.Acquire(ctx, c.dir, c.lockWait, c.logger)
	if err != nil {
		return err
	}
	defer release()
	ln, err := net.Listen("tcp", c.listen)
	if err != nil {
		return err
	}
	defer ln.Close()
	a := newAccountServer(ctx, c, secret)
	srv := &http.Server{Handler: a, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute}
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	if err := writeReady(c.stdout, ln.Addr().String()); err != nil {
		return fmt.Errorf("telling the shell the engine is ready: %w", err)
	}
	var serveErr error
	select {
	case <-ctx.Done():
	case serveErr = <-errc:
		cancel()
	}
	err = a.close()
	shut, end := context.WithTimeout(context.Background(), accountEnd)
	defer end()
	if serr := srv.Shutdown(shut); serr != nil {
		srv.Close()
	}
	return errors.Join(serveErr, err)
}

// accountServer is the engine of an account over HTTP, and the engine's Host.
type accountServer struct {
	// ctx ends when the process is to stop, and every call of the shell's with it.
	// A call ends too when the shell gives up on it.
	ctx       context.Context
	dir       string
	secret    string
	log       *slog.Logger
	transport *http.Transport
	proxy     atomic.Pointer[proxyOf]

	// turn is held by every call that opens, closes or deletes an account.
	turn     chan struct{}
	mu       sync.Mutex
	e        *phone.Engine
	stopping bool
	// leaving ends the sign-outs under way, by number.
	leaving map[int64]context.CancelFunc
	leaves  int64

	outMu sync.Mutex
	out   io.Writer

	askMu sync.Mutex
	last  int64
	asks  map[int64]chan wire.TokenAnswer
}

func newAccountServer(ctx context.Context, c accountConfig, secret string) *accountServer {
	a := &accountServer{ctx: ctx, dir: c.dir, secret: secret, log: c.logger, out: c.stdout,
		turn: make(chan struct{}, 1), leaving: map[int64]context.CancelFunc{}, asks: map[int64]chan wire.TokenAnswer{}}
	a.transport = http.DefaultTransport.(*http.Transport).Clone()
	a.transport.Proxy = func(r *http.Request) (*url.URL, error) {
		if localapi.LoopbackHost(r.URL.Host) {
			return nil, nil
		}
		return (*a.proxy.Load())(r)
	}
	a.setProxy("")
	return a
}

// proxyOf says which proxy a request goes through, nil for none.
type proxyOf func(*http.Request) (*url.URL, error)

var errProxy = errors.New("the proxy that the system names is of no kind that can be used")

// setProxy takes what the system names for the server: "" for the
// environment's, "direct" for none, or an address of a proxy. With one of another
// kind the server is not reached, as without a network: what is on the device needs
// none, and nothing goes past a proxy that the system asks for.
func (a *accountServer) setProxy(s string) {
	var p proxyOf
	switch u, err := url.Parse(s); {
	case s == "":
		p = http.ProxyFromEnvironment
	case s == "direct":
		p = func(*http.Request) (*url.URL, error) { return nil, nil }
	case err == nil && u.Host != "" && slices.Contains([]string{"http", "https", "socks5", "socks5h"}, u.Scheme):
		p = http.ProxyURL(u)
	default:
		a.log.Warn("the server is not reached", "error", errProxy) // the address may have a password in it
		p = func(*http.Request) (*url.URL, error) { return nil, errProxy }
	}
	a.proxy.Store(&p)
	a.transport.CloseIdleConnections()
}

func (a *accountServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !bearer(r, a.secret) || !localapi.LoopbackHost(r.Host) {
		refuseLaunch(w)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/device/") {
		a.page(w, r)
		return
	}
	name, ok := strings.CutPrefix(r.URL.Path, "/account/")
	if !ok {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such endpoint.")
		return
	}
	a.call(w, r, name)
}

// engine is the account that is open, nil for none and once the process stops.
func (a *accountServer) engine() *phone.Engine {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.stopping || a.e != nil && a.e.Closed() {
		return nil
	}
	return a.e
}

// noAnswer is for a request of the page's that the engine did not answer. It has
// not the mark of the engine's answers, so the page takes it for no answer.
func noAnswer(w http.ResponseWriter, f wire.Fault) {
	localapi.WriteError(w, http.StatusServiceUnavailable, f.Code, "The device's copy does not answer now.")
}

// page answers a request of the web app (phone.Engine.Handle).
func (a *accountServer) page(w http.ResponseWriter, r *http.Request) {
	e := a.engine()
	if e == nil {
		noAnswer(w, wire.Fault{Code: "closed"})
		return
	}
	// One byte more than a route takes, so that a longer body is refused by the
	// route, in its words. A body that did not come whole is never handed over.
	body, err := io.ReadAll(io.LimitReader(r.Body, localapi.DefaultMaxBody+1))
	if err != nil {
		noAnswer(w, wire.Fault{Code: "failed"})
		return
	}
	header := map[string]string{}
	for name, v := range r.Header {
		header[name] = strings.Join(v, ", ")
	}
	got, err := e.Handle(r.Context(), phone.Request{Method: r.Method, Path: r.URL.RequestURI(), Header: header, Body: body})
	if err != nil {
		noAnswer(w, wire.FaultOf(r.Context(), err))
		return
	}
	defer got.Body.Close()
	for name, v := range got.Header {
		w.Header().Set(name, v)
	}
	w.WriteHeader(got.Status)
	if _, err := io.Copy(w, got.Body); err != nil {
		panic(http.ErrAbortHandler) // or it would pass for a whole answer
	}
}

// callBody is what any call of the shell's may carry.
type callBody struct {
	wire.Options
	Proxy    string `json:"proxy"`
	How      string `json:"how"`
	ExportTo string `json:"exportTo"`
	Space    string `json:"space"`
	Sure     bool   `json:"sure"`
	Event    string `json:"event"`
	On       bool   `json:"on"`
	Ask      int64  `json:"ask"`
	wire.TokenAnswer
}

func (a *accountServer) call(w http.ResponseWriter, r *http.Request, name string) {
	method := http.MethodPost
	if name == "state" {
		method = http.MethodGet
	}
	if r.Method != method {
		w.Header().Set("Allow", method)
		localapi.WriteError(w, http.StatusMethodNotAllowed, "invalid", "Use "+method+".")
		return
	}
	var b callBody
	if method == http.MethodPost {
		// To its end, or it would not be noticed that the shell is gone.
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxControlBody))
		if err == nil && len(body) > 0 {
			err = json.Unmarshal(body, &b)
		}
		if err != nil {
			localapi.WriteJSON(w, http.StatusBadRequest, wire.Fault{Code: "failed", Message: "the body cannot be read"})
			return
		}
	}
	do, ok := map[string]func(context.Context, callBody) (any, error){
		"open": a.open, "close": a.closeAccount, "signOut": a.signOut, "forget": a.forget, "keep": a.keep, "drop": a.drop,
		"export": a.export, "state": a.state, "event": a.event, "token": a.token, "cancel": a.cancel,
	}[name]
	if !ok {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such endpoint.")
		return
	}
	// A token is answered to the end: the closing of the account needs it.
	if name != "token" && a.ctx.Err() != nil {
		do = func(context.Context, callBody) (any, error) { return nil, phone.ErrClosed }
	}
	ctx, end := context.WithCancel(r.Context())
	defer end()
	defer context.AfterFunc(a.ctx, end)()
	if name == "signOut" || name == "forget" {
		defer a.isLeaving(end)()
	}
	answer, err := do(ctx, b)
	if err != nil {
		f := wire.FaultOf(ctx, err)
		a.log.Info("a call of the app's was refused", "call", name, "word", f.Code, "error", err)
		localapi.WriteJSON(w, http.StatusConflict, f)
		return
	}
	if answer == nil {
		answer = struct{}{}
	}
	localapi.WriteJSON(w, http.StatusOK, answer)
}

// with is for a call to the open account.
func (a *accountServer) with(f func(e *phone.Engine) (any, error)) (any, error) {
	e := a.engine()
	if e == nil {
		return nil, phone.ErrClosed
	}
	return f(e)
}

func (a *accountServer) set(e *phone.Engine) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.e = e
}

// takeTurn waits for the turn. A call that ends before it has it does nothing.
func (a *accountServer) takeTurn(ctx context.Context) (done func(), err error) {
	select {
	case a.turn <- struct{}{}:
		done = func() { <-a.turn }
		if ctx.Err() == nil {
			return done, nil
		}
		done()
	case <-ctx.Done():
	}
	if a.ctx.Err() != nil {
		return nil, phone.ErrClosed
	}
	return nil, wire.ErrCancelled
}

var errBusy = fmt.Errorf("%w: the account is being opened, closed or signed out", wire.ErrCancelled)

// turnNow is takeTurn for what deletes. It never waits: the shell may give up on a
// call without this being noticed in time, and nothing is deleted for nobody.
func (a *accountServer) turnNow() (done func(), err error) {
	select {
	case a.turn <- struct{}{}:
		return func() { <-a.turn }, nil
	default:
		return nil, errBusy
	}
}

// isLeaving notes how a sign-out is ended (cancel), until it is over.
func (a *accountServer) isLeaving(end func()) (over func()) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.leaves++
	n := a.leaves
	a.leaving[n] = end
	return func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		delete(a.leaving, n)
	}
}

// cancel ends every sign-out that has not begun to delete. Each says by its own
// answer what became of it.
func (a *accountServer) cancel(context.Context, callBody) (any, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, end := range a.leaving {
		end()
	}
	return nil, nil
}

func (a *accountServer) open(ctx context.Context, b callBody) (any, error) {
	done, err := a.takeTurn(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	if a.engine() != nil {
		return nil, phone.ErrOpen
	}
	a.setProxy(b.Proxy)
	o := b.Options
	o.Dir, o.OS, o.Engine = a.dir, copies.ClientOS(runtime.GOOS), version
	if o.CacheLimit <= 0 {
		o.CacheLimit = desktopCacheLimit
	}
	opt := o.Phone("desktop")
	opt.Host, opt.Transport, opt.Logger = a, a.transport, a.log
	opt.Changed = func() {
		if err := a.say(map[string]any{"type": "changed"}); err != nil {
			a.log.Warn("the shell is gone", "error", err)
		}
	}
	e, err := phone.Open(context.WithoutCancel(ctx), opt)
	if err != nil {
		return nil, err
	}
	a.set(e)
	return nil, nil
}

func (a *accountServer) closeAccount(ctx context.Context, _ callBody) (any, error) {
	done, err := a.takeTurn(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	return nil, a.shut()
}

// shut closes the account, with its turn held.
func (a *accountServer) shut() error {
	a.mu.Lock()
	e := a.e
	a.mu.Unlock()
	if e == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), accountEnd)
	defer cancel()
	err := e.Close(ctx)
	a.set(nil)
	return err
}

// close ends the account for good: nothing is opened afterwards.
func (a *accountServer) close() error {
	a.mu.Lock()
	a.stopping = true
	a.mu.Unlock()
	a.turn <- struct{}{} // whoever has it ends with a.ctx
	defer func() { <-a.turn }()
	return a.shut()
}

func (a *accountServer) signOut(ctx context.Context, b callBody) (any, error) {
	done, err := a.turnNow()
	if err != nil {
		return nil, err
	}
	defer done()
	return a.with(func(e *phone.Engine) (any, error) {
		err := wire.SignOut(ctx, e, b.How, b.ExportTo)
		if e.Closed() {
			a.set(nil)
		}
		return nil, err
	})
}

func (a *accountServer) forget(ctx context.Context, b callBody) (any, error) {
	done, err := a.turnNow()
	if err != nil {
		return nil, err
	}
	defer done()
	return nil, wire.Forget(ctx, a.dir, b.Origin, b.Person, b.How, b.ExportTo)
}

func (a *accountServer) keep(ctx context.Context, b callBody) (any, error) {
	return a.with(func(e *phone.Engine) (any, error) {
		id, err := e.Keep(ctx, b.Space)
		return map[string]string{"id": id}, err
	})
}

func (a *accountServer) drop(ctx context.Context, b callBody) (any, error) {
	return a.with(func(e *phone.Engine) (any, error) {
		if err := e.Drop(ctx, b.Space, b.Sure); err != nil && !errors.Is(err, copies.ErrNoCopy) {
			return nil, err
		}
		return nil, nil
	})
}

func (a *accountServer) export(ctx context.Context, b callBody) (any, error) {
	// The folder of an export is "dir", as that of the accounts is in Options.
	return a.with(func(e *phone.Engine) (any, error) { return nil, e.Export(ctx, b.Space, b.Dir) })
}

func (a *accountServer) state(context.Context, callBody) (any, error) {
	return a.with(func(e *phone.Engine) (any, error) { return wire.StateOf(e), nil })
}

var events = map[string]phone.Event{"inFront": phone.InFront, "networkBack": phone.NetworkBack, "unlocked": phone.Unlocked, "signedInAgain": phone.SignedInAgain}

func (a *accountServer) event(_ context.Context, b callBody) (any, error) {
	return a.with(func(e *phone.Engine) (any, error) {
		ev, known := events[b.Event]
		switch {
		case known:
			e.Event(ev)
		case b.Event == "metered":
			e.Metered(b.On)
		case b.Event == "proxy":
			a.setProxy(b.Proxy)
		default:
			return nil, fmt.Errorf("%q is no event", b.Event)
		}
		return nil, nil
	})
}

func (a *accountServer) token(_ context.Context, b callBody) (any, error) {
	a.askMu.Lock()
	wants := a.asks[b.Ask]
	delete(a.asks, b.Ask)
	a.askMu.Unlock()
	if wants != nil {
		wants <- b.TokenAnswer
	}
	return nil, nil
}

// Token asks the shell (phone.Host).
func (a *accountServer) Token(ctx context.Context, fresh bool) (string, error) {
	answer := make(chan wire.TokenAnswer, 1)
	a.askMu.Lock()
	a.last++
	n := a.last
	a.asks[n] = answer
	a.askMu.Unlock()
	defer func() {
		a.askMu.Lock()
		delete(a.asks, n)
		a.askMu.Unlock()
	}()
	if err := a.say(map[string]any{"type": "token", "ask": n, "fresh": fresh}); err != nil {
		return "", err // nobody is there to answer
	}
	select {
	case got := <-answer:
		return got.Result()
	case <-time.After(tokenWait):
		return "", errors.New("the app does not answer")
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

// say writes a line to the shell.
func (a *accountServer) say(line map[string]any) error {
	b, err := json.Marshal(line)
	if err != nil {
		panic(err) // words and numbers
	}
	a.outMu.Lock()
	defer a.outMu.Unlock()
	if _, err := a.out.Write(append(b, '\n')); err != nil {
		return fmt.Errorf("the app cannot be told: %w", err)
	}
	return nil
}
