package space

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// apart keeps the attachments of a space outside it, as the server's store on
// the disk does: a file is linked or written first and is an attachment only
// once all of its call are. It outlives the space, like a store does a stop of
// the process. Each call goes through steps (at), where a test makes it fail or
// stops the process.
type apart struct {
	dir string
	// on, when set, is told each step: an error fails the call there, and a panic
	// with crashed{} is the end of the process.
	on func(step string) error

	mu      sync.Mutex
	steps   []string
	puts    [][]AssetFile
	live    map[string]apartFile
	removed []apartFile
	lost    map[string]bool
	made    int
}

type apartFile struct {
	rel, object, id, sha string
	size                 int64
	added                time.Time
	removal, by          string
	at                   time.Time
}

var (
	_ AssetCleaner = (*apart)(nil)
	_ AssetLoser   = (*apart)(nil)
)

func newApart(t *testing.T) *apart {
	return &apart{dir: t.TempDir(), live: map[string]apartFile{}, lost: map[string]bool{}}
}

func (a *apart) at(step string) error {
	a.mu.Lock()
	a.steps = append(a.steps, step)
	on := a.on
	a.mu.Unlock()
	if on == nil {
		return nil
	}
	return on(step)
}

// stopAt ends the process the n-th time (from 1) the store is at step.
func (a *apart) stopAt(step string, n int) {
	a.on = func(s string) error {
		if s == step {
			if n--; n == 0 {
				panic(crashed{})
			}
		}
		return nil
	}
}

func (a *apart) failAt(step string, err error) {
	a.on = func(s string) error {
		if s == step {
			return err
		}
		return nil
	}
}

func (a *apart) Direct() bool { return true }

func (a *apart) Lookup(rel string) (AssetInfo, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	f, ok := a.live[rel]
	return AssetInfo{ID: f.id, Size: f.size}, ok
}

func (a *apart) Lost(rel string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.lost[rel]
}

func (a *apart) Open(_ context.Context, rel string) (*os.File, AssetInfo, error) {
	if err := a.at("open"); err != nil {
		return nil, AssetInfo{}, err
	}
	i, ok := a.Lookup(rel)
	if !ok {
		return nil, i, ErrNotFound
	}
	if a.Lost(rel) {
		return nil, i, &UnavailableError{Msg: "The file is missing."}
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	f, err := os.Open(filepath.Join(a.dir, a.live[rel].object))
	return f, i, err
}

func (a *apart) Put(_ context.Context, files []AssetFile, _, _ gitstore.Identity) error {
	a.mu.Lock()
	a.puts = append(a.puts, files)
	a.mu.Unlock()
	if err := a.at("put"); err != nil {
		return err
	}
	var done []apartFile
	for _, f := range files {
		data := f.Data
		if f.Path != "" {
			var err error
			if data, err = os.ReadFile(f.Path); err != nil {
				return err
			}
		}
		a.mu.Lock()
		was, there := a.live[f.Rel]
		gone := a.lost[f.Rel]
		a.made++
		n := apartFile{rel: f.Rel, object: "o" + strings.Repeat("x", a.made), id: gitstore.BlobID(data), size: int64(len(data)), sha: f.SHA256, added: time.Now()}
		a.mu.Unlock()
		if there && was.id != n.id {
			return ErrExists
		}
		if there && !gone {
			continue
		}
		p := filepath.Join(a.dir, n.object)
		if f.Path != "" {
			if err := os.Link(f.Path, p); err != nil {
				return err
			}
		} else if err := os.WriteFile(p, data, 0o600); err != nil {
			return err
		}
		done = append(done, n)
		if err := a.at("put file"); err != nil {
			return err
		}
	}
	a.mu.Lock()
	for _, n := range done {
		a.live[n.rel] = n
		delete(a.lost, n.rel)
	}
	a.mu.Unlock()
	return a.at("put done")
}

func (a *apart) Files() []AssetListing {
	a.mu.Lock()
	defer a.mu.Unlock()
	var out []AssetListing
	for rel, f := range a.live {
		out = append(out, AssetListing{rel, f.size})
	}
	return out
}

func (a *apart) Added(context.Context) (map[string]time.Time, error) {
	if err := a.at("added"); err != nil {
		return nil, err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	out := map[string]time.Time{}
	for rel, f := range a.live {
		out[rel] = f.added
	}
	return out, nil
}

func (a *apart) Remove(_ context.Context, rels []string, _ string, by, _ gitstore.Identity) (string, error) {
	if err := a.at("remove"); err != nil {
		return "", err
	}
	a.mu.Lock()
	a.made++
	for _, rel := range rels {
		f := a.live[rel]
		f.removal, f.by, f.at = "r"+strings.Repeat("x", a.made), by.Name, time.Now()
		a.removed = append([]apartFile{f}, a.removed...)
		delete(a.live, rel)
	}
	a.mu.Unlock()
	return "", a.at("remove done")
}

func (a *apart) Removals(context.Context) ([]AssetRemoval, error) {
	if err := a.at("removals"); err != nil {
		return nil, err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	var out []AssetRemoval
	for _, f := range a.removed {
		out = append(out, AssetRemoval{Rel: f.rel, Bytes: f.size, Removal: f.removal, Time: f.at, By: f.by})
	}
	return out, nil
}

func (a *apart) Restore(_ context.Context, files []AssetRestore, _ string, _, _ gitstore.Identity) (string, error) {
	if err := a.at("restore"); err != nil {
		return "", err
	}
	a.mu.Lock()
	for _, r := range files {
		i := slices.IndexFunc(a.removed, func(f apartFile) bool { return f.rel == r.Rel && f.removal == r.Removal })
		if i < 0 || r.Removal == "" || r.Commit != "" {
			a.mu.Unlock()
			return "", ErrNotFound
		}
		a.live[r.Rel] = a.removed[i]
		a.removed = slices.Delete(a.removed, i, i+1)
	}
	a.mu.Unlock()
	return "", a.at("restore done")
}

// age makes every attachment older.
func (a *apart) age(d time.Duration) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for rel, f := range a.live {
		f.added = f.added.Add(-d)
		a.live[rel] = f
	}
}

func (a *apart) rels() []string { return slices.Sorted(maps.Keys(a.live)) }

func withApart(a *apart) func(*Options) { return func(o *Options) { o.Assets = a } }

var namedAsset = regexp.MustCompile(`assets/[^)\s"]+`)

// allNamedAreStored fails when a page on the disk, or the index, names an attachment
// that the store does not have, or the space has a file of its own under assets/.
func allNamedAreStored(t *testing.T, s *Space, a *apart) {
	t.Helper()
	err := filepath.WalkDir(s.Root(), func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || filepath.Ext(p) != ".md" {
			return err
		}
		b, err := os.ReadFile(p)
		for _, rel := range namedAsset.FindAllString(string(b), -1) {
			if _, ok := a.Lookup(strings.TrimPrefix(rel, AssetsDir+"/")); !ok {
				t.Errorf("%s names %s, which was not stored", p, rel)
			}
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if counts, _, _, err := s.Checks("", ""); err != nil || counts["missing_asset"] != 0 {
		t.Errorf("the checks: %v %v", counts, err)
	}
	if fs := assetFiles(t, s.Root()); len(fs) != 0 {
		t.Errorf("in the space: %v", fs)
	}
}

func readAsset(t *testing.T, s *Space, rel string) []byte {
	t.Helper()
	f, _, _, err := s.OpenFileTag(context.Background(), rel)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var b bytes.Buffer
	if _, err := b.ReadFrom(f); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

var uploadSizes = map[string]int64{"small": 100, "streamed": 3 << 20}

func TestAnUploadWithoutARemoteGoesToTheStore(t *testing.T) {
	t.Parallel()
	for name, size := range uploadSizes {
		t.Run(name, func(t *testing.T) {
			a := newApart(t)
			s := open(t, withApart(a))
			p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
			s.Flush()
			head := git(t, s.Root(), "rev-parse", "HEAD")
			data := (&streamBody{n: size}).bytes()
			got, err := s.PutAssetFrom(Author{}, p.ID, "r.bin", &streamBody{n: size}, 0, nil)
			if err != nil || !got.Created || got.Size != size {
				t.Fatalf("%v %+v", err, got)
			}
			if !bytes.Equal(readAsset(t, s, got.Rel), data) {
				t.Error("other bytes are read")
			}
			allNamedAreStored(t, s, a)
			if size > txInline {
				sum := sha256.Sum256(data)
				if f := a.puts[0][0]; f.Path == "" || f.SHA256 != hex.EncodeToString(sum[:]) || f.ID != gitstore.BlobID(data) {
					t.Errorf("handed over as %+v", f)
				}
			}
			// The same again changes nothing, and other contents have no such name.
			again, err := s.PutAssetFrom(Author{}, p.ID, "r.bin", &streamBody{n: size}, 0, nil)
			if err != nil || again.Created || again.Rel != got.Rel || len(a.puts) != 1 {
				t.Errorf("%v %+v, %d puts", err, again, len(a.puts))
			}
			s.Flush()
			if git(t, s.Root(), "rev-parse", "HEAD") != head || git(t, s.Root(), "status", "--porcelain") != "" {
				t.Error("the space has a change")
			}
			if left := uploadsLeft(t, s); len(left) != 0 {
				t.Errorf("left behind: %v", left)
			}
		})
	}
}

func TestAnUploadWithoutARemoteThatFailsOrStopsLeavesNothingHalfDone(t *testing.T) {
	t.Parallel()
	for name, size := range uploadSizes {
		for _, step := range []string{"put", "put file", "put done"} {
			for _, stop := range []bool{false, true} {
				t.Run(name+"/"+step, func(t *testing.T) {
					t.Parallel()
					needGit(t)
					a, root := newApart(t), t.TempDir()
					s := openAt(t, root, withApart(a))
					p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
					put := func(s *Space) (Asset, error) {
						return s.PutAssetFrom(Author{}, p.ID, "r.bin", &streamBody{n: size}, 0, nil)
					}
					if stop {
						a.stopAt(step, 1)
						survive(t, func() { put(s) })
						crash(s)
						// What the process that ended would have left.
						os.MkdirAll(filepath.Join(s.StateDir(), uploadsDir), 0o700)
						os.WriteFile(filepath.Join(s.StateDir(), uploadsDir, "left"), []byte("x"), 0o600)
						s = openAt(t, root, withApart(a))
					} else {
						full := errors.New("no room")
						a.failAt(step, full)
						if got, err := put(s); !errors.Is(err, full) || got != (Asset{}) {
							t.Fatalf("%v %+v", err, got)
						}
					}
					a.on = nil
					allNamedAreStored(t, s, a)
					if left := uploadsLeft(t, s); len(left) != 0 {
						t.Errorf("left behind: %v", left)
					}
					if n := len(a.live); (step == "put done") != (n == 1) {
						t.Errorf("%d attachments", n)
					}
					// Sent again it is there, once.
					got, err := put(s)
					if err != nil || len(a.live) != 1 || int64(len(readAsset(t, s, got.Rel))) != size {
						t.Fatalf("%v %+v, %d attachments", err, got, len(a.live))
					}
					if err := s.Flush(); err != nil {
						t.Fatal(err)
					}
					if st := git(t, root, "status", "--porcelain"); st != "" {
						t.Errorf("status %q", st)
					}
				})
			}
		}
	}
}

// A file whose contents the store lost is there again when it is uploaded again.
func TestAnUploadPutsBackAFileTheStoreLost(t *testing.T) {
	t.Parallel()
	for name, size := range uploadSizes {
		t.Run(name, func(t *testing.T) {
			a := newApart(t)
			s := open(t, withApart(a))
			p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
			var got Asset
			for i := range 2 {
				var err error
				if got, err = s.PutAssetFrom(Author{}, p.ID, "r.bin", &streamBody{n: size}, 0, nil); err != nil || len(a.puts) != i+1 {
					t.Fatalf("%v, %d puts", err, len(a.puts))
				}
				a.lost[a.rels()[0]] = i == 0
			}
			if int64(len(readAsset(t, s, got.Rel))) != size {
				t.Error("not there again")
			}
		})
	}
}

// A file that lies in the folder of the space, which its history leaves out, does
// not stand for one that was stored.
func TestAFileInTheFolderDoesNotCountAsStored(t *testing.T) {
	t.Parallel()
	for name, size := range uploadSizes {
		t.Run(name, func(t *testing.T) {
			a := newApart(t)
			s := open(t, withApart(a))
			p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
			data := (&streamBody{n: size}).bytes()
			own := filepath.Join(s.Root(), AssetsDir, p.ID)
			os.MkdirAll(own, 0o755)
			os.WriteFile(filepath.Join(own, AssetName("r.bin", data)), data, 0o644)
			if _, err := s.PutAssetFrom(Author{}, p.ID, "r.bin", &streamBody{n: size}, 0, nil); err != nil || len(a.live) != 1 {
				t.Fatalf("%v, %v", err, a.rels())
			}
		})
	}
}

func apartItems() []ImportPage {
	return []ImportPage{
		{Folder: "One", Meta: meta("title", "A"), Body: "![i](@@a@@) ![i](@@b@@)\n", Assets: []ImportAsset{
			{Token: "@@a@@", Name: "a.png", Data: []byte("aa")}, {Token: "@@b@@", Name: "b.png", Data: []byte("bb")}}},
		{Folder: "Two", Meta: meta("title", "B"), Body: "![i](@@c@@)\n", Assets: []ImportAsset{{Token: "@@c@@", Name: "c.png", Data: []byte("cc")}}},
		{Meta: meta("title", "C"), Body: "no file\n"},
	}
}

func TestAnImportWithoutARemoteStoresAllItsFilesFirst(t *testing.T) {
	t.Parallel()
	a := newApart(t)
	s := open(t, withApart(a))
	mustCreate(t, s, "", meta("title", "Waiting"), "x\n")
	a.on = func(string) error {
		if n, _ := s.PageCount(); n != 1 {
			t.Errorf("%d pages while the files are stored", n)
		}
		return nil
	}
	pages, files, err := s.ImportCommitted(svc, "In", apartItems(), "Bring it in")
	if err != nil || pages != 3 || files != 3 {
		t.Fatalf("%d %d %v", pages, files, err)
	}
	if len(a.puts) != 1 || len(a.puts[0]) != 3 {
		t.Errorf("%d puts", len(a.puts))
	}
	allNamedAreStored(t, s, a)
	if log := commitLog(t, s.Root()); !strings.Contains(log[0], "Bring it in") || git(t, s.Root(), "status", "--porcelain") != "" {
		t.Errorf("%q", log)
	}
}

func TestAnImportWithoutARemoteThatFailsOrStopsHasNoPageWithoutItsFiles(t *testing.T) {
	t.Parallel()
	for _, message := range []string{"", "Bring it in"} {
		for _, step := range []string{"put", "put file", "put done", "import page made", "create journaled", "name claimed", "import committing"} {
			if step == "import committing" && message == "" {
				continue
			}
			for _, stop := range []bool{false, true} {
				if stop && step == "name claimed" {
					continue // the name is taken back by its temporary file, which only a real stop leaves (create_claim_test.go)
				}
				t.Run(message+"/"+step, func(t *testing.T) {
					t.Parallel()
					needGit(t)
					a, root := newApart(t), t.TempDir()
					s := openAt(t, root, withApart(a))
					mustCreate(t, s, "", meta("title", "Waiting"), "x\n")
					run := func(s *Space) (int, int, error) {
						if message == "" {
							return s.Import(svc, "In", apartItems())
						}
						return s.ImportCommitted(svc, "In", apartItems(), message)
					}
					n := 1
					if step == "put file" || step == "import page made" {
						n = 2
					}
					broke := errors.New("broke")
					on := func(at string) error {
						if at != step {
							return nil
						}
						if n--; n != 0 {
							return nil
						}
						if stop {
							panic(crashed{})
						}
						return broke
					}
					a.on, s.step = on, on
					if stop {
						survive(t, func() { run(s) })
						crash(s)
						a.on = nil
						s = openAt(t, root, withApart(a))
					} else {
						if p, f, err := run(s); !errors.Is(err, broke) || p != 0 || f != 0 {
							t.Fatalf("%d %d %v", p, f, err)
						}
						a.on, s.step = nil, nil
						if n, _ := s.PageCount(); n != 1 {
							t.Errorf("%d pages after an import that failed", n)
						}
					}
					allNamedAreStored(t, s, a)
					if got := len(a.live); got != 3 && (got != 0 || (step != "put" && step != "put file")) {
						t.Errorf("%d attachments", got)
					}
					if err := s.Flush(); err != nil {
						t.Fatal(err)
					}
					if st := git(t, root, "status", "--porcelain"); st != "" {
						t.Errorf("status %q", st)
					}
					if _, _, err := run(s); err != nil {
						t.Fatal(err)
					}
					allNamedAreStored(t, s, a)
				})
			}
		}
	}
}

// Two files that a page would have under one name are not one file.
func TestAnImportWithTwoFilesOfOneNameIsRefused(t *testing.T) {
	t.Parallel()
	a := newApart(t)
	s := open(t, withApart(a))
	_, _, err := s.Import(svc, "", []ImportPage{{Meta: meta("title", "A"), Assets: []ImportAsset{
		{Name: "x.png", Data: []byte("1"), Stored: true}, {Name: "x.png", Data: []byte("2"), Stored: true}}}})
	if n, _ := s.PageCount(); !errors.Is(err, ErrExists) || n != 0 || len(a.puts) != 0 {
		t.Fatalf("%v, %d pages, %d puts", err, n, len(a.puts))
	}
}

// A change without a remote is in the journal as it is made: one that wrote
// something and has a file for the store after it is refused, before the file goes.
func TestAFileAfterAWriteOfTheSameChangeIsRefused(t *testing.T) {
	t.Parallel()
	a := newApart(t)
	s := open(t, withApart(a))
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	writes := map[string]func(tx *txn) error{
		"a page": func(tx *txn) error {
			_, err := s.createLocked(tx, CreateInput{Body: "y\n"}, newMeta(meta("title", "New")))
			return err
		},
		"a file":    func(tx *txn) error { return s.writeFileIn(tx, "n.txt", []byte("n")) },
		"a removal": func(tx *txn) error { return s.removeFileIn(tx, "n.txt") },
	}
	for _, name := range []string{"a page", "a file", "a removal"} {
		_, err := mutate(s, Author{}, func(tx *txn) (Asset, error) {
			if err := writes[name](tx); err != nil {
				t.Fatal(err)
			}
			return s.putAssetLocked(tx, p.ID, "x.png", []byte("x"))
		})
		if !errors.Is(err, errAssetAfterWrite) || len(a.puts) != 0 {
			t.Errorf("%s: %v, %d puts", name, err, len(a.puts))
		}
	}
	if _, err := s.PutAsset(Author{}, p.ID, "x.png", []byte("x")); err != nil {
		t.Errorf("the next change: %v", err)
	}
}

// The store is there from the first look at the files, after a stop too.
func TestTheStoreGivenAtOpenIsThereForTheIndex(t *testing.T) {
	t.Parallel()
	needGit(t)
	a, root := newApart(t), t.TempDir()
	s := openAt(t, root, withApart(a))
	s.step = func(step string) error {
		if step == "import page made" {
			panic(crashed{})
		}
		return nil
	}
	survive(t, func() { s.Import(svc, "", apartItems()) })
	crash(s)
	for _, f := range []string{"index.db", "index.db-wal", "index.db-shm"} {
		os.Remove(filepath.Join(s.StateDir(), f))
	}
	s = openAt(t, root, withApart(a))
	if n, _ := s.PageCount(); n != 1 {
		t.Fatalf("%d pages were recovered", n)
	}
	allNamedAreStored(t, s, a)
}

func TestACleanupWithoutCommitsIsUndoneByItsRemoval(t *testing.T) {
	t.Parallel()
	a := newApart(t)
	s := open(t, withApart(a))
	ctx := context.Background()
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	used, _ := s.PutAsset(Author{}, p.ID, "used.png", []byte("used"))
	free, err := s.PutAsset(Author{}, p.ID, "free.png", []byte("free"))
	if err != nil {
		t.Fatal(err)
	}
	mustCreate(t, s, "", meta("title", "Names it"), "![i](/"+used.Rel+")\n")
	s.Flush()
	head := git(t, s.Root(), "rev-parse", "HEAD")
	if l, _, err := s.UnreferencedAttachments(ctx, nil, 0); err != nil || len(l) != 0 {
		t.Fatalf("one just uploaded is offered: %v %v", l, err)
	}
	a.age(8 * day)
	in := CleanupInput{All: true}
	remove := func() (CleanupResult, error) { return s.RemoveUnreferencedAttachments(ctx, ann, in) }

	// A store that does not answer removes nothing.
	for _, step := range []string{"added", "remove"} {
		away := &UnavailableError{Msg: "away"}
		a.failAt(step, away)
		if res, err := remove(); !errors.Is(err, away) || len(a.live) != 2 {
			t.Fatalf("%s: %v %+v", step, err, res)
		}
	}
	a.on = nil
	res, err := remove()
	if err != nil || res.Commit != "" || !slices.Equal(paths(res.Removed), []string{free.Rel}) {
		t.Fatalf("%v %+v", err, res)
	}
	rs, err := s.RemovedAttachments(ctx)
	if err != nil || len(rs) != 1 || rs[0].Path != free.Rel || rs[0].Commit != "" || rs[0].Removal == "" || rs[0].RemovedBy != ann.Name {
		t.Fatalf("%v %+v", err, rs)
	}
	if _, _, _, err := s.OpenFileTag(ctx, free.Rel); !errors.Is(err, ErrNotFound) {
		t.Errorf("read after its removal: %v", err)
	}
	for _, step := range []string{"removals", "restore"} {
		away := &UnavailableError{Msg: "away"}
		a.failAt(step, away)
		if _, err := s.RestoreAttachments(ctx, ann, []string{free.Rel}); !errors.Is(err, away) || len(a.live) != 1 {
			t.Fatalf("%s: %v", step, err)
		}
	}
	a.on = nil
	if got, err := s.RestoreAttachments(ctx, ann, []string{free.Rel}); err != nil || len(got) != 1 {
		t.Fatalf("%v %+v", err, got)
	}
	if string(readAsset(t, s, free.Rel)) != "free" {
		t.Error("not back")
	}
	if _, err := s.RestoreAttachments(ctx, ann, []string{free.Rel}); !errors.Is(err, ErrExists) {
		t.Errorf("twice: %v", err)
	}
	s.Flush()
	if git(t, s.Root(), "rev-parse", "HEAD") != head || git(t, s.Root(), "status", "--porcelain") != "" {
		t.Error("the space has a change")
	}
}

func TestACleanupOrAnUndoWithoutCommitsThatStopsIsWhole(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"remove", "remove done", "restore", "restore done"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			needGit(t)
			ctx := context.Background()
			a, root := newApart(t), t.TempDir()
			s := openAt(t, root, withApart(a))
			p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
			var all []string
			for _, n := range []string{"a.png", "b.png"} {
				f, err := s.PutAsset(Author{}, p.ID, n, []byte(n))
				if err != nil {
					t.Fatal(err)
				}
				all = append(all, f.Rel)
			}
			a.age(8 * day)
			a.stopAt(step, 1)
			survive(t, func() {
				s.RemoveUnreferencedAttachments(ctx, ann, CleanupInput{All: true})
				s.RestoreAttachments(ctx, ann, all)
			})
			crash(s)
			a.on = nil
			s = openAt(t, root, withApart(a))
			rs, err := s.RemovedAttachments(ctx)
			if err != nil || len(rs)+len(a.live) != 2 || len(rs) == 1 {
				t.Fatalf("%v %+v %v", err, rs, a.rels())
			}
			if len(rs) == 2 {
				if _, err := s.RestoreAttachments(ctx, ann, all); err != nil {
					t.Fatal(err)
				}
			}
			if string(readAsset(t, s, all[1])) != "b.png" {
				t.Error("not there")
			}
		})
	}
}

// A space that has only its index left has its attachments too.
func TestTheStoreGivenAtOpenIsThereForAnEvictedSpace(t *testing.T) {
	t.Parallel()
	a, state := newApart(t), t.TempDir()
	at := func(o *Options) { o.StateDir = state }
	s := open(t, withApart(a), at)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	f, err := s.PutAsset(Author{}, p.ID, "x.png", []byte("x"))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(s.Root()); err != nil {
		t.Fatal(err)
	}
	s, err = OpenIndexOnly(Options{Root: s.Root(), StateDir: state, Assets: a})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if !s.assetExists(f.Rel) {
		t.Error("the attachment is not known")
	}
}
