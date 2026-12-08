package space

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// hangOnceClosing runs git like the netRunner it wraps, except that once the
// space's context has ended (Close has begun) a command that talks to the
// remote hangs until its own context ends: a remote that stops answering.
type hangOnceClosing struct {
	*netRunner
	ctxOf atomic.Pointer[func() context.Context]
	hung  atomic.Int64
}

func (h *hangOnceClosing) Run(ctx context.Context, c gitstore.Cmd) (string, string, error) {
	sub, _ := gitstore.Subcommand(c.Args)
	if of := h.ctxOf.Load(); of != nil && (*of)().Err() != nil && (sub == "fetch" || sub == "push" || sub == "ls-remote") {
		h.hung.Add(1)
		<-ctx.Done()
		return "", "", ctx.Err()
	}
	return h.netRunner.Run(ctx, c)
}

// A push whose answer was lost, with Close coming right then and the remote
// no longer answering: Close does not wait out the network timeout for the
// look at the remote that would tell whether the push went through, and the
// change is settled (taken back, as after any push whose outcome cannot be
// told) before Close returns.
func TestCloseDoesNotWaitOutAHungRemote(t *testing.T) {
	t.Parallel()
	h := &hangOnceClosing{}
	f := newRemoteSpace(t, func(o *RemoteOptions) {
		h.netRunner = o.Runner.(*netRunner)
		o.Runner, o.NetTimeout = h, 30*time.Second
	})
	s := f.s
	of := func() context.Context { return s.ctx }
	h.ctxOf.Store(&of)
	a := mustCreate(t, s, "", meta("title", "A"), "a1\n")
	closed := make(chan error, 1)
	var began time.Time
	var once sync.Once
	f.net.mu.Lock()
	f.net.losePush = true
	f.net.afterPush = func() {
		once.Do(func() {
			began = time.Now()
			go func() { closed <- s.Close() }()
			for s.ctx.Err() == nil {
				time.Sleep(time.Millisecond)
			}
		})
	}
	f.net.mu.Unlock()
	saved := make(chan error, 1)
	go func() {
		_, err := s.Save(Author{}, a.ID, a.Rev, meta("title", "A"), "a2\n")
		saved <- err
	}()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(25 * time.Second):
		t.Fatal("Close waited for the hung remote")
	}
	if d := time.Since(began); d > gitstore.StopGrace+5*time.Second {
		t.Errorf("Close took %v with the remote hung", d)
	}
	if h.hung.Load() == 0 {
		t.Error("nothing asked the hung remote: the test did not test")
	}
	select {
	case <-saved:
	case <-time.After(10 * time.Second):
		t.Fatal("the change was not answered after Close")
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("the clone after Close: %q", st)
	}
	// Opened again, the space is as the remote has it: the change, which is
	// there, comes back with the first sync.
	h.ctxOf.Store(nil)
	f.net.mu.Lock()
	f.net.losePush, f.net.afterPush = false, nil
	f.net.mu.Unlock()
	f.reopen()
	t.Cleanup(func() { f.s.Close() })
	if err := f.s.Pull(context.Background(), true); err != nil {
		t.Fatal(err)
	}
	if h, tip := git(t, f.root, "rev-parse", "HEAD"), f.tip(); h != tip {
		t.Errorf("HEAD %s, the remote %s", h, tip)
	}
	consistent(t, f.s)
}
