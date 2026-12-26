package main

import (
	"bufio"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"petalbook.app/core/client/localapi"
)

// --app-launch is how a desktop shell runs the engine as its child
// (docs/design/apps.md §6.3, §6.4): the shell writes a launch secret on
// stdin, reads one JSON line from stdout when the engine is ready, and stops
// the engine by closing stdin. Every request must then carry the secret in a
// cookie; the window gets the cookie by trading a ticket.

const (
	// launchCookie is the cookie that carries the launch secret.
	launchCookie = "pb_launch"
	// launchAPI is the version of this launch contract, told in the ready line.
	launchAPI = 1
	// ticketTTL is how long a ticket can be traded.
	ticketTTL = 30 * time.Second
	// maxTickets bounds the tickets outstanding at once; a shell asks for one
	// per window, so this is generous.
	maxTickets = 32
	// secretLen is the length of 32 bytes in unpadded base64url.
	secretLen = 43
)

var errLaunchSecret = errors.New("--app-launch: the first line of standard input must be the launch secret, 32 random bytes in base64url (43 characters)")

// readLaunchSecret reads the one line the shell writes first, and returns the
// reader to drain: the engine stops when it reaches the end. The line is
// bounded, so a stray stream cannot make it read without end.
func readLaunchSecret(in io.Reader) (secret string, rest io.Reader, err error) {
	br := bufio.NewReaderSize(in, 128)
	line, err := br.ReadSlice('\n')
	if err != nil {
		return "", nil, errLaunchSecret
	}
	s := strings.TrimSuffix(strings.TrimSuffix(string(line), "\n"), "\r")
	if len(s) != secretLen {
		return "", nil, errLaunchSecret
	}
	if b, err := base64.RawURLEncoding.Strict().DecodeString(s); err != nil || len(b) != 32 {
		return "", nil, errLaunchSecret
	}
	return s, br, nil
}

// outliveShell lets this process close in order when the shell was killed: what it
// says to a pipe that nobody reads any more fails, as any other write does. Go would
// end it there (SIGPIPE on stdout and stderr). A program it starts is not changed.
func outliveShell() (stop func()) {
	c := make(chan os.Signal, 1)
	signal.Notify(c, syscall.SIGPIPE)
	return func() { signal.Stop(c) }
}

// readyLine is what the engine writes to stdout when it accepts requests.
type readyLine struct {
	Ready   string `json:"ready"`
	Version string `json:"version"`
	API     int    `json:"api"`
}

func writeReady(w io.Writer, addr string) error {
	b, err := json.Marshal(readyLine{Ready: addr, Version: version, API: launchAPI})
	if err != nil {
		return err
	}
	_, err = w.Write(append(b, '\n'))
	return err
}

type ticket struct {
	value   string
	expires time.Time
}

// launchGate refuses, before any routing, every request that does not carry
// the launch secret. Two paths are open without the cookie: /app/ticket, which
// the shell calls with the secret as a bearer token, and /app/enter, which a
// ticket opens. The Host check still applies to both.
type launchGate struct {
	secret string
	next   http.Handler
	now    func() time.Time

	mu      sync.Mutex
	tickets []ticket
}

func newLaunchGate(secret string, next http.Handler) *launchGate {
	return &launchGate{secret: secret, next: next, now: time.Now}
}

func (g *launchGate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/app/ticket":
		g.issue(w, r)
	case "/app/enter":
		g.enter(w, r)
	default:
		if c, err := r.Cookie(launchCookie); err != nil || !g.isSecret(c.Value) {
			refuseLaunch(w)
			return
		}
		g.next.ServeHTTP(w, r)
	}
}

func (g *launchGate) isSecret(v string) bool {
	return subtle.ConstantTimeCompare([]byte(v), []byte(g.secret)) == 1
}

// bearer says whether the request shows the launch secret as a bearer token.
func bearer(r *http.Request, secret string) bool {
	got, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return ok && subtle.ConstantTimeCompare([]byte(got), []byte(secret)) == 1
}

func refuseLaunch(w http.ResponseWriter) {
	localapi.WriteError(w, http.StatusForbidden, "forbidden", "This request does not come from the app.")
}

// issue answers POST /app/ticket: a new single-use ticket, to whoever shows
// the secret as a bearer token.
func (g *launchGate) issue(w http.ResponseWriter, r *http.Request) {
	if !localapi.LoopbackHost(r.Host) {
		refuseLaunch(w)
		return
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		localapi.WriteError(w, http.StatusMethodNotAllowed, "invalid", "Use POST.")
		return
	}
	if !bearer(r, g.secret) {
		refuseLaunch(w)
		return
	}
	var raw [32]byte
	if _, err := rand.Read(raw[:]); err != nil {
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "Internal error.")
		return
	}
	t := base64.RawURLEncoding.EncodeToString(raw[:])
	now := g.now()
	g.mu.Lock()
	live := g.tickets[:0]
	for _, o := range g.tickets {
		if now.Before(o.expires) {
			live = append(live, o)
		}
	}
	g.tickets = live
	full := len(g.tickets) >= maxTickets
	if !full {
		g.tickets = append(g.tickets, ticket{t, now.Add(ticketTTL)})
	}
	g.mu.Unlock()
	if full {
		localapi.WriteError(w, http.StatusTooManyRequests, "busy", "Too many tickets are waiting to be used.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	io.WriteString(w, `{"ticket":"`+t+`"}`+"\n")
}

// enter answers GET /app/enter?ticket=…: it spends the ticket, sets the cookie
// and sends the window to the start page.
func (g *launchGate) enter(w http.ResponseWriter, r *http.Request) {
	if !localapi.LoopbackHost(r.Host) {
		refuseLaunch(w)
		return
	}
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		localapi.WriteError(w, http.StatusMethodNotAllowed, "invalid", "Use GET.")
		return
	}
	if !g.spend(r.URL.Query().Get("ticket")) {
		refuseLaunch(w)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: launchCookie, Value: g.secret, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// spend removes the ticket if it is there and not expired. Every waiting
// ticket is compared, in constant time, so the answer does not depend on how
// much of a guess was right.
func (g *launchGate) spend(v string) bool {
	now := g.now()
	g.mu.Lock()
	defer g.mu.Unlock()
	found := -1
	for i, t := range g.tickets {
		if subtle.ConstantTimeCompare([]byte(v), []byte(t.value)) == 1 {
			found = i
		}
	}
	if found < 0 {
		return false
	}
	ok := now.Before(g.tickets[found].expires)
	g.tickets = append(g.tickets[:found], g.tickets[found+1:]...)
	return ok
}
