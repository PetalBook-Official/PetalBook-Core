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
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// attachmentsWorld is the engine's API on a space that holds files committed
// long ago.
type attachmentsWorld struct {
	l    *Local
	sp   *space.Space
	base string
}

func gitDated(t *testing.T, dir string, age time.Duration, args ...string) {
	t.Helper()
	d := time.Now().Add(-age).UTC().Format(time.RFC3339)
	cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=Seed", "-c", "user.email=seed@example.test", "-c", "commit.gpgsign=false"}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_AUTHOR_DATE="+d, "GIT_COMMITTER_DATE="+d)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func newAttachmentsWorld(t *testing.T, files map[string]string) *attachmentsWorld {
	t.Helper()
	sp := openSpace(t)
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	for rel, data := range files {
		p := filepath.Join(sp.Root(), filepath.FromSlash(rel))
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	gitDated(t, sp.Root(), 30*24*time.Hour, "add", "-A")
	gitDated(t, sp.Root(), 30*24*time.Hour, "commit", "-qm", "seed")
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	l, err := newLocal(context.Background(), LocalOptions{Space: sp, State: st, DraftIdle: time.Hour, DraftMax: 2 * time.Hour}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(l.Close)
	return &attachmentsWorld{l, sp, "/api/spaces/" + LocalSpaceID}
}

func (w *attachmentsWorld) post(t *testing.T, path, body string) (int, map[string]any) {
	t.Helper()
	rec := send(t, w.l, "POST", w.base+path, "application/json", []byte(body))
	var out map[string]any
	json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestAttachmentCleanupRoutes(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"assets/a/old.png": "old", "assets/a/draft.png": "drafted", "assets/a/used.png": "used", "assets/a/other.png": "o!"})
	p, err := w.sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "![u](assets/a/used.png)\n"})
	if err != nil {
		t.Fatal(err)
	}
	// An unsaved draft of the page names another file.
	if _, err := w.l.drafts.Put(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, "", p.Rev, p.Meta, "![d](assets/a/draft.png)\n"); err != nil {
		t.Fatal(err)
	}

	// The checks list the two files nothing refers to, the draft's file left out.
	rec := send(t, w.l, "GET", w.base+"/checks", "", nil)
	var checks struct {
		Counts map[string]int `json:"counts"`
		Items  []struct {
			Kind   string         `json:"kind"`
			Path   string         `json:"path"`
			Detail map[string]any `json:"detail"`
		} `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &checks); err != nil || rec.Code != 200 {
		t.Fatalf("%d %v %s", rec.Code, err, rec.Body)
	}
	if checks.Counts["unreferenced_attachment"] != 2 || len(checks.Items) != 2 || checks.Items[0].Path != "assets/a/old.png" || checks.Items[0].Detail["bytes"] != float64(3) {
		t.Fatalf("checks %s", rec.Body)
	}

	// Refusals.
	for _, body := range []string{`{}`, `{"all":true,"paths":["assets/a/old.png"]}`, `{"paths":[]}`, `not json`} {
		if code, _ := w.post(t, "/attachments/cleanup", body); code != 400 {
			t.Errorf("%s: %d", body, code)
		}
	}
	// A dry run changes nothing.
	code, out := w.post(t, "/attachments/cleanup", `{"all":true,"dryRun":true}`)
	if code != 200 || out["commit"] != nil || len(out["removed"].([]any)) != 2 {
		t.Fatalf("dry run %d %v", code, out)
	}
	if _, err := os.Stat(filepath.Join(w.sp.Root(), "assets/a/old.png")); err != nil {
		t.Fatal("a dry run removed a file")
	}
	// The real thing: the file a draft names, and the one a page names, are kept.
	code, out = w.post(t, "/attachments/cleanup", `{"paths":["assets/a/old.png","assets/a/draft.png","assets/a/used.png","assets/a/none.png","../x"]}`)
	if code != 200 {
		t.Fatalf("%d %v", code, out)
	}
	removed := out["removed"].([]any)
	if len(removed) != 1 || removed[0].(map[string]any)["path"] != "assets/a/old.png" || out["commit"] == nil {
		t.Fatalf("%v", out)
	}
	reasons := map[string]string{}
	for _, k := range out["kept"].([]any) {
		m := k.(map[string]any)
		reasons[m["path"].(string)] = m["reason"].(string)
	}
	if reasons["assets/a/draft.png"] != "referenced" || reasons["assets/a/used.png"] != "referenced" || reasons["assets/a/none.png"] != "missing" || reasons["../x"] != "invalid" {
		t.Fatalf("kept %v", reasons)
	}

	// Removed, and restored.
	rec = send(t, w.l, "GET", w.base+"/attachments/removed", "", nil)
	var rem struct {
		Items []struct {
			Path, RemovedAt, RemovedBy, Commit string
			Bytes                              int64
		} `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &rem); err != nil || rec.Code != 200 || len(rem.Items) != 1 || rem.Items[0].Path != "assets/a/old.png" || rem.Items[0].Bytes != 3 || rem.Items[0].Commit != out["commit"] {
		t.Fatalf("removed %d %s", rec.Code, rec.Body)
	}
	if code, out := w.post(t, "/attachments/restore", `{"paths":["assets/a/old.png"]}`); code != 200 || len(out["restored"].([]any)) != 1 {
		t.Fatalf("restore %d %v", code, out)
	}
	if b, _ := os.ReadFile(filepath.Join(w.sp.Root(), "assets/a/old.png")); string(b) != "old" {
		t.Fatalf("restored %q", b)
	}
	if code, out := w.post(t, "/attachments/restore", `{"paths":["assets/a/old.png"]}`); code != 409 || out["error"] != "exists" {
		t.Fatalf("again %d %v", code, out)
	}
	if code, out := w.post(t, "/attachments/restore", `{"paths":["assets/a/gone.png"]}`); code != 404 || out["error"] != "not_found" {
		t.Fatalf("never removed %d %v", code, out)
	}
	if code, _ := w.post(t, "/attachments/restore", `{"paths":[]}`); code != 400 {
		t.Fatalf("no paths %d", code)
	}
}

// commitless keeps one attachment outside the space and removes it without a commit.
type commitless struct {
	*passFake
	removed []space.AssetRemoval
}

func (f *commitless) Lookup(string) (space.AssetInfo, bool) {
	return space.AssetInfo{ID: passID, Size: 3}, len(f.removed) == 0
}
func (f *commitless) Files() []space.AssetListing {
	return []space.AssetListing{{Rel: "p/a.png", Bytes: 3}}[:1-len(f.removed)]
}
func (f *commitless) Added(context.Context) (map[string]time.Time, error) {
	return map[string]time.Time{"p/a.png": time.Now().Add(-30 * 24 * time.Hour)}, nil
}
func (f *commitless) Remove(context.Context, []string, string, gitstore.Identity, gitstore.Identity) (string, error) {
	f.removed = []space.AssetRemoval{{Rel: "p/a.png", Bytes: 3, Removal: "secret", Time: time.Now(), By: "Ann"}}
	return "", nil
}
func (f *commitless) Removals(context.Context) ([]space.AssetRemoval, error) { return f.removed, nil }
func (f *commitless) Restore(_ context.Context, rs []space.AssetRestore, _ string, _, _ gitstore.Identity) (string, error) {
	if len(rs) != 1 || rs[0] != (space.AssetRestore{Rel: "p/a.png", Removal: "secret"}) {
		return "", space.ErrNotFound
	}
	f.removed = nil
	return "", nil
}

func TestACleanupWithoutACommitAnswersNull(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"notes.txt": "n"})
	w.sp.SetAssets(&commitless{passFake: newPassFake()})
	code, out := w.post(t, "/attachments/cleanup", `{"all":true}`)
	if commit, there := out["commit"]; code != 200 || len(out["removed"].([]any)) != 1 || commit != nil || !there {
		t.Fatalf("%d %v", code, out)
	}
	rec := send(t, w.l, "GET", w.base+"/attachments/removed", "", nil)
	if b := rec.Body.String(); rec.Code != 200 || !strings.Contains(b, `"commit":null`) || !strings.Contains(b, "assets/p/a.png") || strings.Contains(b, "secret") {
		t.Fatalf("%d %s", rec.Code, b)
	}
	if code, out := w.post(t, "/attachments/restore", `{"paths":["assets/p/a.png"]}`); code != 200 {
		t.Fatalf("%d %v", code, out)
	}
}
