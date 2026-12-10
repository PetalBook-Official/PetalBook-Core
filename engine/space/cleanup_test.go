package space

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"petalbook.app/core/engine/page"
	"reflect"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
)

// gitAt runs git with commits dated age ago.
func gitAt(t *testing.T, dir string, age time.Duration, args ...string) string {
	t.Helper()
	d := time.Now().Add(-age).UTC().Format(time.RFC3339)
	cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=Seed", "-c", "user.email=seed@example.test", "-c", "commit.gpgsign=false"}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_SYSTEM=/dev/null", "GIT_AUTHOR_DATE="+d, "GIT_COMMITTER_DATE="+d)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// seed writes files under the space's root and commits them as of age ago.
func seed(t *testing.T, s *Space, age time.Duration, files map[string]string) {
	t.Helper()
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	for rel, data := range files {
		p := filepath.Join(s.Root(), filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	gitAt(t, s.Root(), age, "add", "-A")
	gitAt(t, s.Root(), age, "commit", "-qm", "seed")
}

const day = 24 * time.Hour

func revCount(t *testing.T, root string) string {
	return git(t, root, "rev-list", "--count", "HEAD")
}

func paths(fs []AttachmentFile) []string {
	out := []string{}
	for _, f := range fs {
		out = append(out, f.Path)
	}
	return out
}

func keptMap(ks []KeptAttachment) map[string]string {
	m := map[string]string{}
	for _, k := range ks {
		m[k.Path] = k.Reason
	}
	return m
}

func TestOnlyOldUnreferencedFilesAreListedAndRemovedInOneCommit(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "![a](assets/p1/used.png)\n")
	seed(t, s, 30*day, map[string]string{"assets/p1/used.png": "used", "assets/p1/old1.png": "old one", "assets/p2/old2.pdf": "old two!"})
	seed(t, s, 3*day, map[string]string{"assets/p1/young.png": "young"})
	ctx := context.Background()

	items, more, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil || more {
		t.Fatalf("%v %v", err, more)
	}
	var got []string
	for _, it := range items {
		got = append(got, it.Path)
		if it.Since.IsZero() || time.Since(it.Since) < 29*day {
			t.Errorf("since of %s: %v", it.Path, it.Since)
		}
	}
	if want := []string{"assets/p1/old1.png", "assets/p2/old2.pdf"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("listed %v, want %v", got, want)
	}
	if items[0].Bytes != 7 || items[1].Bytes != 8 {
		t.Errorf("sizes: %+v", items)
	}

	before := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{Name: "Bo", Email: "bo@example.test"}, CleanupInput{All: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths(res.Removed), got) || len(res.Kept) != 0 || res.Commit == "" || res.More {
		t.Fatalf("%+v", res)
	}
	if git(t, s.Root(), "rev-list", "--count", before+"..HEAD") != "1" {
		t.Fatalf("not one commit since %s", before)
	}
	if head := git(t, s.Root(), "rev-parse", "HEAD"); head != res.Commit {
		t.Fatalf("commit %s, head %s", res.Commit, head)
	}
	msg := git(t, s.Root(), "log", "-1", "--format=%B")
	if !strings.Contains(msg, "PetalBook-Removed-Attachments: 2") || !strings.Contains(msg, "assets/p1/old1.png") {
		t.Fatalf("message: %q", msg)
	}
	if by := git(t, s.Root(), "log", "-1", "--format=%an"); by != "Bo" {
		t.Fatalf("author %q", by)
	}
	if changed := git(t, s.Root(), "show", "--name-status", "--format=", "HEAD"); changed != "D\tassets/p1/old1.png\nD\tassets/p2/old2.pdf" {
		t.Fatalf("the commit changed:\n%s", changed)
	}
	for _, p := range []string{"assets/p1/used.png", "assets/p1/young.png"} {
		if !exists(s, p) {
			t.Errorf("%s was removed", p)
		}
	}
	if exists(s, "assets/p2") {
		t.Error("the empty folder was left")
	}
	if st := git(t, s.Root(), "status", "--porcelain"); st != "" {
		t.Fatalf("status %q", st)
	}
}

func TestAPathReferredToAgainBetweenTheListAndTheRemovalIsKept(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "Doc"), "text\n")
	seed(t, s, 30*day, map[string]string{"assets/x/a.png": "a", "assets/x/b.png": "b"})
	ctx := context.Background()
	items, _, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil || len(items) != 2 {
		t.Fatalf("%v %v", items, err)
	}
	// A page comes to refer to a file after it was listed.
	if _, err := s.Update(Author{}, p.ID, p.Rev, func(m page.Meta, body string) (page.Meta, string, error) {
		return m, body + "![a](assets/x/a.png)\n", nil
	}); err != nil {
		t.Fatal(err)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{items[0].Path, items[1].Path}})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/x/b.png"}) || keptMap(res.Kept)["assets/x/a.png"] != KeptReferenced {
		t.Fatalf("%+v", res)
	}
	if !exists(s, "assets/x/a.png") || exists(s, "assets/x/b.png") {
		t.Fatal("wrong files left")
	}
}

func TestAFileEditedOnDiskToReferToItIsKept(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "Doc"), "text\n")
	seed(t, s, 30*day, map[string]string{"assets/x/a.png": "a"})
	// Someone edits the page file by hand; the index has not looked yet.
	file := filepath.Join(s.Root(), p.Path)
	b, _ := os.ReadFile(file)
	os.WriteFile(file, append(b, []byte("![a](assets/x/a.png)\n")...), 0o644)
	res, err := s.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{Paths: []string{"assets/x/a.png"}})
	if err != nil || len(res.Removed) != 0 || keptMap(res.Kept)["assets/x/a.png"] != KeptReferenced || !exists(s, "assets/x/a.png") {
		t.Fatalf("%v %+v", err, res)
	}
}

func TestAFileADraftNamesIsKept(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/d/draft.png": "d", "assets/d/other.png": "o", "assets/d/viaSource.png": "s"})
	ctx := context.Background()
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{DryRun: true, All: true, Referenced: []string{"assets/d/draft.png"}})
	if err != nil {
		t.Fatal(err)
	}
	if reflect.DeepEqual(paths(res.Removed), nil) || strings.Contains(strings.Join(paths(res.Removed), ","), "draft.png") {
		t.Fatalf("a file a draft names would go: %+v", res)
	}
	// The listing and the cleanup both ask the source the host gave.
	s.SetAssetRefSource(func(context.Context) ([]string, error) {
		return []string{"![x](../assets/d/viaSource.png)"}, nil
	})
	items, _, err := s.UnreferencedAttachments(ctx, []string{"assets/d/draft.png"}, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Path != "assets/d/other.png" {
		t.Fatalf("listed: %+v", items)
	}
	res, err = s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/d/draft.png", "assets/d/viaSource.png", "assets/d/other.png"}, Referenced: []string{"assets/d/draft.png"}})
	if err != nil {
		t.Fatal(err)
	}
	k := keptMap(res.Kept)
	if k["assets/d/draft.png"] != KeptReferenced || k["assets/d/viaSource.png"] != KeptReferenced || !reflect.DeepEqual(paths(res.Removed), []string{"assets/d/other.png"}) {
		t.Fatalf("%+v", res)
	}
	// A source that fails stops the cleanup: what drafts name is not known.
	s.SetAssetRefSource(func(context.Context) ([]string, error) { return nil, errors.New("down") })
	if _, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/d/draft.png"}}); err == nil {
		t.Fatal("a cleanup went ahead without knowing the drafts")
	}
}

func TestAFileNamedInATemplateIsKept(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/t/logo.png": "l", ".petalbook/templates/Letter.md": "---\ntitle: Letter\n---\n![logo](../../assets/t/logo.png)\n"})
	items, _, err := s.UnreferencedAttachments(context.Background(), nil, 0)
	if err != nil || len(items) != 0 {
		t.Fatalf("%v %+v", err, items)
	}
}

func TestTheSevenDayRuleUsesTheCommitThatAddedTheFile(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 20*day, map[string]string{"assets/a/old.png": "old", "assets/a/changed.png": "v1", "assets/a/readded.png": "r1"})
	seed(t, s, 6*day, map[string]string{"assets/a/six.png": "six"})
	seed(t, s, 8*day, map[string]string{"assets/a/eight.png": "eight"})
	// Removed and added again 2 days ago: as young as that.
	git(t, s.Root(), "rm", "-q", "assets/a/readded.png")
	gitAt(t, s.Root(), 10*day, "commit", "-qm", "rm")
	seed(t, s, 2*day, map[string]string{"assets/a/readded.png": "r1"})
	// A file with changes not committed, and one not committed at all.
	os.WriteFile(filepath.Join(s.Root(), "assets/a/changed.png"), []byte("v2"), 0o644)
	os.WriteFile(filepath.Join(s.Root(), "assets/a/fresh.png"), []byte("fresh"), 0o644)
	ctx := context.Background()

	items, _, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, it := range items {
		got = append(got, it.Path)
	}
	if want := []string{"assets/a/eight.png", "assets/a/old.png"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("listed %v, want %v", got, want)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/a/old.png", "assets/a/six.png", "assets/a/eight.png", "assets/a/readded.png", "assets/a/changed.png", "assets/a/fresh.png"}})
	if err != nil {
		t.Fatal(err)
	}
	k := keptMap(res.Kept)
	for _, p := range []string{"assets/a/six.png", "assets/a/readded.png", "assets/a/changed.png", "assets/a/fresh.png"} {
		if k[p] != KeptRecent {
			t.Errorf("%s: %q", p, k[p])
		}
	}
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/a/old.png", "assets/a/eight.png"}) {
		t.Fatalf("removed %v", paths(res.Removed))
	}
	for _, p := range []string{"assets/a/six.png", "assets/a/readded.png", "assets/a/changed.png", "assets/a/fresh.png"} {
		if !exists(s, p) {
			t.Errorf("%s was removed", p)
		}
	}
	if string(mustRead(t, s, "assets/a/changed.png")) != "v2" {
		t.Error("an uncommitted change was lost")
	}
}

func mustRead(t *testing.T, s *Space, rel string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(s.Root(), filepath.FromSlash(rel)))
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestPathsThatAreNotFilesUnderAssetsAreKeptWithAReason(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	seed(t, s, 30*day, map[string]string{"assets/a/ok.png": "ok", "other/file.png": "elsewhere", "assets/.hidden/x.png": "h"})
	ctx := context.Background()
	bad := []string{"other/file.png", "../escape.png", "/etc/passwd", "assets/../other/file.png", "assets", "assets/", "assets/a", "assets//a/ok.png", "assets/a/./ok.png", "assets/.hidden/x.png", "assets/a/ok.png/", "Assets/a/ok.png", "assets\\a\\ok.png", "assets/a/\x00.png", ""}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: append(bad, "assets/a/missing.png", "assets/a/ok.png")})
	if err != nil {
		t.Fatal(err)
	}
	k := keptMap(res.Kept)
	for _, p := range bad {
		if k[p] != KeptInvalid && !(p == "assets/a" && k[p] != "") {
			t.Errorf("%q: %q", p, k[p])
		}
	}
	if k["assets/a/missing.png"] != KeptMissing {
		t.Errorf("missing: %q", k["assets/a/missing.png"])
	}
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/a/ok.png"}) {
		t.Fatalf("removed %v", paths(res.Removed))
	}
	for _, p := range []string{"other/file.png", "assets/.hidden/x.png"} {
		if !exists(s, p) {
			t.Errorf("%s was removed", p)
		}
	}
	if _, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{}); err == nil {
		t.Error("no paths and not all was accepted")
	}
	many := make([]string, MaxCleanupPaths+1)
	for i := range many {
		many[i] = "assets/a/x.png"
	}
	var inv *InvalidError
	if _, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: many}); !errors.As(err, &inv) {
		t.Errorf("too many: %v", err)
	}
}

func TestASymbolicLinkUnderAssetsIsNeverFollowedOrRemoved(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	outside := t.TempDir()
	os.WriteFile(filepath.Join(outside, "precious.txt"), []byte("do not delete"), 0o644)
	os.MkdirAll(filepath.Join(outside, "dir"), 0o755)
	os.WriteFile(filepath.Join(outside, "dir", "inside.txt"), []byte("nor this"), 0o644)
	seed(t, s, 30*day, map[string]string{"assets/a/ok.png": "ok"})
	if err := os.Symlink(filepath.Join(outside, "precious.txt"), filepath.Join(s.Root(), "assets/a/filelink.png")); err != nil {
		t.Skip("no symbolic links here")
	}
	os.Symlink(outside, filepath.Join(s.Root(), "assets/dirlink"))
	os.Symlink(filepath.Join(outside, "dir"), filepath.Join(s.Root(), "assets/a/sub"))
	// Committed long ago, so that age does not keep them.
	gitAt(t, s.Root(), 30*day, "add", "-A")
	gitAt(t, s.Root(), 30*day, "commit", "-qm", "links")
	ctx := context.Background()

	items, _, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].Path != "assets/a/ok.png" {
		t.Fatalf("listed %+v", items)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/a/filelink.png", "assets/dirlink/precious.txt", "assets/dirlink/dir/inside.txt", "assets/a/sub/inside.txt", "assets/dirlink", "assets/a/ok.png"}})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/a/ok.png"}) || len(res.Kept) != 5 {
		t.Fatalf("%+v", res)
	}
	for _, k := range res.Kept {
		if k.Reason != KeptInvalid && k.Reason != KeptMissing {
			t.Errorf("%+v", k)
		}
	}
	for _, f := range []string{"precious.txt", "dir/inside.txt"} {
		if _, err := os.Stat(filepath.Join(outside, f)); err != nil {
			t.Errorf("%s outside the space was removed", f)
		}
	}
	for _, l := range []string{"assets/a/filelink.png", "assets/dirlink", "assets/a/sub"} {
		if _, err := os.Lstat(filepath.Join(s.Root(), l)); err != nil {
			t.Errorf("the link %s was removed", l)
		}
	}
	// "all" does not reach through them either.
	if r, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{All: true}); err != nil || len(r.Removed) != 0 {
		t.Fatalf("%v %+v", err, r)
	}
	if _, err := os.Stat(filepath.Join(outside, "precious.txt")); err != nil {
		t.Fatal("precious.txt is gone")
	}
}

func TestAssetsThatIsALinkIsNotWalked(t *testing.T) {
	t.Parallel()
	s := open(t)
	outside := t.TempDir()
	os.MkdirAll(filepath.Join(outside, "p"), 0o755)
	os.WriteFile(filepath.Join(outside, "p", "x.png"), []byte("x"), 0o644)
	if err := os.Symlink(outside, filepath.Join(s.Root(), "assets")); err != nil {
		t.Skip("no symbolic links here")
	}
	gitAt(t, s.Root(), 30*day, "add", "-A")
	gitAt(t, s.Root(), 30*day, "commit", "-qm", "assets is a link")
	ctx := context.Background()
	if items, _, err := s.UnreferencedAttachments(ctx, nil, 0); err != nil || len(items) != 0 {
		t.Fatalf("%v %+v", err, items)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/p/x.png"}})
	if err != nil || len(res.Removed) != 0 {
		t.Fatalf("%v %+v", err, res)
	}
	if _, err := os.Stat(filepath.Join(outside, "p", "x.png")); err != nil {
		t.Fatal("a file outside the space was removed")
	}
}

func TestDryRunRemovesNothing(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1", "assets/a/two.png": "22"})
	before := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{All: true, DryRun: true})
	if err != nil || res.Commit != "" || len(res.Removed) != 2 {
		t.Fatalf("%v %+v", err, res)
	}
	if git(t, s.Root(), "rev-parse", "HEAD") != before || !exists(s, "assets/a/one.png") || !exists(s, "assets/a/two.png") {
		t.Fatal("a dry run changed the space")
	}
	if rs, err := s.RemovedAttachments(context.Background()); err != nil || len(rs) != 0 {
		t.Fatalf("%v %+v", err, rs)
	}
}

func TestACrashInTheMiddleOfACleanupLeavesAConsistentSpace(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"attachments journaled", "attachment removed", "attachments removed"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			needGit(t)
			root := t.TempDir()
			s := openAt(t, root)
			seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1", "assets/a/two.png": "22", "assets/b/three.png": "333"})
			s.step = func(name string) error {
				if name == step {
					panic(crashed{})
				}
				return nil
			}
			func() {
				defer func() {
					if r := recover(); r == nil {
						t.Fatalf("never reached %q", step)
					} else if _, ok := r.(crashed); !ok {
						panic(r)
					}
				}()
				s.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{All: true})
			}()
			crash(s)
			s2 := openAt(t, root)
			if err := s2.Flush(); err != nil {
				t.Fatal(err)
			}
			// Either all of the files are removed or none is, and what is on disk
			// is what Git has: nothing is left half way or uncommitted.
			gone := 0
			for _, p := range []string{"assets/a/one.png", "assets/a/two.png", "assets/b/three.png"} {
				if !exists(s2, p) {
					gone++
				}
			}
			if gone != 0 && gone != 3 {
				t.Fatalf("%d of 3 files removed", gone)
			}
			if st := git(t, root, "status", "--porcelain"); st != "" {
				t.Fatalf("status %q", st)
			}
			// And a cleanup works again.
			res, err := s2.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{All: true})
			if err != nil || len(res.Removed)+gone != 3 {
				t.Fatalf("%v %+v (gone %d)", err, res, gone)
			}
		})
	}
}

func TestRemovedFilesAreListedAndRestoredInOneCommit(t *testing.T) {
	t.Parallel()
	s := open(t)
	data := strings.Repeat("big", 1000)
	seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1", "assets/a/two é.png": data, "assets/b/three.png": "333"})
	ctx := context.Background()
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{Name: "Bo", Email: "bo@example.test"}, CleanupInput{All: true})
	if err != nil || len(res.Removed) != 3 {
		t.Fatalf("%v %+v", err, res)
	}
	rs, err := s.RemovedAttachments(ctx)
	if err != nil || len(rs) != 3 {
		t.Fatalf("%v %+v", err, rs)
	}
	byPath := map[string]RemovedAttachment{}
	for _, r := range rs {
		byPath[r.Path] = r
		if r.Commit != res.Commit || r.RemovedBy != "Bo" || time.Since(r.RemovedAt) > time.Minute {
			t.Errorf("%+v", r)
		}
	}
	if byPath["assets/a/two é.png"].Bytes != int64(len(data)) || byPath["assets/a/one.png"].Bytes != 1 {
		t.Fatalf("sizes: %+v", byPath)
	}

	before := git(t, s.Root(), "rev-parse", "HEAD")
	got, err := s.RestoreAttachments(ctx, Author{Name: "Cy", Email: "cy@example.test"}, []string{"assets/a/two é.png", "assets/b/three.png"})
	if err != nil || len(got) != 2 {
		t.Fatalf("%v %+v", err, got)
	}
	if string(mustRead(t, s, "assets/a/two é.png")) != data || string(mustRead(t, s, "assets/b/three.png")) != "333" || exists(s, "assets/a/one.png") {
		t.Fatal("restored wrongly")
	}
	if git(t, s.Root(), "rev-list", "--count", before+"..HEAD") != "1" {
		t.Fatalf("not one commit")
	}
	if m := git(t, s.Root(), "log", "-1", "--format=%an|%B"); !strings.HasPrefix(m, "Cy|Restore 2 attachments") {
		t.Fatalf("message %q", m)
	}
	if st := git(t, s.Root(), "status", "--porcelain"); st != "" {
		t.Fatalf("status %q", st)
	}
	// What is back is no longer offered; what is not is.
	rs, _ = s.RemovedAttachments(ctx)
	if len(rs) != 1 || rs[0].Path != "assets/a/one.png" {
		t.Fatalf("%+v", rs)
	}
	// 409 for a path that has a file again, and nothing is changed.
	os.WriteFile(filepath.Join(s.Root(), "assets/a/one.png"), []byte("again"), 0o644)
	head := git(t, s.Root(), "rev-parse", "HEAD")
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/a/one.png"}); !errors.Is(err, ErrExists) {
		t.Fatalf("over a file: %v", err)
	}
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/b/three.png", "assets/a/two é.png"}); !errors.Is(err, ErrExists) {
		t.Fatalf("over files: %v", err)
	}
	if string(mustRead(t, s, "assets/a/one.png")) != "again" || git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Fatal("a refused restore changed something")
	}
	// A file that was not removed by a cleanup is not restorable.
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/never/there.png"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("never removed: %v", err)
	}
	var inv *InvalidError
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"page.md"}); !errors.As(err, &inv) {
		t.Fatalf("not under assets: %v", err)
	}
}

func TestRestoringOverALinkIsRefused(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1"})
	ctx := context.Background()
	if _, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{All: true}); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(t.TempDir(), "target.txt")
	os.WriteFile(outside, []byte("keep"), 0o644)
	if err := os.Symlink(outside, filepath.Join(s.Root(), "assets/a/one.png")); err != nil {
		os.MkdirAll(filepath.Join(s.Root(), "assets/a"), 0o755)
		if err := os.Symlink(outside, filepath.Join(s.Root(), "assets/a/one.png")); err != nil {
			t.Skip("no symbolic links here")
		}
	}
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/a/one.png"}); !errors.Is(err, ErrExists) {
		t.Fatalf("%v", err)
	}
	if b, _ := os.ReadFile(outside); string(b) != "keep" {
		t.Fatal("written through a link")
	}
}

func TestRemovalsOlderThanThirtyDaysAreNotOffered(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 90*day, map[string]string{"assets/a/old.png": "1", "assets/a/newer.png": "22"})
	git(t, s.Root(), "rm", "-q", "assets/a/old.png")
	gitAt(t, s.Root(), 40*day, "commit", "-qm", "Remove 1 attachment\n\nPetalBook-Removed-Attachments: 1")
	git(t, s.Root(), "rm", "-q", "assets/a/newer.png")
	gitAt(t, s.Root(), 10*day, "commit", "-qm", "Remove 1 attachment\n\nPetalBook-Removed-Attachments: 1")
	// A deletion by hand, with no marker, is not one of ours.
	seed(t, s, 9*day, map[string]string{"assets/a/hand.png": "h"})
	git(t, s.Root(), "rm", "-q", "assets/a/hand.png")
	gitAt(t, s.Root(), 8*day, "commit", "-qm", "Remove it by hand")
	rs, err := s.RemovedAttachments(context.Background())
	if err != nil || len(rs) != 1 || rs[0].Path != "assets/a/newer.png" {
		t.Fatalf("%v %+v", err, rs)
	}
	if _, err := s.RestoreAttachments(context.Background(), Author{}, []string{"assets/a/old.png"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("restore past the window: %v", err)
	}
	if _, err := s.RestoreAttachments(context.Background(), Author{}, []string{"assets/a/hand.png"}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("restore of a hand deletion: %v", err)
	}
}

func TestTheChecksListAndCountTheFilesNoPageRefersTo(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/p/used.png": "u", "assets/p/old.png": "old"})
	mustCreate(t, s, "", meta("title", "Doc"), "![a](assets/p/used.png)\n")
	counts, items, next, err := s.Checks("", "")
	if err != nil || next != "" {
		t.Fatalf("%v %q", err, next)
	}
	if counts[UnreferencedKind] != 1 || counts["missing_asset"] != 0 {
		t.Fatalf("counts %v", counts)
	}
	if len(items) != 1 || items[0].Kind != UnreferencedKind || items[0].Path != "assets/p/old.png" || items[0].Fix != "" {
		t.Fatalf("items %+v", items)
	}
	if got := string(items[0].Detail); !strings.Contains(got, `"path":"assets/p/old.png"`) || !strings.Contains(got, `"bytes":3`) || !strings.Contains(got, `"since":"`) {
		t.Fatalf("detail %s", got)
	}
	_, only, _, err := s.Checks(UnreferencedKind, "")
	if err != nil || len(only) != 1 {
		t.Fatalf("%v %+v", err, only)
	}
	if _, other, _, _ := s.Checks("broken_link", ""); len(other) != 0 {
		t.Fatalf("%+v", other)
	}
	// After a cleanup the list is empty at once (not kept from before).
	if _, err := s.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{All: true}); err != nil {
		t.Fatal(err)
	}
	if counts, items, _, _ := s.Checks("", ""); counts[UnreferencedKind] != 0 || len(items) != 0 {
		t.Fatalf("%v %+v", counts, items)
	}
}

func TestTheChecksPageThroughManyFiles(t *testing.T) {
	t.Parallel()
	s := open(t)
	files := map[string]string{}
	for i := 0; i < index.CheckPage+20; i++ {
		files["assets/p/f"+string(rune('a'+i/26))+string(rune('a'+i%26))+".png"] = "x"
	}
	seed(t, s, 30*day, files)
	var seen int
	cursor := ""
	for range 5 {
		_, items, next, err := s.Checks("", cursor)
		if err != nil {
			t.Fatal(err)
		}
		seen += len(items)
		if next == "" {
			break
		}
		cursor = next
	}
	if seen != len(files) {
		t.Fatalf("saw %d of %d", seen, len(files))
	}
}

// pushAt pushes what someone else wrote in o as a commit dated age ago.
func (o *theirs) pushDated(age time.Duration, msg string) {
	o.t.Helper()
	gitO(o.t, o.dir, "add", "-A")
	d := time.Now().Add(-age).UTC().Format(time.RFC3339)
	cmd := exec.Command("git", "-C", o.dir, "-c", "user.name=Other", "-c", "user.email=other@example.test", "-c", "commit.gpgsign=false", "commit", "-qm", msg)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_AUTHOR_DATE="+d, "GIT_COMMITTER_DATE="+d)
	if out, err := cmd.CombinedOutput(); err != nil {
		o.t.Fatalf("commit: %v\n%s", err, out)
	}
	gitO(o.t, o.dir, "push", "-q", "origin", "main")
}

func TestACleanupInASpaceThatFollowsARemoteIsOneCommitPushedBeforeTheAnswer(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	ctx := context.Background()
	o := f.theirs()
	o.write("assets/p/old1.png", "one")
	o.write("assets/p/old2.png", "two!")
	o.write("assets/p/young.png", "young")
	o.pushDated(30*day, "old files")
	// young.png is committed as old too, then replaced by a new add.
	gitO(t, o.dir, "rm", "-q", "assets/p/young.png")
	o.pushDated(20*day, "drop")
	o.write("assets/p/young.png", "young")
	o.pushDated(1*day, "again")
	if err := f.s.Pull(ctx, true); err != nil {
		t.Fatal(err)
	}
	before := len(f.remoteLog())
	res, err := f.s.RemoveUnreferencedAttachments(ctx, Author{Name: "Bo", Email: "bo@example.test"}, CleanupInput{All: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/p/old1.png", "assets/p/old2.png"}) || res.Commit == "" {
		t.Fatalf("%+v", res)
	}
	if log := f.remoteLog(); len(log) != before+1 || !strings.HasPrefix(log[0], "Remove 2 attachments") {
		t.Fatalf("remote log %v", log)
	}
	if res.Commit != f.tip() {
		t.Fatalf("commit %s, tip %s", res.Commit, f.tip())
	}
	if m := git(t, f.remote, "log", "-1", "--format=%an|%B", "main"); !strings.HasPrefix(m, "Bo|") || !strings.Contains(m, "PetalBook-Removed-Attachments: 2") {
		t.Fatalf("message %q", m)
	}
	if files := git(t, f.remote, "ls-tree", "-r", "--name-only", "main", "assets"); files != "assets/p/young.png" {
		t.Fatalf("the remote has %q", files)
	}
	rs, err := f.s.RemovedAttachments(ctx)
	if err != nil || len(rs) != 2 {
		t.Fatalf("%v %+v", err, rs)
	}
	got, err := f.s.RestoreAttachments(ctx, Author{Name: "Cy", Email: "cy@example.test"}, []string{"assets/p/old2.png"})
	if err != nil || len(got) != 1 {
		t.Fatalf("%v %+v", err, got)
	}
	if log := f.remoteLog(); len(log) != before+2 || !strings.HasPrefix(log[0], "Restore 1 attachment") {
		t.Fatalf("remote log %v", log)
	}
	if b, _ := os.ReadFile(filepath.Join(f.root, "assets/p/old2.png")); string(b) != "two!" {
		t.Fatalf("restored %q", b)
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Fatalf("status %q", st)
	}
	consistent(t, f.s)
}

// fakeCleaner is an attachment repository that can also remove files.
type fakeCleaner struct {
	files    map[string]int64
	added    map[string]time.Time
	removals []AssetRemoval
	msgs     []string
	restored []AssetRestore
}

func (f *fakeCleaner) Lookup(rel string) (AssetInfo, bool) {
	n, ok := f.files[rel]
	return AssetInfo{ID: "id-" + rel, Size: n}, ok
}
func (f *fakeCleaner) Open(context.Context, string) (*os.File, AssetInfo, error) {
	return nil, AssetInfo{}, ErrNotFound
}
func (f *fakeCleaner) Direct() bool { return true }
func (f *fakeCleaner) Put(context.Context, []AssetFile, gitstore.Identity, gitstore.Identity) error {
	return nil
}
func (f *fakeCleaner) Files() []AssetListing {
	var out []AssetListing
	for r, n := range f.files {
		out = append(out, AssetListing{r, n})
	}
	return out
}
func (f *fakeCleaner) Added(context.Context) (map[string]time.Time, error) { return f.added, nil }
func (f *fakeCleaner) Remove(_ context.Context, rels []string, message string, author, _ gitstore.Identity) (string, error) {
	f.msgs = append(f.msgs, message)
	for _, r := range rels {
		f.removals = append([]AssetRemoval{{Rel: r, Bytes: f.files[r], Commit: "c1", Time: time.Now(), By: author.Name}}, f.removals...)
		delete(f.files, r)
	}
	return "c1", nil
}
func (f *fakeCleaner) Removals(context.Context) ([]AssetRemoval, error) { return f.removals, nil }
func (f *fakeCleaner) Restore(_ context.Context, files []AssetRestore, message string, _, _ gitstore.Identity) (string, error) {
	f.msgs = append(f.msgs, message)
	for _, r := range files {
		if _, ok := f.files[r.Rel]; ok {
			return "", ErrExists
		}
		f.files[r.Rel] = 5
		f.restored = append(f.restored, r)
	}
	return "c2", nil
}

func TestACleanupInASpaceWithAnAttachmentRepositoryGoesThroughIt(t *testing.T) {
	t.Parallel()
	s := open(t)
	b := &fakeCleaner{
		files: map[string]int64{"p/used.png": 1, "p/old.png": 5, "p/new.png": 7, "p/nodate.png": 3},
		added: map[string]time.Time{"p/used.png": time.Now().Add(-30 * day), "p/old.png": time.Now().Add(-30 * day), "p/new.png": time.Now().Add(-day)},
	}
	s.SetAssets(b)
	mustCreate(t, s, "", meta("title", "Doc"), "![a](assets/p/used.png)\n")
	s.Flush()
	head := git(t, s.Root(), "rev-parse", "HEAD")
	ctx := context.Background()
	items, _, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil || len(items) != 1 || items[0].Path != "assets/p/old.png" || items[0].Bytes != 5 {
		t.Fatalf("%v %+v", err, items)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{Name: "Bo", Email: "bo@example.test"}, CleanupInput{Paths: []string{"assets/p/old.png", "assets/p/used.png", "assets/p/new.png", "assets/p/nodate.png", "assets/p/none.png"}})
	if err != nil {
		t.Fatal(err)
	}
	k := keptMap(res.Kept)
	if !reflect.DeepEqual(paths(res.Removed), []string{"assets/p/old.png"}) || res.Commit != "c1" ||
		k["assets/p/used.png"] != KeptReferenced || k["assets/p/new.png"] != KeptRecent || k["assets/p/nodate.png"] != KeptRecent || k["assets/p/none.png"] != KeptMissing {
		t.Fatalf("%+v", res)
	}
	if len(b.msgs) != 1 || !strings.Contains(b.msgs[0], "PetalBook-Removed-Attachments: 1") || !strings.Contains(b.msgs[0], "assets/p/old.png") {
		t.Fatalf("messages %q", b.msgs)
	}
	if _, ok := b.files["p/old.png"]; ok || len(b.files) != 3 {
		t.Fatalf("files %v", b.files)
	}
	if after := git(t, s.Root(), "rev-parse", "HEAD"); after != head {
		t.Fatal("the space's own repository got a commit")
	}
	rs, err := s.RemovedAttachments(ctx)
	if err != nil || len(rs) != 1 || rs[0].Path != "assets/p/old.png" || rs[0].RemovedBy != "Bo" || rs[0].Bytes != 5 {
		t.Fatalf("%v %+v", err, rs)
	}
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/p/old.png"}); err != nil {
		t.Fatal(err)
	}
	if len(b.restored) != 1 || b.restored[0] != (AssetRestore{Rel: "p/old.png", Commit: "c1"}) || !strings.Contains(b.msgs[1], "PetalBook-Restored-Attachments: 1") {
		t.Fatalf("%+v %q", b.restored, b.msgs)
	}
	// Put back: it is there again, so a second restore is a conflict.
	if _, err := s.RestoreAttachments(ctx, Author{}, []string{"assets/p/old.png"}); !errors.Is(err, ErrExists) {
		t.Fatalf("%v", err)
	}
}

// A repository that cannot remove files takes no part: nothing is listed, and
// nothing in the space's own folder is touched.
func TestARepositoryThatCannotRemoveTakesNoPart(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/p/x.png": "x"})
	s.SetAssets(&fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}})
	ctx := context.Background()
	if items, _, err := s.UnreferencedAttachments(ctx, nil, 0); err != nil || len(items) != 0 {
		t.Fatalf("%v %+v", err, items)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/p/x.png"}})
	if err != nil || len(res.Removed) != 0 || !exists(s, "assets/p/x.png") {
		t.Fatalf("%v %+v", err, res)
	}
}

func TestAFileNamedByAFileThatIsNotAPageYetIsKept(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{
		"assets/n/a.png": "a", "assets/n/b.png": "b", "assets/n/c.png": "c", "assets/n/d.png": "d",
		"no id.md":      "---\ntitle: No id yet\n---\n![a](assets/n/a.png)\n",
		"bad header.md": "---\ntitle: [unclosed\n---\n![b](assets/n/b.png)\n",
		"no header.md":  "just text, with ![c](assets/n/c.png)\n",
	})
	ctx := context.Background()
	items, _, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil || len(items) != 1 || items[0].Path != "assets/n/d.png" {
		t.Fatalf("%v %+v", err, items)
	}
	res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{"assets/n/a.png", "assets/n/b.png", "assets/n/c.png", "assets/n/d.png"}})
	if err != nil || !reflect.DeepEqual(paths(res.Removed), []string{"assets/n/d.png"}) || len(res.Kept) != 3 {
		t.Fatalf("%v %+v", err, res)
	}
}

// A draft saved while the files were being looked at is seen: the source is
// asked once more just before the files go.
func TestADraftSavedWhileTheFilesWereBeingLookedAtKeepsItsFile(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/d/a.png": "a", "assets/d/b.png": "b"})
	calls := 0
	s.SetAssetRefSource(func(context.Context) ([]string, error) {
		calls++
		if calls == 1 {
			return nil, nil
		}
		return []string{"assets/d/a.png"}, nil
	})
	res, err := s.RemoveUnreferencedAttachments(context.Background(), Author{}, CleanupInput{Paths: []string{"assets/d/a.png", "assets/d/b.png"}})
	if err != nil || !reflect.DeepEqual(paths(res.Removed), []string{"assets/d/b.png"}) || keptMap(res.Kept)["assets/d/a.png"] != KeptReferenced || !exists(s, "assets/d/a.png") {
		t.Fatalf("%v %+v", err, res)
	}
}

// A crash after the files were removed must not lose the undo: the commit the
// next start makes has the message of the cleanup, so the files are listed as
// removed and can be restored.
func TestACommitAfterACrashInACleanupKeepsItsMessageAndTheUndo(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"attachments journaled", "attachment removed", "attachments removed"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			needGit(t)
			root := t.TempDir()
			s := openAt(t, root)
			seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1", "assets/a/two.png": "22", "assets/b/three.png": "333"})
			s.step = func(name string) error {
				if name == step {
					panic(crashed{})
				}
				return nil
			}
			func() {
				defer func() {
					if r := recover(); r == nil {
						t.Fatalf("never reached %q", step)
					} else if _, ok := r.(crashed); !ok {
						panic(r)
					}
				}()
				s.RemoveUnreferencedAttachments(context.Background(), Author{Name: "Bo", Email: "bo@example.test"}, CleanupInput{All: true})
			}()
			crash(s)
			s2 := openAt(t, root)
			if err := s2.Flush(); err != nil {
				t.Fatal(err)
			}
			if st := git(t, root, "status", "--porcelain"); st != "" {
				t.Fatalf("status %q", st)
			}
			ctx := context.Background()
			rs, err := s2.RemovedAttachments(ctx)
			if err != nil || len(rs) != 3 {
				t.Fatalf("removed after the crash: %v %+v", err, rs)
			}
			if m := git(t, root, "log", "-1", "--format=%an|%B"); !strings.HasPrefix(m, "Bo|Remove 3 attachments") || !strings.Contains(m, "PetalBook-Removed-Attachments: 3") {
				t.Fatalf("message %q", m)
			}
			got, err := s2.RestoreAttachments(ctx, Author{}, []string{"assets/a/one.png", "assets/a/two.png", "assets/b/three.png"})
			if err != nil || len(got) != 3 || string(mustRead(t, s2, "assets/b/three.png")) != "333" {
				t.Fatalf("%v %+v", err, got)
			}
		})
	}
}

// The same for a restore: the commit after the crash says it is one.
func TestACommitAfterACrashInARestoreKeepsItsMessage(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openAt(t, root)
	seed(t, s, 30*day, map[string]string{"assets/a/one.png": "1", "assets/a/two.png": "22"})
	ctx := context.Background()
	if _, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{All: true}); err != nil {
		t.Fatal(err)
	}
	s.step = func(name string) error {
		if name == "attachment restored" {
			panic(crashed{})
		}
		return nil
	}
	func() {
		defer func() {
			if r := recover(); r == nil {
				t.Fatal("never reached the step")
			} else if _, ok := r.(crashed); !ok {
				panic(r)
			}
		}()
		s.RestoreAttachments(ctx, Author{Name: "Cy", Email: "cy@example.test"}, []string{"assets/a/one.png", "assets/a/two.png"})
	}()
	crash(s)
	s2 := openAt(t, root)
	if err := s2.Flush(); err != nil {
		t.Fatal(err)
	}
	if st := git(t, root, "status", "--porcelain"); st != "" {
		t.Fatalf("status %q", st)
	}
	if m := git(t, root, "log", "-1", "--format=%an|%B"); !strings.Contains(m, "Restore ") || !strings.Contains(m, "PetalBook-Restored-Attachments:") || !strings.HasPrefix(m, "Cy|") {
		t.Fatalf("message %q", m)
	}
}

func TestAnAutomaticCleanupTakesOnlyFilesOlderThanItsDaysAndCanBeUndone(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "![a](assets/p1/used.png)\n")
	seed(t, s, 60*day, map[string]string{"assets/p1/used.png": "used", "assets/p1/ancient.png": "ancient", "assets/p2/ancient2.pdf": "ancient two"})
	seed(t, s, 20*day, map[string]string{"assets/p1/middle.png": "middle"})
	seed(t, s, 3*day, map[string]string{"assets/p1/young.png": "young"})
	ctx := context.Background()
	by := Author{Name: "Bo", Email: "bo@example.test"}

	// A dry run of the same input says what would go, and removes nothing.
	dry, err := s.RemoveUnreferencedAttachments(ctx, by, CleanupInput{All: true, DryRun: true, MinAge: 30 * day, Auto: true})
	if err != nil || dry.Commit != "" || len(dry.Removed) != 2 {
		t.Fatalf("%+v %v", dry, err)
	}
	before := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.RemoveUnreferencedAttachments(ctx, by, CleanupInput{All: true, MinAge: 30 * day, Auto: true})
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"assets/p1/ancient.png", "assets/p2/ancient2.pdf"}; !reflect.DeepEqual(paths(res.Removed), want) {
		t.Fatalf("removed %v, want %v", paths(res.Removed), want)
	}
	if git(t, s.Root(), "rev-list", "--count", before+"..HEAD") != "1" {
		t.Fatal("not one commit")
	}
	msg := git(t, s.Root(), "log", "-1", "--format=%B")
	if !strings.HasPrefix(msg, "Automatically remove 2 attachments no page refers to") || !strings.Contains(msg, "PetalBook-Removed-Attachments: 2") {
		t.Fatalf("message %q", msg)
	}
	if by := git(t, s.Root(), "log", "-1", "--format=%an"); by != "Bo" {
		t.Fatalf("author %q", by)
	}
	for _, p := range []string{"assets/p1/used.png", "assets/p1/middle.png", "assets/p1/young.png"} {
		if !exists(s, p) {
			t.Errorf("%s was removed", p)
		}
	}

	// The 30-day undo lists them and puts them back like a removal by hand.
	rem, err := s.RemovedAttachments(ctx)
	if err != nil || len(rem) != 2 {
		t.Fatalf("%v %v", rem, err)
	}
	back, err := s.RestoreAttachments(ctx, by, []string{"assets/p1/ancient.png"})
	if err != nil || len(back) != 1 || !exists(s, "assets/p1/ancient.png") {
		t.Fatalf("%v %v", back, err)
	}

	// A minimum shorter than the seven days is the seven days, never less.
	res, err = s.RemoveUnreferencedAttachments(ctx, by, CleanupInput{All: true, MinAge: day, Auto: true})
	if err != nil {
		t.Fatal(err)
	}
	// (the restored file came back just now, so it is young again.)
	if want := []string{"assets/p1/middle.png"}; !reflect.DeepEqual(paths(res.Removed), want) || !exists(s, "assets/p1/young.png") || !exists(s, "assets/p1/ancient.png") {
		t.Fatalf("removed %v", paths(res.Removed))
	}
}

func TestACleanupThatCannotBringTheIndexUpToDateRemovesNothingAndSaysWhy(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	seed(t, s, 60*day, map[string]string{"assets/a/old.png": "old"})
	_ = s.idx.Close() // the re-sync that every cleanup starts with now fails
	for _, in := range []CleanupInput{{All: true}, {All: true, DryRun: true}, {All: true, Auto: true, MinAge: 30 * day}, {Paths: []string{"assets/a/old.png"}}} {
		res, err := s.RemoveUnreferencedAttachments(context.Background(), Author{}, in)
		var ue *UnavailableError
		if !errors.As(err, &ue) || len(res.Removed) != 0 || res.Commit != "" {
			t.Fatalf("%+v: %+v %v", in, res, err)
		}
	}
	if !exists(s, "assets/a/old.png") {
		t.Fatal("a file was removed")
	}
}

func TestTheListingOfFilesOldEnoughIsNotCutShortByYoungerOnesThatSortFirst(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	young := map[string]string{}
	for i := 0; i < MaxCleanupPaths+1; i++ {
		young[fmt.Sprintf("assets/a/%04d.png", i)] = "y"
	}
	seed(t, s, 10*day, young)
	seed(t, s, 60*day, map[string]string{"assets/z/old.png": "old"})
	ctx := context.Background()
	// The plain listing (seven days) is full of the younger ones and cut at 1000.
	items, more, err := s.UnreferencedAttachments(ctx, nil, 0)
	if err != nil || !more || len(items) != MaxCleanupPaths || items[len(items)-1].Path == "assets/z/old.png" {
		t.Fatalf("%d %v %v", len(items), more, err)
	}
	// Asked for files of 30 days, it is the old one alone.
	items, more, err = s.UnreferencedAttachmentsOlderThan(ctx, nil, 0, 30*day)
	if err != nil || more || len(items) != 1 || items[0].Path != "assets/z/old.png" {
		t.Fatalf("%v %v %v", items, more, err)
	}
	// Never under the seven days.
	items, _, err = s.UnreferencedAttachmentsOlderThan(ctx, nil, 0, day)
	if err != nil || len(items) != MaxCleanupPaths {
		t.Fatalf("%d %v", len(items), err)
	}
}
