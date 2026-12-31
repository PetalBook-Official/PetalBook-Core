package phone

import (
	"context"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/engine/space"
)

// What other accounts left on the device (docs/api.md, "The room a device gives").
// bo is the one who left, kim the one who is here now.

const theirs = "snapdragon" // in what kim has not sent

type otherRow struct {
	ID    string
	Bytes *int64
}

type otherRoom struct {
	Measuring bool
	Others    []otherRow
}

// othersNow is what a page is told at once.
func othersNow(t *testing.T, e *Engine) otherRoom {
	t.Helper()
	var s otherRoom
	if code := ask(t, e.Handle, "GET", "/api/storage", nil, &s); code != 200 {
		t.Fatalf("%d", code)
	}
	return s
}

// others is the list, once nothing is being measured.
func others(t *testing.T, e *Engine) []otherRow {
	t.Helper()
	for end := time.Now().Add(time.Minute); ; time.Sleep(5 * time.Millisecond) {
		s := othersNow(t, e)
		if !s.Measuring {
			return s.Others
		}
		if time.Now().After(end) {
			t.Fatal("it is measured for ever")
		}
	}
}

func ids(list []otherRow) (out []string) {
	for _, o := range list {
		out = append(out, o.ID)
	}
	return out
}

type answered struct {
	code  int
	Error string
	Freed int64
}

func deleteOther(t *testing.T, e *Engine, id, query string) (a answered) {
	t.Helper()
	a.code = ask(t, e.Handle, "DELETE", "/api/storage/others/"+id+query, nil, &a)
	return a
}

const discardUnsent = "?unsent=delete"

func (w *world) id(person string) string { return copies.AccountID(w.srv.URL, person) }

// leftByBo is a device that bo used, and left with a page that is not sent, and on
// which kim has one that is not sent either.
func leftByBo(t *testing.T) (*world, *Engine) {
	t.Helper()
	w := newWorld(t)
	w.writes = true
	bo := w.open(t, "bo")
	w.keep(t, bo, w.bo.ID)
	w.sent.off.Store(true)
	w.edit(t, bo, mine)
	if err := bo.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.sent.off.Store(false)
	kim := w.open(t, "kim")
	w.keep(t, kim, w.kim.ID)
	w.sent.off.Store(true)
	sp, release, err := kim.mgr.Acquire(t.Context(), w.kim.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if _, err := sp.Create(space.Author{}, space.CreateInput{Body: theirs + "\n"}); err != nil {
		t.Fatal(err)
	}
	return w, kim
}

// kimKeeps looks that nothing of kim's is another.
func kimKeeps(t *testing.T, dir, id string) {
	t.Helper()
	if got := holding(t, filepath.Join(dir, id, "spaces"), theirs); len(got) == 0 {
		t.Errorf("%s: what kim has not sent is gone", dir)
	}
}

// names are all that is below dir, but for what the open databases come and go with.
func names(t *testing.T, dir string) (out []string) {
	t.Helper()
	filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !strings.HasSuffix(p, "-shm") && !strings.HasSuffix(p, "-wal") && !strings.HasSuffix(p, "-journal") {
			out = append(out, p)
		}
		return nil
	})
	return out
}

func put(t *testing.T, path, text string) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, []byte(text), 0o600)); err != nil {
		t.Fatal(err)
	}
}

const (
	markedID  = "1111111111111111"
	removedID = "2222222222222222"
	linkID    = "3333333333333333"
	fileID    = "4444444444444444"
)

// notAccounts puts beside the accounts what is not to be listed or deleted, and
// says which of it lies outside.
func notAccounts(t *testing.T, w *world) (outside string) {
	t.Helper()
	outside = t.TempDir()
	put(t, filepath.Join(outside, "kept.txt"), "outside")
	put(t, filepath.Join(w.dir, markedID, markName), "")
	put(t, filepath.Join(w.dir, removedPrefix+removedID, "x"), "x")
	for _, name := range []string{"local", "ABCDEF0123456789", "0123456789abcde", "0123456789abcdef0", "0123456789abcdeg"} {
		put(t, filepath.Join(w.dir, name, "local.db"), "x")
	}
	put(t, filepath.Join(w.dir, fileID), "a file")
	if runtime.GOOS != "windows" {
		if err := os.Symlink(outside, filepath.Join(w.dir, linkID)); err != nil {
			t.Fatal(err)
		}
	}
	return outside
}

func TestOthersAreListed(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	w.writes = true
	if got := others(t, w.open(t, "kim")); got == nil || len(got) != 0 {
		t.Errorf("alone: %#v", got)
	}
	w, kim := leftByBo(t)
	notAccounts(t, w)
	got := others(t, kim)
	if !slices.Equal(ids(got), []string{w.id("bo")}) {
		t.Fatalf("%v", ids(got))
	}
	if got[0].Bytes == nil || *got[0].Bytes < 10_000 {
		t.Errorf("%v", got[0].Bytes)
	}
	var s struct {
		Spaces []struct{ Space string }
		Base   int64
	}
	if ask(t, kim.Handle, "GET", "/api/storage", nil, &s); len(s.Spaces) != 1 || s.Spaces[0].Space != w.kim.ID {
		t.Errorf("among the spaces: %+v", s)
	}
	o := newOwn(t)
	var local map[string]any
	if code := o.do(t, "GET", "/api/storage", nil, &local); code != 200 {
		t.Fatalf("%d", code)
	}
	if _, ok := local["others"]; ok {
		t.Errorf("the local place: %v", local)
	}
	if code := o.do(t, "DELETE", "/api/storage/others/"+w.id("bo")+discardUnsent, nil, nil); code != 404 && code != 405 {
		t.Errorf("the local place deletes: %d", code)
	}
}

func TestOnlyAListedFolderIsDeleted(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	outside := notAccounts(t, w)
	before := names(t, w.dir)
	for _, id := range []string{w.id("kim"), "..", "%2e%2e", ".", "%2e%2e%2f" + w.id("bo"), w.id("bo") + "%2F..", "0000000000000000", markedID, removedID,
		removedPrefix + removedID, "local", "ABCDEF0123456789", strings.ToUpper(w.id("bo")), linkID, fileID} {
		if a := deleteOther(t, kim, id, discardUnsent); a.code != 404 || a.Error != "not_found" {
			t.Errorf("%s: %+v", id, a)
		}
	}
	if after := names(t, w.dir); !slices.Equal(before, after) {
		t.Errorf("%q, and then %q", before, after)
	}
	if len(names(t, outside)) != 2 {
		t.Error("something outside is gone")
	}
}

func TestDeletingOthersNeedsTheWord(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	before := names(t, w.dir)
	for _, q := range []string{"", "?unsent=", "?unsent=keep", "?unsent=send", "?delete"} {
		if a := deleteOther(t, kim, w.id("bo"), q); a.code != 400 || a.Error != "invalid" {
			t.Errorf("%q: %+v", q, a)
		}
	}
	if after := names(t, w.dir); !slices.Equal(before, after) {
		t.Errorf("%q, and then %q", before, after)
	}
}

func TestContentOfAnotherIsDeleted(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	listed := others(t, kim)
	if len(listed) != 1 || listed[0].Bytes == nil {
		t.Fatalf("%+v", listed)
	}
	// It is counted a moment after the writing.
	unsent := until(t, kim, "counted", func(s State) bool { return s.Spaces[0].Unsent > 0 }).Spaces[0].Unsent
	a := deleteOther(t, kim, w.id("bo"), discardUnsent)
	if a.code != 200 || a.Freed != *listed[0].Bytes {
		t.Fatalf("%+v, listed with %d", a, *listed[0].Bytes)
	}
	if got := holding(t, w.dir, mine, word, w.bo.ID); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
	left, err := os.ReadDir(w.dir)
	if err != nil || len(left) != 1 || left[0].Name() != w.id("kim") {
		t.Errorf("%v %v", left, err)
	}
	if got := others(t, kim); got == nil || len(got) != 0 {
		t.Errorf("%#v", got)
	}
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != 404 {
		t.Errorf("twice: %+v", a)
	}
	// kim goes on, with what is not sent.
	kimKeeps(t, w.dir, w.id("kim"))
	if s := kim.State(); len(s.Spaces) != 1 || s.Spaces[0].Unsent != unsent || unsent == 0 {
		t.Errorf("%+v, %d unsent before", s, unsent)
	}
	// bo signs in again, to an empty start.
	w.sent.off.Store(false)
	bo := w.open(t, "bo")
	if s := bo.State(); len(s.Spaces) != 0 {
		t.Errorf("%+v", s)
	}
}

// copyInUse copies a folder whose databases are open, as a kill would leave it.
// Without the -shm files: SQLite makes them again from the -wal, and Windows
// refuses to read one while a connection holds a lock in it.
func copyInUse(t *testing.T, to, from string) {
	t.Helper()
	err := filepath.WalkDir(from, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		at := filepath.Join(to, rel)
		if d.IsDir() {
			return os.MkdirAll(at, 0o700)
		}
		if strings.HasSuffix(path, "-shm") {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(at, b, 0o600)
	})
	if err != nil {
		t.Error(err)
	}
}

// Killed at any step, the folder is as it was and listed, or it is only deleted:
// it is never opened as an account's half deleted.
func TestDeletingOthersIsKilled(t *testing.T) {
	w, kim := leftByBo(t)
	bo, me := w.id("bo"), w.id("kim")
	killed := map[string]string{}
	snap := func(name string) {
		dir := filepath.Join(t.TempDir(), "killed")
		copyInUse(t, dir, w.dir)
		killed[name] = dir
	}
	all, one := removeTree, removeEntry
	defer func() { step, removeTree, removeEntry = func(string) {}, all, one }()
	step = snap
	n := 0
	removeEntry = func(path string) error {
		// Some files are gone, not all.
		if n++; n == 20 {
			snap("half")
		}
		return one(path)
	}
	if a := deleteOther(t, kim, bo, discardUnsent); a.code != 200 {
		t.Fatalf("%+v", a)
	}
	step, removeEntry = func(string) {}, one
	if len(killed) != 5 {
		t.Fatalf("%v", killed)
	}
	for name, at := range killed {
		for _, person := range []string{"bo", "kim"} {
			dir := filepath.Join(t.TempDir(), person)
			if err := os.CopyFS(dir, os.DirFS(at)); err != nil {
				t.Fatal(err)
			}
			e, err := w.tryOpen(dir, person)
			if err != nil {
				t.Errorf("%s, %s: %v", name, person, err)
				continue
			}
			want := 0
			if name == "chosen" && person == "bo" || person == "kim" {
				want = 1
			}
			if n := len(e.State().Spaces); n != want {
				t.Errorf("%s, %s: %d spaces", name, person, n)
			}
			if person == "kim" {
				switch got := ids(others(t, e)); {
				case name == "chosen" && !slices.Equal(got, []string{bo}):
					t.Errorf("%s: %v listed", name, got)
				case name != "chosen" && len(got) != 0:
					t.Errorf("%s: %v listed", name, got)
				}
			}
			if err := e.Close(t.Context()); err != nil {
				t.Error(err)
			}
			kimKeeps(t, dir, me)
			if name == "chosen" {
				if got := holding(t, filepath.Join(dir, bo), mine); len(got) == 0 {
					t.Errorf("%s, %s: gone before it was marked", name, person)
				}
			} else if got := holding(t, dir, mine); len(got) != 0 {
				t.Errorf("%s, %s: left %q", name, person, got)
			}
		}
	}
}

// holdAFile stands in for a system that does not delete one of the databases,
// until release is called.
func holdAFile() (release func()) {
	all, one := removeTree, removeEntry
	held := errors.New("a file is held")
	removeEntry = func(path string) error {
		if filepath.Base(path) == "local.db" {
			return held
		}
		return one(path)
	}
	removeTree = func(string) error { return held }
	return func() { removeTree, removeEntry = all, one }
}

// What cannot be deleted stays as a folder that is nobody's, and the next open
// deletes it.
func TestSomethingOfAnotherStays(t *testing.T) {
	w, kim := leftByBo(t)
	listed := others(t, kim)
	release := holdAFile()
	defer release()
	a := deleteOther(t, kim, w.id("bo"), discardUnsent)
	if a.code != 200 || a.Freed <= 0 || a.Freed >= *listed[0].Bytes {
		t.Fatalf("%+v of %d", a, *listed[0].Bytes)
	}
	if got := ids(others(t, kim)); len(got) != 0 {
		t.Errorf("%v", got)
	}
	release()
	if err := kim.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.open(t, "kim")
	if got := names(t, filepath.Join(w.dir, removedPrefix+w.id("bo"))); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
}

// While it is deleted nobody else gets the folder.
func TestOthersInUse(t *testing.T) {
	w, kim := leftByBo(t)
	id := w.id("bo")
	bo := w.open(t, "bo")
	if a := deleteOther(t, kim, id, discardUnsent); a.code != http.StatusConflict || a.Error != "conflict" {
		t.Errorf("open: %+v", a)
	}
	if len(bo.State().Spaces) != 1 {
		t.Error("it was touched")
	}
	if err := bo.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	defer func() { step = func(string) {} }()
	inside, steps := false, 0
	step = func(name string) {
		if inside {
			return
		}
		inside = true
		defer func() { inside = false }()
		steps++
		if n, err := w.tryOpen(w.dir, "bo"); !errors.Is(err, ErrOpen) {
			t.Errorf("%s: opened: %v", name, err)
			if err == nil {
				n.Close(t.Context())
			}
		}
		want := 404 // marked: it counts as gone
		if name == "chosen" {
			want = 409
		}
		if a := deleteOther(t, kim, id, discardUnsent); a.code != want {
			t.Errorf("%s: twice: %+v", name, a)
		}
	}
	if a := deleteOther(t, kim, id, discardUnsent); a.code != 200 {
		t.Fatalf("%+v", a)
	}
	step = func(string) {}
	if steps != 4 {
		t.Errorf("%d steps", steps)
	}
	bo = w.open(t, "bo")
	if _, err := os.Stat(filepath.Join(bo.root, markName)); err == nil {
		t.Error("the new folder is marked")
	}
}

// No database of another is opened: one that cannot be read goes as well.
func TestADamagedFolderAndANewerOneGo(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	const damaged = "5555555555555555"
	put(t, filepath.Join(w.dir, damaged, "local.db"), strings.Repeat("no database ", 1000))
	st, err := localstate.Open(t.Context(), filepath.Join(w.dir, w.id("bo"), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.Q().Exec(t.Context(), `PRAGMA user_version = 1000`); err != nil {
		t.Fatal(err)
	}
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(filepath.Join(w.dir, damaged, "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{damaged, w.id("bo")}
	slices.Sort(want)
	got := others(t, kim)
	if !slices.Equal(ids(got), want) {
		t.Fatalf("%v", ids(got))
	}
	if after, err := os.ReadFile(filepath.Join(w.dir, damaged, "local.db")); err != nil || string(after) != string(before) {
		t.Errorf("it was opened: %v", err)
	}
	for _, id := range want {
		if a := deleteOther(t, kim, id, discardUnsent); a.code != 200 || a.Freed <= 0 {
			t.Errorf("%s: %+v", id, a)
		}
		if _, err := os.Lstat(filepath.Join(w.dir, id)); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("%s: %v", id, err)
		}
	}
}

// A link in a folder is deleted, and nothing of what it points to.
func TestALinkInAnothersFolder(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("a link needs a right")
	}
	w, kim := leftByBo(t)
	outside := t.TempDir()
	put(t, filepath.Join(outside, "kept.txt"), "outside")
	for name, to := range map[string]string{"out": outside, "mine": filepath.Join(w.dir, w.id("kim"))} {
		if err := os.Symlink(to, filepath.Join(w.dir, w.id("bo"), name)); err != nil {
			t.Fatal(err)
		}
	}
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != 200 {
		t.Fatalf("%+v", a)
	}
	if b, err := os.ReadFile(filepath.Join(outside, "kept.txt")); err != nil || string(b) != "outside" {
		t.Errorf("%q %v", b, err)
	}
	kimKeeps(t, w.dir, w.id("kim"))
}

func TestOthersSizesAfterAStart(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	was := others(t, kim)
	if err := kim.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	got := othersNow(t, w.open(t, "kim")).Others
	if len(was) != 1 || len(got) != 1 || was[0].Bytes == nil || got[0].Bytes == nil || *got[0].Bytes != *was[0].Bytes {
		t.Errorf("%+v, and %+v before", got, was)
	}
}

// Paused, nothing is measured or deleted. What was never measured has no size.
func TestOthersWhilePaused(t *testing.T) {
	t.Parallel()
	w, kim := leftByBo(t)
	kim.Event(InBackground)
	if err := kim.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := othersNow(t, kim).Others; len(got) != 1 || got[0].Bytes != nil {
		t.Errorf("%+v", got)
	}
	before := names(t, w.dir)
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != http.StatusServiceUnavailable || a.Error != ReasonPaused {
		t.Errorf("%+v", a)
	}
	if after := names(t, w.dir); !slices.Equal(before, after) {
		t.Errorf("%q, and then %q", before, after)
	}
	kim.Event(InFront)
	// Deleted before it was measured, what is free is said all the same.
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != 200 || a.Freed <= 0 {
		t.Errorf("%+v", a)
	}
}

// Where the mark cannot be written nothing has begun, and Forget does not say that
// the rest is deleted later.
func TestForgetThatCannotMark(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("no folder is closed to this process")
	}
	w := newWorld(t)
	root := filepath.Join(w.dir, w.id("bo"))
	put(t, filepath.Join(root, "x"), "x")
	if err := os.Chmod(root, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(root, 0o700)
	err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.DiscardThem, "")
	if err == nil || errors.Is(err, ErrLeft) {
		t.Errorf("%v", err)
	}
}

// What an earlier delete could not finish is not taken off what this one freed.
func TestAnEarlierRestIsNotCounted(t *testing.T) {
	w, kim := leftByBo(t)
	put(t, filepath.Join(w.dir, removedPrefix+w.id("bo"), "big"), strings.Repeat("x", 4<<20))
	listed := others(t, kim)
	defer holdAFile()()
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != 200 || a.Freed <= 0 || a.Freed >= *listed[0].Bytes {
		t.Errorf("%+v of %d", a, *listed[0].Bytes)
	}
}

// A walk of the meter's that began while the folder was still listed is ended
// before the folder is renamed: on Windows what it has open would hold it.
func TestTheMeterLetsGoBeforeTheRename(t *testing.T) {
	w, kim := leftByBo(t)
	entered, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	defer func() { step, measuresOther = func(string) {}, func(string) {} }()
	measuresOther = func(string) {
		once.Do(func() {
			close(entered)
			<-release
		})
	}
	wait := func(c <-chan struct{}) {
		select {
		case <-c:
		case <-time.After(20 * time.Second):
			t.Error("the meter does not come")
		}
	}
	held := false
	step = func(name string) {
		switch name {
		case "chosen":
			wait(entered) // the walk is under way
		case "held":
			held = true
			close(release)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			if err := kim.room.Quiet(ctx); err != nil {
				t.Error(err)
			}
			if size, ok := kim.room.Look().Spaces[otherPrefix+w.id("bo")]; ok {
				t.Errorf("the folder was walked to the end: %+v", size)
			}
		}
	}
	// With no GET before it, so that the delete is what first asks the meter.
	if a := deleteOther(t, kim, w.id("bo"), discardUnsent); a.code != 200 || a.Freed <= 0 {
		t.Errorf("%+v", a)
	}
	if !held {
		t.Error("not asked")
	}
}

// A close of the app waits for no delete once the folder has its other name: what
// is left of it is deleted by the next open.
func TestCloseDoesNotWaitForADelete(t *testing.T) {
	w, kim := leftByBo(t)
	listed := others(t, kim)
	all, one := removeTree, removeEntry
	defer func() { removeTree, removeEntry = all, one }()
	begun := make(chan struct{})
	var once sync.Once
	var n atomic.Int32
	removeTree = func(path string) error {
		once.Do(func() { close(begun) })
		time.Sleep(5 * time.Second)
		return all(path)
	}
	removeEntry = func(path string) error {
		if n.Add(1) == 10 {
			once.Do(func() { close(begun) })
		}
		time.Sleep(50 * time.Millisecond)
		return one(path)
	}
	answer := make(chan answered)
	go func() {
		defer close(answer) // or a request without an answer is waited for for ever
		answer <- deleteOther(t, kim, w.id("bo"), discardUnsent)
	}()
	<-begun
	// Time enough for a slow computer. That the delete was ended, and not waited for, is seen from what it left.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := kim.Close(ctx); err != nil {
		t.Error(err)
	}
	if a := <-answer; a.code != 200 || a.Freed <= 0 || a.Freed >= *listed[0].Bytes {
		t.Errorf("%+v of %d", a, *listed[0].Bytes)
	}
	if _, err := os.Lstat(filepath.Join(w.dir, w.id("bo"))); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the folder has its name: %v", err)
	}
	rest := filepath.Join(w.dir, removedPrefix+w.id("bo"))
	if len(names(t, rest)) == 0 {
		t.Error("nothing was left to the next open")
	}
	removeTree, removeEntry = all, one
	w.open(t, "kim")
	if got := names(t, rest); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
}
