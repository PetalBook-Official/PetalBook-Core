package spaces_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

type svcRig struct {
	svc *spaces.Service
	mgr *spaces.Manager
	reg *spaces.Registry
	lay spaces.Layout
}

// newSvcRig is a service over real spaces: the registry is the cache, the
// files are the truth.
func newSvcRig(t *testing.T, defaultInbox string) *svcRig {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	reg, _ := newReg(t)
	lay := spaces.Layout{Dir: t.TempDir()}
	open := func(named bool) spaces.Opener {
		return func(ctx context.Context, e spaces.Entry) (*space.Space, error) {
			o := space.Options{Root: lay.Root(e), Identity: &space.Identity{SpaceID: e.ID}, StateDir: lay.StateDir(e.ID),
				CommitIdle: time.Hour, CommitMax: 2 * time.Hour}
			if named {
				o.Name = e.Name
			}
			return space.Open(o)
		}
	}
	mgr := spaces.New(spaces.Options{Registry: reg, Open: open(false), Tick: -1, Idle: time.Nanosecond})
	t.Cleanup(func() { mgr.CloseAll(context.Background()) })
	svc := spaces.NewService(spaces.ServiceOptions{Layout: lay, Registry: reg, Manager: mgr, Make: open(true), Inbox: defaultInbox})
	return &svcRig{svc, mgr, reg, lay}
}

// closeIdle closes every open space that nobody holds.
func (r *svcRig) closeIdle(t *testing.T) {
	t.Helper()
	r.mgr.Sweep()
	for i := 0; i < 500 && len(r.mgr.OpenIDs()) > 0; i++ {
		time.Sleep(10 * time.Millisecond)
		r.mgr.Sweep()
	}
	if n := len(r.mgr.OpenIDs()); n > 0 {
		t.Fatalf("%d spaces are still open", n)
	}
}

func spaceYML(t *testing.T, root string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(root, ".petalbook", "space.yml"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestInboxIsWrittenToSpaceYMLAndSurvivesARebuildOfTheState(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Inbox" || strings.Contains(spaceYML(t, r.svc.Root(e)), "inbox") {
		t.Fatalf("the default is written: %q\n%s", e.Inbox, spaceYML(t, r.svc.Root(e)))
	}
	nm, ib := "Notes", "Quick/Notes"
	if e, err = r.svc.Update(ctx, e.ID, &nm, &ib); err != nil {
		t.Fatal(err)
	}
	if e.Inbox != ib {
		t.Fatalf("Inbox = %q", e.Inbox)
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	sp.Flush()
	release()
	if y := spaceYML(t, r.svc.Root(e)); !strings.Contains(y, "inbox: Quick/Notes") {
		t.Fatalf("space.yml:\n%s", y)
	}

	// The state is lost: a second engine over the same folder adopts it.
	r2 := newSvcRig(t, "")
	got, err := r2.svc.Adopt(ctx, r.svc.Root(e), "", "")
	if err != nil {
		t.Fatal(err)
	}
	if got.Inbox != ib {
		t.Fatalf("after the rebuild the inbox is %q, want %q", got.Inbox, ib)
	}
}

func TestInboxOfANewSpaceThatIsNotTheDefaultIsWritten(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "收件箱")
	e, err := r.svc.Create(context.Background(), "笔记", "")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "收件箱" || !strings.Contains(spaceYML(t, r.svc.Root(e)), "inbox: 收件箱") {
		t.Fatalf("inbox %q\n%s", e.Inbox, spaceYML(t, r.svc.Root(e)))
	}
}

func TestInboxOfTheFileWinsOnAdoptEvenWhenOneIsAskedFor(t *testing.T) {
	t.Parallel()
	for _, asked := range []string{"", "Asked"} {
		r := newSvcRig(t, "")
		dir := t.TempDir()
		if err := os.MkdirAll(filepath.Join(dir, ".petalbook"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, ".petalbook", "space.yml"), []byte("inbox: FromFile\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		e, err := r.svc.Adopt(context.Background(), dir, "", asked)
		if err != nil {
			t.Fatal(err)
		}
		if e.Inbox != "FromFile" {
			t.Fatalf("asked %q: the file does not win: %q", asked, e.Inbox)
		}
	}
	// With no key in the file, the one asked for is used, and written.
	r := newSvcRig(t, "")
	dir := t.TempDir()
	e, err := r.svc.Adopt(context.Background(), dir, "", "Asked")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Asked" || !strings.Contains(spaceYML(t, dir), "inbox: Asked") {
		t.Fatalf("inbox %q\n%s", e.Inbox, spaceYML(t, dir))
	}
}

func TestInboxBadInFileIsTheDefaultAndOpeningWorks(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, ".petalbook"), 0o755)
	os.WriteFile(filepath.Join(dir, ".petalbook", "space.yml"), []byte("inbox: ../../etc\n"), 0o644)
	e, err := r.svc.Adopt(context.Background(), dir, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Inbox" {
		t.Fatalf("inbox = %q", e.Inbox)
	}
}

// A change of inbox: in the file (a pull, an edit) is in the registry when the
// space is opened. (A file that lost the key is a pull's business, tested below:
// opening writes the cached inbox back.)
func TestInboxChangedInTheFileIsSeenWhenTheSpaceOpens(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	r.closeIdle(t)
	if err := os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\ninbox: Pulled\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	_, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Pulled" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
}

// A single --space engine: the space's own file says, the flag is for a space whose file does not.
func TestInboxOfAFixedSpaceIsTheFilesElseTheFlags(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	e, err := r.svc.Create(context.Background(), "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	sp, release, err := r.mgr.Acquire(context.Background(), e.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	p := spaces.NewFixed("default", sp, "Flag")
	if got, _ := p.Get("default"); got.Inbox != "Flag" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
	if err := sp.SetInbox(space.Author{}, "Own"); err != nil {
		t.Fatal(err)
	}
	if got, _ := p.Get("default"); got.Inbox != "Own" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
}

// A space that was made before the inbox was kept in its file has it only in the
// registry: opening it writes it to space.yml instead of resetting it.
func TestInboxOfAnOlderSpaceIsWrittenToItsFileOnOpen(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	r.closeIdle(t)
	if err := os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := r.reg.UpdateNameInbox(ctx, e.ID, "Notes", "收件箱"); err != nil {
		t.Fatal(err)
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	sp.Flush()
	release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "收件箱" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
	if y := spaceYML(t, r.svc.Root(e)); !strings.Contains(y, "inbox: 收件箱") {
		t.Fatalf("space.yml:\n%s", y)
	}
}

// Where the file cannot be written, the cached inbox stays and the space opens.
func TestInboxOfAnOlderSpaceStaysWhenTheFileCannotBeWritten(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	r.closeIdle(t)
	dir := filepath.Join(r.svc.Root(e), ".petalbook")
	if err := os.WriteFile(filepath.Join(dir, "space.yml"), []byte("name: Notes\n"), 0o444); err != nil {
		t.Fatal(err)
	}
	if err := r.reg.UpdateNameInbox(ctx, e.ID, "Notes", "收件箱"); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o755) })
	if f, err := os.OpenFile(filepath.Join(dir, "probe"), os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		f.Close()
		os.Remove(filepath.Join(dir, "probe"))
		t.Skip("the directory is writable anyway (running as root?)")
	}
	_, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatalf("the open failed: %v", err)
	}
	release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "收件箱" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
}

// After a sync that brings a file with no key, the file wins: the inbox is the default.
func TestInboxRemovedByASyncIsTheDefault(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "Quick")
	if err != nil {
		t.Fatal(err)
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if err := os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := r.reg.RefreshInbox(ctx, e.ID, sp); err != nil {
		t.Fatal(err)
	}
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Inbox" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
}
