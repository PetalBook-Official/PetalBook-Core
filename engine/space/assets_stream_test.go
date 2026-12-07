package space

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"petalbook.app/core/engine/gitstore"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"
)

// streamBody is n bytes of a repeating pattern, made as they are read, which
// counts what was read.
type streamBody struct {
	n, read int64
	failAt  int64 // when > 0, the read fails with failWith after that many bytes
	failErr error
}

func (b *streamBody) Read(p []byte) (int, error) {
	if b.failAt > 0 && b.read >= b.failAt {
		return 0, b.failErr
	}
	left := b.n - b.read
	if left <= 0 {
		return 0, io.EOF
	}
	if int64(len(p)) > left {
		p = p[:left]
	}
	if b.failAt > 0 && b.read+int64(len(p)) > b.failAt {
		p = p[:b.failAt-b.read]
	}
	for i := range p {
		p[i] = byte((b.read + int64(i)) * 7)
	}
	b.read += int64(len(p))
	return len(p), nil
}

func (b *streamBody) bytes() []byte {
	c := &streamBody{n: b.n}
	out, _ := io.ReadAll(c)
	return out
}

func uploadsLeft(t *testing.T, s *Space) []string {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(s.StateDir(), uploadsDir))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return out
}

func assetFiles(t *testing.T, root string) []string {
	t.Helper()
	var out []string
	filepath.WalkDir(filepath.Join(root, AssetsDir), func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			out = append(out, p)
		}
		return nil
	})
	return out
}

// A stream goes in without being held: 48 MiB allocate a fraction of that.
func TestPutAssetFromHoldsABufferNotTheFile(t *testing.T) {
	const size = 48 << 20
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	a, err := s.PutAssetFrom(Author{}, p.ID, "big.bin", &streamBody{n: size}, 0, nil)
	runtime.ReadMemStats(&after)
	if err != nil || !a.Created || a.Size != size {
		t.Fatalf("%v %+v", err, a)
	}
	if n := after.TotalAlloc - before.TotalAlloc; n > size/4 {
		t.Errorf("allocated %d MiB for %d MiB", n>>20, size>>20)
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}

// The name and the contents are what PutAsset gives, for a file that is small
// and for one that is not; the same bytes again change nothing.
func TestPutAssetFromGivesTheNameOfPutAsset(t *testing.T) {
	for _, size := range []int{1, txInline, txInline + 1, 3<<20 + 17} {
		root := t.TempDir()
		s := openAt(t, root)
		p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
		body := &streamBody{n: int64(size)}
		data := body.bytes()
		a, err := s.PutAssetFrom(Author{}, p.ID, "dir/Some File.PNG", body, 0, nil)
		if err != nil || !a.Created || a.Name != AssetName("dir/Some File.PNG", data) || a.Size != int64(size) {
			t.Fatalf("%d: %v %+v", size, err, a)
		}
		got, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(a.Rel)))
		if err != nil || !bytes.Equal(got, data) {
			t.Fatalf("%d: the file differs: %v", size, err)
		}
		b, err := s.PutAssetFrom(Author{}, p.ID, "dir/Some File.PNG", &streamBody{n: int64(size)}, 0, nil)
		if err != nil || b.Created || b.Rel != a.Rel {
			t.Fatalf("%d again: %v %+v", size, err, b)
		}
		c, err := s.PutAsset(Author{}, p.ID, "dir/Some File.PNG", data)
		if err != nil || c.Created || c.Rel != a.Rel {
			t.Fatalf("%d by bytes: %v %+v", size, err, c)
		}
		if left := uploadsLeft(t, s); len(left) != 0 {
			t.Errorf("%d: left behind: %v", size, left)
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		if got, _ := gitTry(root, "ls-files"); !strings.Contains(got, a.Rel) {
			t.Fatalf("%d: not committed:\n%s", size, got)
		}
	}
}

// A body over the limit is refused after limit+1 bytes, whichever limit it is
// (the caller's or the author's), and nothing is left.
func TestPutAssetFromStopsAtTheLimit(t *testing.T) {
	const limit = 1 << 20
	for _, c := range []struct {
		name  string
		by    Author
		limit int64
	}{{"the caller's", Author{}, limit}, {"the author's", Author{MaxFile: limit}, 0}, {"the smaller", Author{MaxFile: 4 * limit}, limit}} {
		root := t.TempDir()
		s := openAt(t, root)
		p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
		body := &streamBody{n: 100 * limit}
		_, err := s.PutAssetFrom(c.by, p.ID, "big.bin", body, c.limit, nil)
		var tl *FileTooLargeError
		if !errors.As(err, &tl) || tl.Limit != limit || tl.Name != "big.bin" {
			t.Fatalf("%s: %v", c.name, err)
		}
		if body.read > limit+64<<10 {
			t.Errorf("%s: read %d bytes of a body past a limit of %d", c.name, body.read, limit)
		}
		if left := uploadsLeft(t, s); len(left) != 0 {
			t.Errorf("%s: left behind: %v", c.name, left)
		}
		if f := assetFiles(t, root); len(f) != 0 {
			t.Errorf("%s: files: %v", c.name, f)
		}
		// Exactly the limit is fine.
		if _, err := s.PutAssetFrom(c.by, p.ID, "ok.bin", &streamBody{n: limit}, c.limit, nil); err != nil {
			t.Errorf("%s: a file of exactly the limit: %v", c.name, err)
		}
		s.Close()
	}
}

func TestPutAssetFromRefusals(t *testing.T) {
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	var inv *InvalidError
	if _, err := s.PutAssetFrom(Author{}, p.ID, "a.bin", &streamBody{}, 0, nil); !errors.As(err, &inv) {
		t.Errorf("empty: %v", err)
	}
	if _, err := s.PutAssetFrom(Author{}, p.ID, " ", &streamBody{n: 5}, 0, nil); !errors.As(err, &inv) {
		t.Errorf("no name: %v", err)
	}
	if _, err := s.PutAssetFrom(Author{}, "0000000000", "a.bin", &streamBody{n: 1 << 20}, 0, nil); !errors.Is(err, ErrNotFound) {
		t.Errorf("no page: %v", err)
	}
	// The quota says no once the size is known, for a small file and a large.
	no := errors.New("no room")
	for _, n := range []int64{10, 1 << 20} {
		var asked int64
		if _, err := s.PutAssetFrom(Author{}, p.ID, "q.bin", &streamBody{n: n}, 0, func(size int64) error { asked = size; return no }); !errors.Is(err, no) || asked != n {
			t.Errorf("%d: %v, asked about %d", n, err, asked)
		}
	}
	if f := assetFiles(t, root); len(f) != 0 {
		t.Errorf("files: %v", f)
	}
	// Another file has the name: refused, not replaced.
	data := (&streamBody{n: 1 << 20}).bytes()
	name := AssetName("x.bin", data)
	dir := filepath.Join(root, AssetsDir, p.ID)
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, name), []byte("other"), 0o644)
	if _, err := s.PutAssetFrom(Author{}, p.ID, "x.bin", &streamBody{n: 1 << 20}, 0, nil); !errors.Is(err, ErrExists) {
		t.Errorf("taken name: %v", err)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, name)); string(b) != "other" {
		t.Errorf("the other file was replaced")
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}

// A body that breaks half way leaves nothing, and the caller can tell its own
// limit from the rest.
func TestPutAssetFromABodyThatBreaks(t *testing.T) {
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	big := &http.MaxBytesError{Limit: 5 << 20}
	for _, e := range []error{io.ErrClosedPipe, big} {
		for _, at := range []int64{100, 3 << 20} {
			_, err := s.PutAssetFrom(Author{}, p.ID, "b.bin", &streamBody{n: 10 << 20, failAt: at, failErr: e}, 0, nil)
			var re *UploadReadError
			if !errors.As(err, &re) || !errors.Is(err, e) {
				t.Fatalf("%v at %d: %v", e, at, err)
			}
		}
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	if f := assetFiles(t, root); len(f) != 0 {
		t.Errorf("files: %v", f)
	}
}

// A write that fails after the stream was taken (the name cannot be given)
// leaves no file and no temporary file, and the journal does not make it later.
func TestPutAssetFromAFailureWhileWritingLeavesNothing(t *testing.T) {
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	boom := errors.New("disk on fire")
	s.ops.Link = func(string, string) error { return boom }
	if _, err := s.PutAssetFrom(Author{}, p.ID, "b.bin", &streamBody{n: 2 << 20}, 0, nil); !errors.Is(err, boom) {
		t.Fatalf("%v", err)
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	if f := assetFiles(t, root); len(f) != 0 {
		t.Errorf("files: %v", f)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s2 := openAt(t, root)
	if f := assetFiles(t, root); len(f) != 0 {
		t.Errorf("files after the next start: %v", f)
	}
	if got, _ := gitTry(root, "ls-files"); strings.Contains(got, AssetsDir) {
		t.Errorf("committed:\n%s", got)
	}
	s2.Close()
}

// A crash before the name is taken leaves no file; one after it leaves the
// whole file, which the next start commits. The temporary file a dead process
// leaves is removed at the start.
func TestPutAssetFromCrashes(t *testing.T) {
	for _, after := range []bool{false, true} {
		root := t.TempDir()
		s := openAt(t, root)
		p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
		real := s.ops.Link
		s.ops.Link = func(from, to string) error {
			if after {
				if err := real(from, to); err != nil {
					return err
				}
			}
			panic(crashed{})
		}
		data := (&streamBody{n: 2 << 20}).bytes()
		func() {
			defer func() {
				if r := recover(); r == nil {
					t.Fatal("no crash")
				}
			}()
			s.PutAssetFrom(Author{}, p.ID, "c.bin", &streamBody{n: 2 << 20}, 0, nil)
		}()
		// What the dead process would have left.
		os.MkdirAll(filepath.Join(s.StateDir(), uploadsDir), 0o700)
		os.WriteFile(filepath.Join(s.StateDir(), uploadsDir, ".stray"+tempMark+"00"), data[:1000], 0o600)
		crash(s)
		s2, err := Open(Options{Root: root, CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
		if err != nil {
			t.Fatal(err)
		}
		if left := uploadsLeft(t, s2); len(left) != 0 {
			t.Errorf("after=%v: left behind: %v", after, left)
		}
		files := assetFiles(t, root)
		if !after {
			if len(files) != 0 {
				t.Errorf("before the name: files %v", files)
			}
			s2.Close()
			continue
		}
		if len(files) != 1 {
			t.Fatalf("after the name: files %v", files)
		}
		if got, err := os.ReadFile(files[0]); err != nil || !bytes.Equal(got, data) {
			t.Fatalf("the file is not whole: %v", err)
		}
		if err := s2.Close(); err != nil {
			t.Fatal(err)
		}
		if got, _ := gitTry(root, "ls-files"); !strings.Contains(got, AssetsDir+"/"+p.ID+"/") {
			t.Fatalf("the file was never committed:\n%s", got)
		}
		if got, _ := gitTry(root, "status", "--porcelain"); got != "" {
			t.Fatalf("%q", got)
		}
	}
}

// Where the state directory is on another file system the file cannot be
// linked from it: it is copied beside its name first.
func TestPutAssetFromAcrossFileSystems(t *testing.T) {
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	s.ops.Link = linkNoClobberWith(func(from, to string) error {
		if strings.Contains(from, uploadsDir) {
			return &os.LinkError{Op: "link", Old: from, New: to, Err: syscall.EXDEV}
		}
		return os.Link(from, to)
	}, nil)
	data := (&streamBody{n: 2 << 20}).bytes()
	a, err := s.PutAssetFrom(Author{}, p.ID, "x.bin", &streamBody{n: 2 << 20}, 0, nil)
	if err != nil || !a.Created {
		t.Fatalf("%v %+v", err, a)
	}
	if got, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(a.Rel))); err != nil || !bytes.Equal(got, data) {
		t.Fatalf("the file: %v", err)
	}
	entries, _ := os.ReadDir(filepath.Dir(filepath.Join(root, filepath.FromSlash(a.Rel))))
	if len(entries) != 1 {
		t.Errorf("the folder has %d entries", len(entries))
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}

// fakeRepo is an attachment repository that keeps what it is given, and reads
// a file it is handed by path while Put runs, as a real one does.
type fakeRepo struct {
	got map[string][]byte
	via map[string]AssetFile
}

func (f *fakeRepo) Lookup(rel string) (AssetInfo, bool) { return AssetInfo{}, false }
func (f *fakeRepo) Open(context.Context, string) (*os.File, AssetInfo, error) {
	return nil, AssetInfo{}, ErrNotFound
}
func (f *fakeRepo) Direct() bool { return true }
func (f *fakeRepo) Put(_ context.Context, files []AssetFile, _, _ gitstore.Identity) error {
	for _, a := range files {
		data := a.Data
		if a.Path != "" {
			var err error
			if data, err = os.ReadFile(a.Path); err != nil {
				return err
			}
		}
		f.got[a.Rel] = data
		f.via[a.Rel] = a
	}
	return nil
}

// An upload to the attachment repository is handed over as a file when it is
// large, with its id and size, and the temporary file is gone afterwards.
func TestPutAssetFromToTheAttachmentRepository(t *testing.T) {
	f := newRemoteSpace(t)
	s := f.s
	repo := &fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}}
	s.SetAssets(repo)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	for _, size := range []int{100, 3 << 20} {
		body := &streamBody{n: int64(size)}
		data := body.bytes()
		a, err := s.PutAssetFrom(Author{}, p.ID, "r.bin", body, 0, nil)
		if err != nil || !a.Created {
			t.Fatalf("%d: %v %+v", size, err, a)
		}
		rel := strings.TrimPrefix(a.Rel, AssetsDir+"/")
		if !bytes.Equal(repo.got[rel], data) {
			t.Fatalf("%d: the repository got other bytes", size)
		}
		via := repo.via[rel]
		if (size > txInline) != (via.Path != "" && via.Data == nil) {
			t.Errorf("%d: handed over as %+v", size, via)
		}
		if via.Path != "" && (via.ID != gitstore.BlobID(data) || via.Size != int64(size)) {
			t.Errorf("%d: id %s size %d", size, via.ID, via.Size)
		}
		if _, err := os.Stat(filepath.Join(f.root, filepath.FromSlash(a.Rel))); err == nil {
			t.Errorf("%d: the file is in the work tree too", size)
		}
	}
	if left := uploadsLeft(t, s); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}
