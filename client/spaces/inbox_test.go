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

func TestInboxOfTheFileWinsOnAdoptUnlessOneIsAskedFor(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, ".petalbook"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".petalbook", "space.yml"), []byte("inbox: FromFile\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	e, err := r.svc.Adopt(context.Background(), dir, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "FromFile" {
		t.Fatalf("the file does not win: %q", e.Inbox)
	}
	r2 := newSvcRig(t, "")
	dir2 := t.TempDir()
	os.MkdirAll(filepath.Join(dir2, ".petalbook"), 0o755)
	os.WriteFile(filepath.Join(dir2, ".petalbook", "space.yml"), []byte("inbox: FromFile\n"), 0o644)
	e, err = r2.svc.Adopt(context.Background(), dir2, "", "Asked")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Asked" {
		t.Fatalf("the inbox asked for is not used: %q", e.Inbox)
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
// space is opened.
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
	// And the key taken away is the default.
	r.closeIdle(t)
	os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\n"), 0o644)
	_, release, err = r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Inbox" {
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
