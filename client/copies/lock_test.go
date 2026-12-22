package copies_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The time for the last sending ends while Git is moving the files of a copy.
// The sending is stopped, not that Git: killed, it leaves the files half moved,
// and on Windows its locks too, for which the next start may only read the copy
// until they are old enough to be nobody's.
func TestClosingLetsAMoveOfTheFilesEnd(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	root := o.d.svc.Root(o.id)
	started, goOn := filepath.Join(root, ".git", "started"), filepath.Join(root, ".git", "go-on")
	t.Cleanup(func() { os.WriteFile(goOn, nil, 0o644) }) // whatever fails, that Git ends
	// Git stops at the first page it writes, until it is told to go on.
	git(t, root, "config", "filter.wait.smudge", "touch .git/started; while [ ! -e .git/go-on ]; do sleep 0.05; done; cat")
	write(t, filepath.Join(root, ".git", "info", "attributes"), "*.md filter=wait\n")
	reached := func() bool { _, err := os.Stat(started); return err == nil }
	for final := time.Second; !reached(); final *= 2 {
		if final > time.Minute {
			t.Fatal("no close came to the move")
		}
		// A slow machine may need longer to come that far.
		o.d.final = final
		o.d.restart()
		o.d.edit(o.id, o.page, add("typed on the device\n"))
		create(t, o.sp.Sp(), "Web page", "made on the web\n")
		o.sp.Tip()
		closed := make(chan struct{})
		go func() { defer close(closed); o.d.close() }()
		for over := false; !over && !reached(); {
			select {
			case <-closed:
				over = true
			case <-time.After(10 * time.Millisecond):
			}
		}
		if reached() {
			time.Sleep(final) // from here on the time is over for sure
			write(t, goOn, "")
		}
		<-closed
	}
	// As the close left it.
	for _, lock := range []string{"index.lock", "HEAD.lock"} {
		if _, err := os.Lstat(filepath.Join(root, ".git", lock)); err == nil {
			t.Errorf("%s is left", lock)
		}
	}
	if out := git(t, root, "status", "--porcelain"); out != "" {
		t.Errorf("the files are half moved:\n%s", out)
	}
	has(t, root, "made on the web")
	has(t, root, "typed on the device")
	o.d.gone = false
	o.d.open()
	o.d.edit(o.id, o.page, add("typed after the start\n"))
	o.d.pass(time.Hour)
	o.d.sync(o.id)
	has(t, o.sp.Root, "typed after the start")
}

// A Git that was killed in the middle of a move, by a power cut, leaves its
// lock. While that is young it may be a Git at work, and nobody removes it. As
// soon as it is old the copy can be written again, by itself: however often a
// person tried to sync meanwhile.
func TestALockLeftInAMove(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"HEAD.lock", "index.lock"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := newRich(t)
			d := r.a.killAt("move noted", 1, func() { r.a.svc.SyncNow(t.Context(), r.ia) })
			if d == nil {
				t.Fatal("not reached")
			}
			lock := filepath.Join(d.svc.Root(r.ia), ".git", name)
			write(t, lock, "")
			d.in(r.ia, func(*space.Space) {}) // opened, and not put right
			for range 6 {
				if err := d.svc.SyncNow(t.Context(), r.ia); err == nil {
					t.Fatal("synced beside a Git that may be at work")
				}
			}
			d.svc.Poll()
			if _, err := os.Lstat(lock); err != nil {
				t.Fatalf("the lock of a Git that may be at work: %v", err)
			}
			if d.svc.MayWrite(r.ia) == nil {
				t.Error("written while the files are half way")
			}
			old := time.Now().Add(-2 * gitstore.StaleLockAge)
			if err := os.Chtimes(lock, old, old); err != nil {
				t.Fatal(err)
			}
			d.pass(time.Minute)
			d.svc.Poll()
			if err := d.svc.MayWrite(r.ia); err != nil {
				t.Errorf("a minute later: %v", err)
			}
			r.whole(t, d)
		})
	}
}
