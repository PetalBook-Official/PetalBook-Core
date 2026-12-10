package localapi

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

func (w *attachmentsWorld) put(t *testing.T, path, body string) (int, map[string]any) {
	t.Helper()
	rec := send(t, w.l, "PUT", w.base+path, "application/json", []byte(body))
	var out map[string]any
	json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func (w *attachmentsWorld) has(rel string) bool {
	_, err := os.Stat(filepath.Join(w.sp.Root(), filepath.FromSlash(rel)))
	return err == nil
}

func TestTheAutomaticCleanupSettingOfTheEngineIsTheSpacesOwnAndNothingAbove(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"assets/a/old.png": "old"})
	rec := send(t, w.l, "GET", w.base+"/attachments/auto-cleanup", "", nil)
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var got map[string]any
	json.Unmarshal(rec.Body.Bytes(), &got)
	eff := got["effective"].(map[string]any)
	if got["enabled"] != nil || got["days"] != nil || eff["enabled"] != false || eff["days"] != float64(30) ||
		got["enabledLocked"] != false || got["daysMin"] != float64(7) || got["daysMax"] != float64(365) || got["enabledBy"] != "default" {
		t.Fatalf("default: %s", rec.Body)
	}
	for _, body := range []string{`{}`, `{"enabled":"yes"}`, `{"days":6}`, `{"days":366}`, `{"days":2.5}`, `{"other":1}`, `nope`} {
		if code, _ := w.put(t, "/attachments/auto-cleanup", body); code != 400 {
			t.Errorf("%s: %d", body, code)
		}
	}
	code, out := w.put(t, "/attachments/auto-cleanup", `{"enabled":true,"days":10}`)
	eff = out["effective"].(map[string]any)
	if code != 200 || out["enabled"] != true || out["days"] != float64(10) || eff["enabled"] != true || eff["days"] != float64(10) || out["enabledBy"] != "space" {
		t.Fatalf("%d %v", code, out)
	}
	// null follows again; one key leaves the other alone.
	code, out = w.put(t, "/attachments/auto-cleanup", `{"days":null}`)
	if code != 200 || out["days"] != nil || out["enabled"] != true || out["effective"].(map[string]any)["days"] != float64(30) {
		t.Fatalf("%d %v", code, out)
	}
	if code, out = w.put(t, "/attachments/auto-cleanup", `{"enabled":null}`); code != 200 || out["enabled"] != nil {
		t.Fatalf("%d %v", code, out)
	}
}

func TestTheEnginesDailyPassRemovesOldUnreferencedFilesOfSpacesThatHaveItOn(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"assets/a/old.png": "old", "assets/a/used.png": "used", "assets/a/drafted.png": "drafted"})
	p, err := w.sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "![u](assets/a/used.png)\n"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.l.drafts.Put(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, "", p.Rev, p.Meta, "![d](assets/a/drafted.png)\n"); err != nil {
		t.Fatal(err)
	}
	// Off: nothing happens.
	if n := w.l.RunAutoCleanup(context.Background()); n != 0 || !w.has("assets/a/old.png") {
		t.Fatalf("off: removed %d", n)
	}
	// On, with the files 30 days old and the space asking 60: nothing yet.
	if code, _ := w.put(t, "/attachments/auto-cleanup", `{"enabled":true,"days":60}`); code != 200 {
		t.Fatal(code)
	}
	if n := w.l.RunAutoCleanup(context.Background()); n != 0 || !w.has("assets/a/old.png") {
		t.Fatalf("too young for 60 days: removed %d", n)
	}
	// 20 days: only the one nothing refers to, in one commit that says so.
	if code, _ := w.put(t, "/attachments/auto-cleanup", `{"days":20}`); code != 200 {
		t.Fatal(code)
	}
	if n := w.l.RunAutoCleanup(context.Background()); n != 1 || w.has("assets/a/old.png") || !w.has("assets/a/used.png") || !w.has("assets/a/drafted.png") {
		t.Fatalf("on: removed %d", n)
	}
	if msg := gitOut(t, w.sp.Root(), "log", "-1", "--format=%B"); !strings.HasPrefix(msg, "Automatically remove 1 attachment no page refers to") || !strings.Contains(msg, "PetalBook-Removed-Attachments: 1") {
		t.Fatalf("message %q", msg)
	}
	// The undo is the route's.
	rec := send(t, w.l, "GET", w.base+"/attachments/removed", "", nil)
	if !strings.Contains(rec.Body.String(), "assets/a/old.png") {
		t.Fatalf("removed list %s", rec.Body)
	}
	code, out := w.post(t, "/attachments/restore", `{"paths":["assets/a/old.png"]}`)
	if code != 200 || !w.has("assets/a/old.png") {
		t.Fatalf("restore %d %v", code, out)
	}
	// A second pass has nothing to remove and makes no commit.
	head := gitOut(t, w.sp.Root(), "rev-parse", "HEAD")
	if n := w.l.RunAutoCleanup(context.Background()); n != 0 || gitOut(t, w.sp.Root(), "rev-parse", "HEAD") != head {
		t.Fatalf("again: removed %d", n)
	}
}

func TestTheEnginesPassIsDueOncePerDay(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"assets/a/x.png": "x"})
	ctx := context.Background()
	now := time.Now()
	if !w.l.autoCleanupDue(ctx, now) {
		t.Fatal("the first pass is due")
	}
	if w.l.autoCleanupDue(ctx, now.Add(23*time.Hour)) {
		t.Fatal("not due after 23 hours")
	}
	if !w.l.autoCleanupDue(ctx, now.Add(25*time.Hour)) {
		t.Fatal("due after 25 hours")
	}
}

func TestTheEnginesLoopRunsThePassWhileItRuns(t *testing.T) {
	t.Parallel()
	sp := openSpace(t)
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	os.MkdirAll(filepath.Join(sp.Root(), "assets/a"), 0o755)
	if err := os.WriteFile(filepath.Join(sp.Root(), "assets/a/old.png"), []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitDated(t, sp.Root(), 30*24*time.Hour, "add", "-A")
	gitDated(t, sp.Root(), 30*24*time.Hour, "commit", "-qm", "seed")
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if _, err := st.Q().Exec(context.Background(), `INSERT INTO meta(key, value) VALUES (?, ?)`, autoCleanupKey(LocalSpaceID), `{"enabled":true,"days":7}`); err != nil {
		t.Fatal(err)
	}
	l, err := newLocal(context.Background(), LocalOptions{Space: sp, State: st, DraftIdle: time.Hour, DraftMax: 2 * time.Hour,
		AutoCleanupTick: time.Hour, AutoCleanupFirst: 10 * time.Millisecond}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	gone := func() bool { _, err := os.Stat(filepath.Join(sp.Root(), "assets/a/old.png")); return err != nil }
	deadline := time.Now().Add(10 * time.Second)
	for !gone() && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if !gone() {
		t.Fatal("the loop never ran the pass")
	}
}

func gitOut(t *testing.T, dir string, args ...string) string {
	t.Helper()
	out, err := exec.Command("git", append([]string{"-C", dir}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// syncedProvider shows the one space of a fixed provider as one that follows a remote.
type syncedProvider struct{ spaces.Provider }

func (p syncedProvider) List() []spaces.Entry {
	l := append([]spaces.Entry(nil), p.Provider.List()...)
	for i := range l {
		l[i].Sync = spaces.SyncOK
	}
	return l
}

func TestTheEnginesPassLeavesASpaceThatFollowsARemoteToTheManualRoute(t *testing.T) {
	t.Parallel()
	sp := openSpace(t)
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	os.MkdirAll(filepath.Join(sp.Root(), "assets/a"), 0o755)
	os.WriteFile(filepath.Join(sp.Root(), "assets/a/old.png"), []byte("old"), 0o644)
	gitDated(t, sp.Root(), 30*24*time.Hour, "add", "-A")
	gitDated(t, sp.Root(), 30*24*time.Hour, "commit", "-qm", "seed")
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if _, err := st.Q().Exec(context.Background(), `INSERT INTO meta(key, value) VALUES (?, ?)`, autoCleanupKey(LocalSpaceID), `{"enabled":true,"days":7}`); err != nil {
		t.Fatal(err)
	}
	l, err := newLocal(context.Background(), LocalOptions{Spaces: syncedProvider{spaces.NewFixed(LocalSpaceID, sp, "Inbox")}, State: st,
		DraftIdle: time.Hour, DraftMax: 2 * time.Hour, AutoCleanupTick: -1}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	if n := l.RunAutoCleanup(context.Background()); n != 0 {
		t.Fatalf("removed %d", n)
	}
	if _, err := os.Stat(filepath.Join(sp.Root(), "assets/a/old.png")); err != nil {
		t.Fatal("a space that follows a remote was cleaned")
	}
}
