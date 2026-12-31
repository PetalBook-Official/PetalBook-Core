package space

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

const askRefs = "0014command=ls-refs\n0000"

// shown is the commit a fetch is shown for the branch main, "" for none.
func shown(t *testing.T, s *Space) string {
	t.Helper()
	var b bytes.Buffer
	if err := s.ServeFetch(context.Background(), strings.NewReader(askRefs), &b); err != nil {
		t.Fatal(err)
	}
	if b.String() == "0000" {
		return ""
	}
	// Two lines, HEAD and the branch, at the same commit.
	id := b.String()[4:44]
	if want := fmt.Sprintf("0032%s HEAD\n003d%s refs/heads/main\n0000", id, id); b.String() != want {
		t.Fatalf("shown: %q, want %q", b.String(), want)
	}
	return id
}

func fetchOf(commit string) io.Reader {
	return strings.NewReader("0012command=fetch\n00010032want " + commit + "\n0009done\n0000")
}

func TestServeShowsTheCommittedBranch(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := open(t)
	var caps bytes.Buffer
	if err := s.ServeRefs(context.Background(), "version=2", &caps); err != nil || !strings.HasPrefix(caps.String(), "000eversion 2\n") {
		t.Fatalf("%v %q", err, caps.String())
	}
	if err := s.ServeRefs(context.Background(), "", &caps); !errors.Is(err, gitstore.ErrFetchProtocol) {
		t.Errorf("a client that names no version: %v", err)
	}
	mustCreate(t, s, "", meta("title", "A"), "a\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	if got := shown(t, s); got != head {
		t.Errorf("shown %s, want %s", got, head)
	}
	var b bytes.Buffer
	if err := s.ServeFetch(context.Background(), fetchOf(head), &b); err != nil || !strings.Contains(b.String(), "PACK") {
		t.Errorf("fetch: %v, %d bytes", err, b.Len())
	}
}

// Which commit it is waits for a commit run; the objects do not.
func TestServeReadsTheBranchUnderTheRunLock(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := open(t)
	mustCreate(t, s, "", meta("title", "A"), "a\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := shown(t, s)
	s.cm.runMu.Lock()
	locked := true
	defer func() {
		if locked {
			s.cm.runMu.Unlock()
		}
	}()
	answered := make(chan error, 1)
	go func() { answered <- s.ServeFetch(context.Background(), strings.NewReader(askRefs), io.Discard) }()
	if err := s.ServeFetch(context.Background(), fetchOf(head), io.Discard); err != nil {
		t.Errorf("a fetch during a commit run: %v", err)
	}
	select {
	case err := <-answered:
		t.Fatalf("the branch was read during a commit run (%v)", err)
	case <-time.After(200 * time.Millisecond):
	}
	s.cm.runMu.Unlock()
	locked = false
	if err := <-answered; err != nil {
		t.Error(err)
	}
}

// A change of a space that follows a remote is committed before it is pushed:
// until the remote has it, a fetch is shown the commit before.
func TestServeNeverShowsACommitAwaitingItsPush(t *testing.T) {
	t.Parallel()
	q := queueBehindAPush(t)
	head := git(t, q.f.root, "rev-parse", "HEAD")
	got := shown(t, q.f.s)
	if got == head {
		t.Error("the commit waiting for its push is shown")
	}
	git(t, q.f.remote, "merge-base", "--is-ancestor", got, "main") // fails the test when it is not
	q.release()
	if err := <-q.aDone; err != nil {
		t.Fatal(err)
	}
	if err := q.answer(); err != nil {
		t.Fatal(err)
	}
	if got, want := shown(t, q.f.s), git(t, q.f.remote, "rev-parse", "main"); got != want {
		t.Errorf("shown %s once pushed, the remote has %s", got, want)
	}
}

// A change the remote cannot take is taken back; it was never shown, and the
// answer waits neither for the push nor for the space.
func TestServeNeverShowsACommitThatIsTakenBack(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "A"), "a1\n")
	before := shown(t, f.s)
	entered, hold := make(chan struct{}), make(chan struct{})
	f.net.mu.Lock()
	f.net.beforePush = func() { close(entered); <-hold; f.net.setDown(true) }
	f.net.mu.Unlock()
	saved := make(chan error, 1)
	go func() {
		_, err := f.s.Save(Author{}, p.ID, p.Rev, meta("title", "A"), "a2\n")
		saved <- err
	}()
	<-entered
	if git(t, f.root, "rev-parse", "HEAD") == before {
		t.Error("the change is not committed yet; this test shows nothing")
	}
	// The space lock is taken, as by a change that talks to the remote.
	f.s.mu.Lock()
	during := shown(t, f.s)
	if c := changesOf(t, f.s, ChangesRequest{Since: before, NoText: true}); c.start.Tip != before || len(c.files) != 0 {
		t.Errorf("changes give %+v during the push", c.start)
	}
	f.s.mu.Unlock()
	close(hold)
	if err := <-saved; err == nil {
		t.Error("the save went through")
	}
	if after := shown(t, f.s); during != before || after != before {
		t.Errorf("shown %s, then %s during the push and %s after it was taken back", before, during, after)
	}
}

// Reads and writes at once: every commit shown is on the remote.
func TestServeWhileOthersWriteToARemote(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	var stop atomic.Bool
	written := make(chan error, 2)
	for w := range 2 {
		go func() {
			defer stop.Store(true)
			for i := range 8 {
				if _, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", fmt.Sprintf("P%d-%d", w, i)), Body: "x\n"}); err != nil {
					written <- err
					return
				}
			}
			written <- nil
		}()
	}
	for !stop.Load() {
		id := shown(t, f.s)
		git(t, f.remote, "merge-base", "--is-ancestor", id, "main")
		if err := f.s.ServeFetch(context.Background(), fetchOf(id), io.Discard); err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		if err := <-written; err != nil {
			t.Error(err)
		}
	}
}

// While a space is being connected to a remote, a fetch is shown the commit
// from before: what the connection commits is not on the remote yet, and is
// gone again when the connection fails.
func TestServeWhileConnecting(t *testing.T) {
	t.Parallel()
	for _, fails := range []bool{false, true} {
		t.Run(fmt.Sprintf("fails=%v", fails), func(t *testing.T) {
			t.Parallel()
			// Without a space.yml, which the connection makes and pushes.
			remote := preloaded(t, map[string]string{"Theirs.md": pageText("THEMS00001", "Theirs", "t\n")}, "main")
			s := localSpace(t)
			if err := s.Flush(); err != nil {
				t.Fatal(err)
			}
			before := shown(t, s)
			entered, hold := make(chan struct{}), make(chan struct{})
			net := &netRunner{}
			net.beforePush = func() { close(entered); <-hold; net.setDown(fails) }
			connected := make(chan error, 1)
			go func() { connected <- s.Connect(context.Background(), connectOpts(remote, net)) }()
			select {
			case <-entered:
			case err := <-connected:
				t.Fatalf("connected without a push: %v", err)
			}
			if git(t, s.Root(), "rev-parse", "HEAD") == before {
				t.Error("the branch has not moved; this test shows nothing")
			}
			during := shown(t, s)
			if c := changesOf(t, s, ChangesRequest{Ask: []string{git(t, s.Root(), "rev-parse", "HEAD")}, NoText: true}); c.start.Tip != before || len(c.start.Asked) != 0 {
				t.Errorf("changes give %+v while it is being connected", c.start)
			}
			close(hold)
			if err := <-connected; (err != nil) != fails {
				t.Fatalf("connect: %v", err)
			}
			if during != before {
				t.Errorf("shown %s during the push, %s before it", during, before)
			}
			want := before
			if !fails {
				want = git(t, remote, "rev-parse", "main")
			}
			if after := shown(t, s); after != want {
				t.Errorf("shown %s afterwards, want %s", after, want)
			}
			if fails { // and it goes on as a space of its own
				mustCreate(t, s, "", meta("title", "A"), "a\n")
				if err := s.Flush(); err != nil {
					t.Fatal(err)
				}
				if got, head := shown(t, s), git(t, s.Root(), "rev-parse", "HEAD"); got != head || got == before {
					t.Errorf("shown %s after a commit, the branch is at %s", got, head)
				}
			}
		})
	}
}

// A client that does not finish its request does not hold Close.
func TestCloseDoesNotWaitForARequestThatStalls(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := open(t)
	body, client := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- s.ServeFetch(context.Background(), body, io.Discard) }()
	if _, err := client.Write([]byte("0014")); err != nil { // it is being read
		t.Fatal(err)
	}
	start := time.Now()
	if err := s.Close(); err != nil {
		t.Error(err)
	}
	if d := time.Since(start); d >= closeServingWait {
		t.Errorf("Close took %v", d)
	}
	go func() { client.Write([]byte("command=ls-refs\n0000")); client.Close() }()
	if err := <-done; !errors.Is(err, ErrClosed) {
		t.Errorf("the fetch: %v", err)
	}
}

func TestServeEndsWhenTheSpaceCloses(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := open(t)
	mustCreate(t, s, "", meta("title", "A"), noise(1<<20))
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := shown(t, s)
	held, release := make(chan struct{}, 1), make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- s.ServeFetch(context.Background(), fetchOf(head), blockedWriter{held, release})
	}()
	select {
	case <-held: // git is in the middle of its answer
	case err := <-done:
		t.Fatalf("the fetch ended by itself: %v", err)
	}
	closed := make(chan error, 1)
	go func() { closed <- s.Close() }()
	select { // a client that takes nothing does not hold Close
	case err := <-closed:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("Close waits for a client that takes nothing")
	}
	close(release)
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Errorf("the fetch: %v", err)
	}
	if err := s.ServeFetch(context.Background(), strings.NewReader(askRefs), io.Discard); !errors.Is(err, ErrClosed) {
		t.Errorf("a fetch of a closed space: %v", err)
	}
}

// noise is n characters that do not compress to a few.
func noise(n int) string {
	b := make([]byte, n)
	x := uint32(1)
	for i := range b {
		x = x*1664525 + 1013904223
		b[i] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"[x>>26]
	}
	return string(b) + "\n"
}

type blockedWriter struct{ held, release chan struct{} }

func (w blockedWriter) Write(p []byte) (int, error) {
	select {
	case w.held <- struct{}{}:
	default:
	}
	<-w.release
	return len(p), nil
}
