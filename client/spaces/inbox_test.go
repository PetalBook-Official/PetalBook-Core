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
		r := newSvcRig(t, "收件箱")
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
}

// A file with no key: what was asked for is used and written; with nothing asked for it is Inbox, not
// the engine's word for the spaces it makes, and nothing is written.
func TestInboxOfAdoptWithNoKeyIsTheRequestElseInbox(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "收件箱")
	dir := t.TempDir()
	e, err := r.svc.Adopt(context.Background(), dir, "", "Asked")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Asked" || !strings.Contains(spaceYML(t, dir), "inbox: Asked") {
		t.Fatalf("inbox %q\n%s", e.Inbox, spaceYML(t, dir))
	}
	dir2 := t.TempDir()
	e, err = r.svc.Adopt(context.Background(), dir2, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if e.Inbox != "Inbox" || strings.Contains(spaceYML(t, dir2), "inbox") {
		t.Fatalf("inbox %q\n%s", e.Inbox, spaceYML(t, dir2))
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

// A key in the file wins: a change of inbox: in the file (a pull, an edit) is in the registry when the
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
	r.closeIdle(t)
	if err := os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\ninbox: Pulled/Again\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	_, release, err = r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Pulled/Again" {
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

// No key means no opinion: a space made before the inbox was kept in its file has it only in the
// registry, and opening it, or a sync, leaves it as it is (and writes nothing).
func TestInboxOfAnOlderSpaceIsKeptWhenTheFileHasNoKey(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	r.closeIdle(t)
	yml := filepath.Join(r.svc.Root(e), ".petalbook", "space.yml")
	if err := os.WriteFile(yml, []byte("name: Notes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := r.reg.UpdateNameInbox(ctx, e.ID, "Notes", "收件箱"); err != nil {
		t.Fatal(err)
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "收件箱" {
		t.Fatalf("after opening inbox = %q", got.Inbox)
	}
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	if y := spaceYML(t, r.svc.Root(e)); strings.Contains(y, "inbox") {
		t.Fatalf("opening wrote to space.yml:\n%s", y)
	}
	// A sync that brings a file with no key (or one that lost it) does not reset it either.
	rs := newNoteRig(t, r)
	spaces.NoteSpaceForTest(rs, ctx, e.ID, sp, nil)
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "收件箱" {
		t.Fatalf("after a sync inbox = %q", got.Inbox)
	}
	// A key it brings does win.
	if err := os.WriteFile(yml, []byte("name: Notes\ninbox: Pulled\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	spaces.NoteSpaceForTest(rs, ctx, e.ID, sp, nil)
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Pulled" {
		t.Fatalf("after a sync with a key inbox = %q", got.Inbox)
	}
	// And the key taken away again is not a reset.
	if err := os.WriteFile(yml, []byte("name: Notes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	spaces.NoteSpaceForTest(rs, ctx, e.ID, sp, nil)
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Pulled" {
		t.Fatalf("after a sync that lost the key inbox = %q", got.Inbox)
	}
}

func newNoteRig(t *testing.T, r *svcRig) *spaces.RemoteService {
	t.Helper()
	c, _ := newCreds(t)
	return spaces.NewRemoteService(spaces.RemoteOptions{Registry: r.reg, Manager: r.mgr, Creds: c})
}

// PATCH writes the key whenever it carries an inbox, also one equal to what the registry has, so a space
// whose file never had one gets it, and setting Inbox is written as Inbox.
func TestInboxPatchWritesTheFileEvenWhenItEqualsTheCache(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	same := "Inbox"
	if e, err = r.svc.Update(ctx, e.ID, nil, &same); err != nil {
		t.Fatal(err)
	}
	if y := spaceYML(t, r.svc.Root(e)); !strings.Contains(y, "inbox: Inbox") {
		t.Fatalf("space.yml:\n%s", y)
	}
	// A sync with no key afterwards keeps the PATCH's value.
	other := "Elsewhere"
	if e, err = r.svc.Update(ctx, e.ID, nil, &other); err != nil {
		t.Fatal(err)
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	os.WriteFile(filepath.Join(r.svc.Root(e), ".petalbook", "space.yml"), []byte("name: Notes\n"), 0o644)
	spaces.NoteSpaceForTest(newNoteRig(t, r), ctx, e.ID, sp, nil)
	if got, _ := r.mgr.Get(e.ID); got.Inbox != "Elsewhere" {
		t.Fatalf("inbox = %q", got.Inbox)
	}
}

// One rule for spaces: no leading or trailing space, as when a file is read.
func TestInboxWithSurroundingSpaceIsRefused(t *testing.T) {
	t.Parallel()
	r := newSvcRig(t, "")
	ctx := context.Background()
	e, err := r.svc.Create(ctx, "Notes", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{" Notes", "Notes ", "\tNotes"} {
		if _, err := r.svc.Update(ctx, e.ID, nil, &bad); err == nil {
			t.Errorf("Update accepted %q", bad)
		}
		if _, err := r.svc.Create(ctx, "X", bad); err == nil {
			t.Errorf("Create accepted %q", bad)
		}
	}
}
