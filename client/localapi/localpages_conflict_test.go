package localapi

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/space"
)

// ownRepository makes the space of w sync with a new repository, and returns
// what opens another device of it.
func ownRepository(t *testing.T, w *localPagesWorld) (device func() *space.Space) {
	t.Helper()
	git := func(args ...string) {
		cmd := exec.Command("git", args...)
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	remote := filepath.Join(t.TempDir(), "remote.git")
	git("init", "--bare", "-q", "-b", "main", remote)
	enable := func(sp *space.Space) {
		if err := sp.EnableSync(context.Background(), space.SyncOptions{URL: remote, Branch: "main", AllowUnsafe: true}); err != nil {
			t.Fatal(err)
		}
	}
	enable(w.sp)
	return func() *space.Space {
		dir := filepath.Join(t.TempDir(), "device")
		git("clone", "-q", remote, dir)
		sp, err := space.Open(space.Options{Root: dir, StateDir: t.TempDir(), Name: "Notes", CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { sp.Close() })
		enable(sp)
		return sp
	}
}

// Two devices of one person changed a public page: what the other one wrote is
// kept in a conflict copy, and is in nothing that is published until the
// person makes that copy public.
func TestAConflictCopyIsPublishedOnlyOnPurpose(t *testing.T) {
	t.Parallel()
	w := newLocalPagesWorld(t)
	device := ownRepository(t, w)
	w.target("tang/site")
	id := w.page("Welcome")
	if rec := w.call(w.l.putPagePublish, "PUT", `{"publish":true,"slug":"hello"}`, id); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	w.l.WaitPublishing()
	sync := func(sp *space.Space) space.SyncResult {
		t.Helper()
		r, err := sp.Sync(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	write := func(sp *space.Space, text string) {
		t.Helper()
		p, err := sp.Get(id)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := sp.Save(space.Author{}, id, p.Rev, p.Meta, text); err != nil {
			t.Fatal(err)
		}
	}
	sync(w.sp)
	other := device()
	write(other, "OTHERTEXT")
	sync(other)
	write(w.sp, "THISTEXT")
	r := sync(w.sp)
	if len(r.Conflicts) != 1 {
		t.Fatalf("%+v", r)
	}

	push := func() map[string][]byte {
		t.Helper()
		if rec := w.call(w.l.postPagesPublish, "POST", "", ""); rec.Code != 202 {
			t.Fatalf("publish now: %d %s", rec.Code, rec.Body)
		}
		w.l.WaitPublishing()
		return w.fake.Files("tang", "site", "gh-pages")
	}
	files := push()
	if !strings.Contains(string(files["hello/index.html"]), "THISTEXT") {
		t.Errorf("the page is not at its address: %s", files["hello/index.html"])
	}
	for p, b := range files {
		if strings.Contains(string(b), "OTHERTEXT") || strings.Contains(string(b), "conflict copy") {
			t.Errorf("%s has the conflict copy", p)
		}
	}
	// The same on a device that has just been set up.
	pages, err := publicPages(device())
	if err != nil || len(pages) != 1 || pages[0].ID != id || pages[0].Slug != "hello" {
		t.Errorf("on a new device the public pages are %+v, %v", pages, err)
	}

	if rec := w.call(w.l.putPagePublish, "PUT", `{"publish":true}`, r.Conflicts[0].CopyID); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	w.l.WaitPublishing()
	files = w.fake.Files("tang", "site", "gh-pages")
	if !strings.Contains(string(files["welcome-conflict-copy/index.html"]), "OTHERTEXT") || !strings.Contains(string(files["hello/index.html"]), "THISTEXT") {
		t.Error("the copy that was made public is not published beside the page")
	}
}
