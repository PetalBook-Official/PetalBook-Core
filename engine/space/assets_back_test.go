package space

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// srcOf is an AssetSource for data, which counts how often it is opened.
func srcOf(rel string, data []byte, opened *atomic.Int32) AssetSource {
	return AssetSource{Rel: rel, ID: gitstore.BlobID(data), Size: int64(len(data)), Open: func() (io.ReadCloser, error) {
		if opened != nil {
			opened.Add(1)
		}
		return io.NopCloser(bytes.NewReader(data)), nil
	}}
}

// movedOut is a remote space whose attachments were moved out: assets/ is out
// of its tree and /assets/ is in its .gitignore. The files are what the
// attachment repository holds.
func movedOut(t *testing.T, names ...string) (*rfx, *Page, map[string][]byte) {
	t.Helper()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Doc"), "x\n")
	files := map[string][]byte{}
	for i, n := range names {
		data := bytes.Repeat([]byte{byte('a' + i)}, 100+i)
		a, err := f.s.PutAsset(Author{}, p.ID, n, data)
		if err != nil {
			t.Fatal(err)
		}
		files[strings.TrimPrefix(a.Rel, AssetsDir+"/")] = data
	}
	err := f.s.SwitchAssets(context.Background(), func(context.Context, []SpaceAsset) error { return nil }, nil)
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := f.s.AssetsSwitched(context.Background()); err != nil || !ok {
		t.Fatalf("not switched: %v %v", ok, err)
	}
	return f, p, files
}

func backSources(files map[string][]byte, opened *atomic.Int32) []AssetSource {
	var out []AssetSource
	for rel, data := range files {
		out = append(out, srcOf(rel, data, opened))
	}
	return out
}

func gitignoreOf(t *testing.T, root string) string {
	t.Helper()
	b, _ := os.ReadFile(filepath.Join(root, ".gitignore"))
	return string(b)
}

func TestAddAssetsPutsTheFilesBackAndTakesTheIgnoreLineOut(t *testing.T) {
	f, _, files := movedOut(t, "a.bin", "b.bin", "c.bin")
	n, err := f.s.AddAssets(context.Background(), backSources(files, nil), "Move attachments back")
	if err != nil || n != 3 {
		t.Fatalf("%d %v", n, err)
	}
	for rel, data := range files {
		got, err := os.ReadFile(filepath.Join(f.root, AssetsDir, filepath.FromSlash(rel)))
		if err != nil || !bytes.Equal(got, data) {
			t.Fatalf("%s: %v", rel, err)
		}
		if id := git(t, f.remote, "rev-parse", "main:"+AssetsDir+"/"+rel); id != gitstore.BlobID(data) {
			t.Errorf("%s is not on the remote: %s", rel, id)
		}
	}
	if strings.Contains(gitignoreOf(t, f.root), "/assets/") {
		t.Error("/assets/ is still ignored")
	}
	if ok, _ := f.s.AssetsSwitched(context.Background()); ok {
		t.Error("the space still counts as switched")
	}
	if log := f.remoteLog(); log[0] != "Move attachments back" {
		t.Errorf("log %v", log)
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("not clean: %q", st)
	}
	if left := uploadsLeft(t, f.s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	f.checkPushes()
}

// A file already there with the same content is not read from its source and
// not committed again; the rest of a run that was cut short is.
func TestAddAssetsGoesOnFromWhatIsThere(t *testing.T) {
	f, _, files := movedOut(t, "a.bin", "b.bin", "c.bin")
	ctx := context.Background()
	all := backSources(files, nil)
	if _, err := f.s.AddAssets(ctx, all[:1], "first"); err != nil {
		t.Fatal(err)
	}
	tip := f.tip()
	var opened atomic.Int32
	n, err := f.s.AddAssets(ctx, backSources(files, &opened), "rest")
	if err != nil || n != 2 || opened.Load() != 2 {
		t.Fatalf("added %d, opened %d: %v", n, opened.Load(), err)
	}
	tip2 := f.tip()
	opened.Store(0)
	n, err = f.s.AddAssets(ctx, backSources(files, &opened), "again")
	if err != nil || n != 0 || opened.Load() != 0 || f.tip() != tip2 || tip2 == tip {
		t.Fatalf("added %d, opened %d, tip moved %v: %v", n, opened.Load(), f.tip() != tip2, err)
	}
}

// A crash after the commit and before the push, and one before the commit:
// the next start has every file whole or none, and a second run completes.
func TestAddAssetsCrashLosesNothing(t *testing.T) {
	for _, step := range []string{"remote committed", "link"} {
		f, _, files := movedOut(t, "a.bin", "b.bin", "c.bin")
		if step == "link" {
			real, n := f.s.ops.Link, 0
			f.s.ops.Link = func(from, to string) error {
				if n++; n == 2 {
					panic(crashed{})
				}
				return real(from, to)
			}
		} else {
			stopAt(f.s, step, 1)
		}
		survive(t, func() { f.s.AddAssets(context.Background(), backSources(files, nil), "back") })
		crash(f.s)
		f.reopen()
		// What the dead run left is whole: committed on the remote or not,
		// never a part of a file.
		for rel, data := range files {
			if got, err := os.ReadFile(filepath.Join(f.root, AssetsDir, filepath.FromSlash(rel))); err == nil && !bytes.Equal(got, data) {
				t.Fatalf("%s: %s: a part of the file", step, rel)
			}
		}
		n, err := f.s.AddAssets(context.Background(), backSources(files, nil), "back")
		if err != nil {
			t.Fatalf("%s: %v", step, err)
		}
		_ = n
		for rel, data := range files {
			got, err := os.ReadFile(filepath.Join(f.root, AssetsDir, filepath.FromSlash(rel)))
			if err != nil || !bytes.Equal(got, data) {
				t.Fatalf("%s: %s lost: %v", step, rel, err)
			}
			if id := git(t, f.remote, "rev-parse", "main:"+AssetsDir+"/"+rel); id != gitstore.BlobID(data) {
				t.Errorf("%s: %s is not on the remote", step, rel)
			}
		}
		if st := git(t, f.root, "status", "--porcelain"); st != "" {
			t.Errorf("%s: not clean: %q", step, st)
		}
	}
}

// A source that fails, or gives other bytes than its id, changes nothing.
func TestAddAssetsFailureChangesNothing(t *testing.T) {
	f, _, files := movedOut(t, "a.bin", "b.bin")
	tip, head := f.tip(), git(t, f.root, "rev-parse", "HEAD")
	ignore := gitignoreOf(t, f.root)
	srcs := backSources(files, nil)
	bad := srcs[1]
	bad.Open = func() (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(bytes.Repeat([]byte("z"), int(bad.Size)))), nil
	}
	if _, err := f.s.AddAssets(context.Background(), []AssetSource{srcs[0], bad}, "back"); err == nil {
		t.Fatal("other bytes were taken")
	}
	failing := srcs[1]
	failing.Open = func() (io.ReadCloser, error) { return nil, errors.New("fetch failed") }
	if _, err := f.s.AddAssets(context.Background(), []AssetSource{srcs[0], failing}, "back"); err == nil {
		t.Fatal("a failing source was taken")
	}
	if f.tip() != tip || git(t, f.root, "rev-parse", "HEAD") != head || gitignoreOf(t, f.root) != ignore {
		t.Error("the space changed")
	}
	if got := assetFiles(t, f.root); len(got) != 0 {
		t.Errorf("files left: %v", got)
	}
	if left := uploadsLeft(t, f.s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	if ok, _ := f.s.AssetsSwitched(context.Background()); !ok {
		t.Error("the space is not switched any more")
	}
}

func TestAddAssetsRefusesABatchOverTheLimit(t *testing.T) {
	f, _, _ := movedOut(t, "a.bin")
	mk := func(rel string) AssetSource {
		return AssetSource{Rel: rel, ID: strings.Repeat("a", 40), Size: AssetsBatchBytes/2 + 1, Open: func() (io.ReadCloser, error) { t.Fatal("opened"); return nil, nil }}
	}
	if _, err := f.s.AddAssets(context.Background(), []AssetSource{mk("p/a.bin"), mk("p/b.bin")}, "x"); err == nil {
		t.Fatal("a batch over the limit was taken")
	}
}

func TestAddAssetsHoldsABufferNotTheFile(t *testing.T) {
	const size = 48 << 20
	f, p, _ := movedOut(t, "a.bin")
	id, err := gitstore.BlobIDFrom(&streamBody{n: size}, size)
	if err != nil {
		t.Fatal(err)
	}
	src := AssetSource{Rel: p.ID + "/big.bin", ID: id, Size: size, Open: func() (io.ReadCloser, error) { return io.NopCloser(&streamBody{n: size}), nil }}
	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	n, err := f.s.AddAssets(context.Background(), []AssetSource{src}, "big")
	runtime.ReadMemStats(&after)
	if err != nil || n != 1 {
		t.Fatalf("%d %v", n, err)
	}
	if n := after.TotalAlloc - before.TotalAlloc; n > size/4 {
		t.Errorf("allocated %d MiB for %d MiB", n>>20, size>>20)
	}
	if left := uploadsLeft(t, f.s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}

func TestSwitchAssetsBack(t *testing.T) {
	f, p, files := movedOut(t, "a.bin", "b.bin")
	s := f.s
	ctx := context.Background()
	repo := &fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}}
	s.SetAssets(repo)
	if _, err := s.AddAssets(ctx, backSources(files, nil), "bulk"); err != nil {
		t.Fatal(err)
	}
	// Gained since: given on the first ask.
	gained := []byte("gained while copying")
	extra := srcOf(p.ID+"/gained-00000000.bin", gained, nil)
	asks := 0
	var upload atomic.Bool
	next := func(context.Context) ([]AssetSource, error) {
		asks++
		if asks == 1 {
			go func() {
				s.PutAsset(Author{}, p.ID, "late.bin", []byte("late"))
				upload.Store(true)
			}()
			deadline := time.Now().Add(5 * time.Second)
			for !upload.Load() && time.Now().Before(deadline) {
				time.Sleep(10 * time.Millisecond)
			}
			return []AssetSource{extra}, nil
		}
		return nil, nil
	}
	if err := s.SwitchAssetsBack(ctx, next, nil); err != nil {
		t.Fatal(err)
	}
	if s.Assets() != nil {
		t.Error("the space still uses the attachment repository")
	}
	for rel, data := range files {
		fl, _, err := s.OpenFile(AssetsDir + "/" + rel)
		if err != nil {
			t.Fatalf("%s: %v", rel, err)
		}
		got, _ := io.ReadAll(fl)
		fl.Close()
		if !bytes.Equal(got, data) {
			t.Errorf("%s: other bytes", rel)
		}
	}
	if id := git(t, f.remote, "rev-parse", "main:"+AssetsDir+"/"+extra.Rel); id != extra.ID {
		t.Errorf("the gained file is not on the remote")
	}
	// An upload made while the switch runs goes into assets/ of the space, not
	// to the repository.
	if _, err := os.Stat(filepath.Join(f.root, AssetsDir, p.ID, AssetName("late.bin", []byte("late")))); err != nil {
		t.Errorf("the late upload is not in assets/: %v", err)
	}
	if !upload.Load() || len(repo.got) != 0 {
		t.Errorf("the late upload: done %v, repository got %d", upload.Load(), len(repo.got))
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("not clean: %q", st)
	}
}

// A switch that fails before it is pushed leaves the space reading from the
// attachment repository, and nothing it committed behind.
func TestSwitchAssetsBackFailureKeepsTheRepository(t *testing.T) {
	for _, how := range []string{"next", "hook", "push"} {
		f, p, files := movedOut(t, "a.bin")
		s := f.s
		repo := &fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}}
		s.SetAssets(repo)
		tip, head := f.tip(), git(t, f.root, "rev-parse", "HEAD")
		extra := srcOf(p.ID+"/gained-00000000.bin", []byte("gained"), nil)
		asks := 0
		next := func(context.Context) ([]AssetSource, error) {
			asks++
			switch {
			case how == "next":
				return nil, errors.New("the repository cannot be read")
			case asks == 1:
				return append(backSources(files, nil), extra), nil
			}
			return nil, nil
		}
		var hook func(string) error
		switch how {
		case "hook":
			hook = func(step string) error {
				if step == "committed" {
					return errors.New("stop")
				}
				return nil
			}
		case "push":
			f.net.setDown(true)
		}
		if err := s.SwitchAssetsBack(context.Background(), next, hook); err == nil {
			t.Fatalf("%s: no error", how)
		}
		f.net.setDown(false)
		if s.Assets() == nil {
			t.Errorf("%s: the space does not use the attachment repository any more", how)
		}
		if how != "hook" && f.tip() != tip {
			t.Errorf("%s: the remote moved", how)
		}
		if how != "hook" && git(t, f.root, "rev-parse", "HEAD") != head {
			t.Errorf("%s: HEAD moved", how)
		}
		// Tried again, it goes through.
		asks = 1
		next2 := func(context.Context) ([]AssetSource, error) {
			asks++
			if asks == 2 {
				return append(backSources(files, nil), extra), nil
			}
			return nil, nil
		}
		if err := s.SwitchAssetsBack(context.Background(), next2, nil); err != nil {
			t.Fatalf("%s: again: %v", how, err)
		}
		if s.Assets() != nil {
			t.Errorf("%s: still on the repository", how)
		}
	}
}

// With nothing to copy the switch still takes /assets/ out of .gitignore, so
// that what is uploaded afterwards is committed.
func TestSwitchAssetsBackWithNothingToCopyUnignores(t *testing.T) {
	f, p, _ := movedOut(t)
	f.s.SetAssets(&fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}})
	err := f.s.SwitchAssetsBack(context.Background(), func(context.Context) ([]AssetSource, error) { return nil, nil }, nil)
	if err != nil || f.s.Assets() != nil {
		t.Fatalf("%v", err)
	}
	if strings.Contains(gitignoreOf(t, f.root), "/assets/") {
		t.Fatal("still ignored")
	}
	a, err := f.s.PutAsset(Author{}, p.ID, "new.bin", []byte("new"))
	if err != nil {
		t.Fatal(err)
	}
	if id := git(t, f.remote, "rev-parse", "main:"+a.Rel); id != gitstore.BlobID([]byte("new")) {
		t.Errorf("the upload was not committed: %s", id)
	}
}
