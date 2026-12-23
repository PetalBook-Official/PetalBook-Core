package copies_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The power goes after Git wrote the new index of a copy and before it moved the
// branch: the index stages all of the move, and a new file may not have come to
// the disk. Nothing of it is taken for the person's.
func TestAMoveCutShortAfterTheIndex(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		both, lost, removes bool
		mine                string // a file the person made since
		staged              bool
	}{
		"the new file missing":                          {lost: true},
		"the new file missing, both changed":            {lost: true, both: true},
		"the new file there":                            {},
		"the new file there, both changed":              {both: true},
		"an old file gone":                              {removes: true},
		"an old file gone, both changed":                {removes: true, both: true},
		"the new file missing, a person's file":         {lost: true, mine: "mine.txt"},
		"the new file missing, a person's staged file":  {lost: true, mine: "mine.txt", staged: true},
		"the new file missing, a staged file and both":  {lost: true, both: true, mine: "mine.txt", staged: true},
		"the new file missing, a person's edited page":  {lost: true, mine: "One.md"},
		"the new file missing, an edited page and both": {lost: true, both: true, mine: "One.md", staged: true},
	} {
		for _, later := range []bool{false, true} {
			if later {
				name += ", before the next sync"
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				var gone string
				p := newPair(t, func(sp *space.Space) {
					create(t, sp, "One", text)
					gone = create(t, sp, "Gone", "a page that goes\n")
				})
				create(t, p.sp.Sp(), "Web page", "made on the web\n")
				if c.removes {
					if err := p.sp.Sp().Delete(space.Author{}, gone); err != nil {
						t.Fatal(err)
					}
				}
				p.sp.Tip()
				if c.both {
					p.a.create(p.ia, "Device page", "made on the device\n")
				}
				d := p.a.killAt("move noted", 1, func() { p.a.svc.SyncNow(t.Context(), p.ia) })
				if d == nil {
					t.Fatal("not reached")
				}
				root := d.svc.Root(p.ia)
				cutAtTheIndex(t, root, c.both)
				if c.lost {
					remove(t, filepath.Join(root, "Web page.md"))
				}
				if c.mine != "" {
					b, _ := os.ReadFile(filepath.Join(root, c.mine))
					write(t, filepath.Join(root, c.mine), string(b)+"by hand\n")
					if c.staged {
						git(t, root, "add", c.mine)
					}
				}
				if later {
					lock := filepath.Join(root, ".git", "HEAD.lock")
					write(t, lock, "")
					if err := d.svc.SyncNow(t.Context(), p.ia); err == nil {
						t.Fatal("synced beside a Git that may be at work")
					}
					old := time.Now().Add(-2 * gitstore.StaleLockAge)
					if err := os.Chtimes(lock, old, old); err != nil {
						t.Fatal(err)
					}
				}
				d.in(p.ia, func(*space.Space) {})
				if later {
					d.pass(time.Minute)
					d.svc.Poll()
				}
				if got := git(t, root, "diff", "--cached", "--name-status"); got != "" {
					t.Errorf("staged when it had been put right:\n%s", got)
				}
				p.a = d
				for range 2 {
					d.pass(time.Hour)
					d.sync(p.ia)
				}
				if c.mine == "mine.txt" && !c.staged {
					// No commit has it: it stays where it is, and is not sent.
					if b, err := os.ReadFile(filepath.Join(root, c.mine)); err != nil || string(b) != "by hand\n" {
						t.Errorf("the person's file: %q %v", b, err)
					}
					remove(t, filepath.Join(root, c.mine))
				}
				p.settle(t)
				got := files(t, p.sp.Root)
				want := map[string]string{"One.md": "fourth line\n", "Web page.md": "made on the web\n"}
				if !c.removes {
					want["Gone.md"] = "a page that goes\n"
				}
				if c.both {
					want["Device page.md"] = "made on the device\n"
				}
				if c.mine != "" && (c.staged || c.mine == "One.md") {
					want[c.mine] = "by hand\n"
				}
				for f, end := range want {
					if !strings.HasSuffix(got[f], end) {
						t.Errorf("%s on the server: %q", f, got[f])
					}
				}
				for f := range got {
					if _, ok := want[f]; !ok && !strings.HasPrefix(f, ".petalbook/") {
						t.Errorf("%s is on the server", f)
					}
				}
			})
		}
	}
}

// cutAtTheIndex has Git make the move that was noted, up to where it would move
// the branch: to the fetched commit, or to the merge that was made for it.
func cutAtTheIndex(t *testing.T, root string, merged bool) {
	t.Helper()
	from, to := git(t, root, "rev-parse", "HEAD"), git(t, root, "rev-parse", "refs/remotes/origin/main")
	if merged {
		var commits []string
		for _, l := range strings.Split(git(t, root, "cat-file", "--batch-all-objects", "--batch-check=%(objecttype) %(objectname)"), "\n") {
			if id, ok := strings.CutPrefix(l, "commit "); ok {
				commits = append(commits, id)
			}
		}
		to = git(t, root, append([]string{"rev-list", "--no-walk", "--merges"}, commits...)...)
		if to == "" || strings.Contains(to, "\n") {
			t.Fatalf("not one merge: %q", to)
		}
	}
	hooks := t.TempDir()
	if err := os.WriteFile(filepath.Join(hooks, "reference-transaction"), []byte("#!/bin/sh\n[ \"$1\" != prepared ]\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("git", "-C", root, "-c", "core.autocrlf=false", "-c", "core.hooksPath="+filepath.ToSlash(hooks), "reset", "--quiet", "--hard", to)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_NOSYSTEM=1")
	if out, err := cmd.CombinedOutput(); err == nil {
		t.Fatalf("the reset was not stopped: %s", out)
	}
	if git(t, root, "rev-parse", "HEAD") != from || git(t, root, "diff", "--cached", "--name-status", to) != "" {
		t.Fatal("not cut between the index and the branch")
	}
}
