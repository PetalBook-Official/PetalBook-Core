package spaces_test

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

func TestParseRemoteConfig(t *testing.T) {
	if _, ok := spaces.ParseRemoteConfig("{}"); ok {
		t.Fatal("an empty config is a connection")
	}
	if _, ok := spaces.ParseRemoteConfig(""); ok {
		t.Fatal("no config is a connection")
	}
	if _, ok := spaces.ParseRemoteConfig("not json"); ok {
		t.Fatal("garbage is a connection")
	}
	c, ok := spaces.ParseRemoteConfig(`{"url":"https://example.com/a.git","credential":"token"}`)
	if !ok || c.Branch != "main" || c.Credential != "token" {
		t.Fatalf("%+v %v", c, ok)
	}
}

func TestRegistrySetRemoteIsKeptAndReloaded(t *testing.T) {
	ctx := context.Background()
	r, st := newReg(t)
	a := ins(t, r, "AAAAAAAAAA", "A", "", t0)
	cfg := `{"url":"https://example.com/a.git","branch":"main","credential":"token"}`
	if err := r.SetRemote(ctx, a.ID, cfg, spaces.SyncOK); err != nil {
		t.Fatal(err)
	}
	got, _ := r.Get(a.ID)
	if got.Remote != cfg || got.Sync != spaces.SyncOK {
		t.Fatalf("%+v", got)
	}
	r2, err := spaces.Load(ctx, st)
	if err != nil {
		t.Fatal(err)
	}
	if g, _ := r2.Get(a.ID); g.Remote != cfg || g.Sync != spaces.SyncOK {
		t.Fatalf("after reload: %+v", g)
	}
	if err := r.SetRemote(ctx, a.ID, "", spaces.SyncLocal); err != nil {
		t.Fatal(err)
	}
	if g, _ := r.Get(a.ID); g.Remote != "{}" || g.Sync != spaces.SyncLocal {
		t.Fatalf("%+v", g)
	}
	if err := r.SetRemote(ctx, "NOSUCHSPAC", "{}", "local"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("%v", err)
	}
}

func newCreds(t *testing.T) (*spaces.FileCredentials, string) {
	t.Helper()
	lay := spaces.Layout{Dir: t.TempDir()}
	return spaces.NewFileCredentials(lay), lay.StateDir("SPACE00001")
}

func TestFileCredentialsKeepSecretsInPrivateFiles(t *testing.T) {
	c, state := newCreds(t)
	id := "SPACE00001"
	if _, _, ok, err := c.PublicKey(id); ok || err != nil {
		t.Fatalf("a key from nothing: %v %v", ok, err)
	}
	if _, err := c.Credential(id, spaces.CredSSH, "ssh://x"); !errors.Is(err, spaces.ErrNoCredential) {
		t.Fatalf("%v", err)
	}
	pub, fp, err := c.MakeKey(id, false)
	if err != nil || !strings.HasPrefix(pub, "ssh-ed25519 ") || !strings.HasPrefix(fp, "SHA256:") {
		t.Fatalf("%q %q %v", pub, fp, err)
	}
	if again, _, _ := c.MakeKey(id, false); again != pub {
		t.Fatal("a key was made twice")
	}
	if rot, _, _ := c.MakeKey(id, true); rot == pub {
		t.Fatal("rotating kept the key")
	}
	if err := c.SetToken(id, "", "a-token"); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "two\nlines"} {
		if err := c.SetToken(id, "", bad); err == nil {
			t.Fatalf("token %q accepted", bad)
		}
	}
	user, tok, ok, _ := c.Token(id)
	if user != "" || tok != "a-token" || !ok {
		t.Fatal("the token did not come back")
	}
	dir := filepath.Join(state, "remote")
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		fi, _ := e.Info()
		if runtime.GOOS != "windows" && fi.Mode().Perm() != 0o600 {
			t.Errorf("%s has mode %v", e.Name(), fi.Mode())
		}
		if strings.HasPrefix(e.Name(), ".secret-") {
			t.Errorf("a temporary file is left: %s", e.Name())
		}
	}
	if len(c.Secrets(id)) != 2 {
		t.Fatalf("secrets: %d", len(c.Secrets(id)))
	}
	cred, err := c.Credential(id, spaces.CredToken, "https://example.com/a.git")
	if _, isTok := cred.(gitstore.Token); err != nil || !isTok {
		t.Fatalf("%v %v", cred, err)
	}
	if err := c.Delete(id, spaces.CredToken); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Credential(id, spaces.CredToken, "x"); !errors.Is(err, spaces.ErrNoCredential) {
		t.Fatalf("%v", err)
	}
	if _, _, ok, _ := c.PublicKey(id); !ok {
		t.Fatal("deleting the token deleted the key")
	}
	if err := c.Delete(id, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the folder stays: %v", err)
	}
	if err := c.Delete(id, "other"); err == nil {
		t.Fatal("an unknown kind was accepted")
	}
}

func TestSyncErrorsAreScrubbedOfSecrets(t *testing.T) {
	c, _ := newCreds(t)
	id := "SPACE00001"
	c.SetToken(id, "", "tok-very-secret-123")
	reg, _ := newReg(t)
	m := spaces.New(spaces.Options{Registry: reg, Tick: -1, Open: func(context.Context, spaces.Entry) (*space.Space, error) { return nil, errors.New("not here") }})
	t.Cleanup(func() { m.CloseAll(context.Background()) })
	rs := spaces.NewRemoteService(spaces.RemoteOptions{Registry: reg, Manager: m, Creds: c})
	err := spaces.ScrubForTest(rs, id, &space.SyncError{Code: space.SyncOther, Msg: "fatal: https://x:tok-very-secret-123@example.com/a.git failed with tok-very-secret-123"})
	var se *space.SyncError
	if !errors.As(err, &se) || strings.Contains(se.Msg, "tok-very-secret-123") {
		t.Fatalf("%v", err)
	}
	plain := spaces.ScrubForTest(rs, id, errors.New("clone of tok-very-secret-123 failed"))
	if strings.Contains(plain.Error(), "tok-very-secret-123") {
		t.Fatalf("%v", plain)
	}
}

// A sync canceled by its caller (the engine shutting down, a request that went
// away) says nothing about the repository: it is not a failure, so the last
// sync before the space is closed still runs and pushes what was written.
func TestASyncCanceledByItsCallerIsNoFailure(t *testing.T) {
	reg, _ := newReg(t)
	m := spaces.New(spaces.Options{Registry: reg, Tick: -1, Open: func(context.Context, spaces.Entry) (*space.Space, error) { return nil, errors.New("not here") }})
	t.Cleanup(func() { m.CloseAll(context.Background()) })
	c, _ := newCreds(t)
	rs := spaces.NewRemoteService(spaces.RemoteOptions{Registry: reg, Manager: m, Creds: c})
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if spaces.NoteForTest(rs, canceled, "SPACE00001", &space.SyncError{Code: space.SyncOther, Msg: "the request was canceled"}) {
		t.Fatal("a sync canceled by the shutdown counted as a failure: the last sync before closing would be skipped")
	}
	if !spaces.NoteForTest(rs, context.Background(), "SPACE00002", &space.SyncError{Code: space.SyncOffline, Msg: "could not reach the remote"}) {
		t.Fatal("a real failure was not recorded")
	}
}

// The timer comes round more often than a space may be idle: if its syncs
// counted as use, a connected space would never close.
func TestTheTimersSyncsDoNotKeepASpaceOpen(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	ctx := context.Background()
	bare := filepath.Join(t.TempDir(), "remote.git")
	if out, err := exec.Command("git", "init", "--bare", "--quiet", "-b", "main", bare).CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	now := t0
	clock := func() time.Time { return now }
	reg, _ := newReg(t)
	e := ins(t, reg, "SPACE00001", "S", "", t0)
	lay := spaces.Layout{Dir: t.TempDir()}
	m := spaces.New(spaces.Options{Registry: reg, Tick: -1, Idle: 10 * time.Minute, Now: clock,
		Open: func(_ context.Context, e spaces.Entry) (*space.Space, error) {
			return space.Open(space.Options{Root: lay.Root(e), Name: e.Name, Identity: &space.Identity{SpaceID: e.ID},
				StateDir: lay.StateDir(e.ID), CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
		}})
	t.Cleanup(func() { m.CloseAll(ctx) })
	rs := spaces.NewRemoteService(spaces.RemoteOptions{Registry: reg, Manager: m, Creds: spaces.NewFileCredentials(lay),
		Interval: 5 * time.Minute, Jitter: -1, AllowLocal: true, Now: clock})
	sp, release, err := m.Acquire(ctx, e.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = rs.Connect(ctx, e.ID, sp, spaces.ConnectRequest{URL: filepath.ToSlash(bare), Branch: "main", Type: spaces.CredToken, Token: "a-token"})
	release()
	if err != nil {
		t.Fatal(err)
	}

	now = now.Add(6 * time.Minute)
	spaces.SyncDueForTest(rs, ctx)
	if info, _ := rs.Info(e.ID, sp); !info.LastSync.Equal(now) {
		t.Fatalf("the timer did not sync the space: last %v, now %v", info.LastSync, now)
	}
	m.Sweep()
	if len(m.OpenIDs()) != 1 {
		t.Fatal("the space closed before the idle time")
	}
	now = now.Add(6 * time.Minute)
	m.Sweep()
	if len(m.OpenIDs()) != 0 {
		t.Fatal("a sync of the timer counted as use")
	}
}
