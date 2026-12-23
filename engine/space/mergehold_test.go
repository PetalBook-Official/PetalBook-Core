package space

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
)

// The merge is made with the space unlocked: while one is held open, another
// page is saved, and the page itself; then the merge is made again.
func TestAMergeHoldsUpNobody(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n\nThree.\n")
	q := mustCreate(t, s, "", meta("title", "Other"), "x\n")
	saveAs(t, s, bo, p, "One, by Bo.\n\nTwo.\n\nThree.\n")
	merges := 0
	s.step = func(name string) error {
		if name != "save merged" {
			return nil
		}
		if merges++; merges > 1 {
			return nil
		}
		done := make(chan error, 1)
		go func() {
			_, err := s.Save(bo, q.ID, q.Rev, q.Meta, "y\n")
			if cur, gerr := s.Get(p.ID); err == nil && gerr == nil {
				_, err = s.Save(bo, p.ID, cur.Rev, cur.Meta, "One, by Bo.\n\nTwo, by Bo.\n\nThree.\n")
			}
			done <- err
		}()
		select {
		case err := <-done:
			return err
		case <-time.After(20 * time.Second):
			return errors.New("the space is held while a page is merged")
		}
	}
	a := saveAs(t, s, ann, p, "One.\n\nTwo.\n\nThree, by Ann.\n")
	if want := "One, by Bo.\n\nTwo, by Bo.\n\nThree, by Ann.\n"; a.Body != want || !a.Merged || merges != 2 {
		t.Fatalf("%d merges, %q", merges, a.Body)
	}
}

// A page that is another one each time it has been merged is asked about.
func TestAPageThatChangesDuringEveryMergeAsks(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n")
	last := saveAs(t, s, bo, p, "One, by Bo.\n\nTwo.\n")
	merges := 0
	s.step = func(name string) error {
		if name == "save merged" {
			merges++
			last = saveAs(t, s, bo, last, fmt.Sprintf("One, by Bo %d.\n\nTwo.\n", merges))
		}
		return nil
	}
	_, err := s.Save(ann, p.ID, p.Rev, p.Meta, "One.\n\nTwo, by Ann.\n")
	var ce *ConflictError
	if !errors.As(err, &ce) || ce.Current.Rev != last.Rev || merges < mergeTries || merges > mergeTriesMost {
		t.Fatalf("%d merges, %v", merges, err)
	}
}

// What is kept to merge from is the text of a page: only the service reads it,
// and it goes with the page.
func TestKeptTextsArePrivateAndGoWithTheirPage(t *testing.T) {
	t.Parallel()
	s := open(t)
	merged := func(folder string) *Page {
		p := mustCreate(t, s, folder, meta("title", "N"), "One.\n\nTwo.\n")
		saveAs(t, s, bo, p, "One, by Bo.\n\nTwo.\n")
		return saveAs(t, s, ann, p, "One.\n\nTwo, by Ann.\n")
	}
	p, q := merged(""), merged("f")
	files := func(id string) (n int) {
		es, err := os.ReadDir(s.mb.dir)
		if err != nil {
			t.Fatal(err)
		}
		for _, e := range es {
			fi, err := e.Info()
			if err != nil {
				t.Fatal(err)
			}
			if runtime.GOOS != "windows" && fi.Mode().Perm() != 0o600 {
				t.Errorf("%s has mode %v", e.Name(), fi.Mode())
			}
			if strings.HasPrefix(e.Name(), id+"-") {
				n++
			}
		}
		return n
	}
	if fi, err := os.Stat(s.mb.dir); err != nil || runtime.GOOS != "windows" && fi.Mode().Perm() != 0o700 {
		t.Errorf("the folder: %v, %v", fi, err)
	}
	if files(p.ID) != 1 || files(q.ID) != 1 {
		t.Fatal("nothing was kept")
	}
	if err := s.Delete(ann, p.ID); err != nil {
		t.Fatal(err)
	}
	if files(p.ID) != 0 || files(q.ID) != 1 {
		t.Errorf("after the delete: %d of the page, %d of another", files(p.ID), files(q.ID))
	}
	// A delete that is taken back leaves the page what it had.
	s.step = func(name string) error { return errors.New("no") }
	s.Delete(ann, q.ID)
	s.step = nil
	if _, err := s.Get(q.ID); err == nil && files(q.ID) != 1 {
		t.Error("the page is there, its text is not")
	}
}

// The day is kept also in a space that stays open and is left alone.
func TestKeptTextsGoAfterADayInAnOpenSpace(t *testing.T) {
	t.Parallel()
	s := open(t)
	const id = "01JD3K8Q7Z"
	data := []byte("---\nid: " + id + "\n---\n\nx\n")
	if err := s.mb.keep(id, data); err != nil {
		t.Fatal(err)
	}
	name := filepath.Join(s.mb.dir, id+"-"+page.Rev(data))
	s.DropOldBases()
	if _, err := os.Stat(name); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-25 * time.Hour)
	os.Chtimes(name, old, old)
	s.DropOldBases() // looked an instant ago
	s.mb.looked.Store(time.Now().Add(-2 * time.Hour).UnixNano())
	s.DropOldBases()
	if _, err := os.Stat(name); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("still there", err)
	}
}
