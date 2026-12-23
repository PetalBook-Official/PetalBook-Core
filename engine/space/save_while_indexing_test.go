package space

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
)

// heldWalk holds the first walk of a sync until let is closed.
type heldWalk struct {
	index.Source
	once         sync.Once
	entered, let chan struct{}
}

func (h *heldWalk) Walk(file func(index.FileInfo) error, dir func(string) error) error {
	err := h.Source.Walk(file, dir)
	h.once.Do(func() { close(h.entered); <-h.let })
	return err
}

// A change is answered while the index is built anew, is there at once, and is
// still there when the build is done.
func TestAChangeDoesNotWaitForARebuildOfTheIndex(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := openAt(t, t.TempDir())
	var pages []*Page
	for i := range 5 {
		p, err := s.Create(Author{}, CreateInput{Folder: "Old", Meta: meta("title", fmt.Sprint("Page ", i)), Body: "before\n"})
		if err != nil {
			t.Fatal(err)
		}
		pages = append(pages, p)
	}
	h := &heldWalk{Source: s.src, entered: make(chan struct{}), let: make(chan struct{})}
	s.src = h
	built := make(chan error, 1)
	go func() { _, err := s.Reindex(); built <- err }()
	<-h.entered

	changed := make(chan error, 1)
	var made *Page
	go func() {
		changed <- func() error {
			if _, err := s.Save(Author{}, pages[0].ID, pages[0].Rev, meta("title", "Page 0"), "periwinkle\n"); err != nil {
				return err
			}
			if _, err := s.Move(Author{}, pages[1].ID, "New"); err != nil {
				return err
			}
			if err := s.Delete(Author{}, pages[2].ID); err != nil {
				return err
			}
			var err error
			made, err = s.Create(Author{}, CreateInput{Folder: "New", Meta: meta("title", "Late"), Body: "periwinkle\n"})
			return err
		}()
	}()
	check := func(when string) {
		t.Helper()
		if p, err := s.Get(made.ID); err != nil || p.Path != "New/Late.md" {
			t.Errorf("%s: the new page: %v", when, err)
		}
		if p, ok := s.idx.PathByID(pages[1].ID); !ok || p != "New/Page 1.md" {
			t.Errorf("%s: the page that moved is at %q", when, p)
		}
		if s.idx.HasID(pages[2].ID) {
			t.Errorf("%s: the deleted page is listed", when)
		}
		r, err := s.List(index.Query{Text: "periwinkle", Limit: 10})
		if err != nil || len(r.Items) != 2 {
			t.Errorf("%s: the search finds %d of 2: %v", when, len(r.Items), err)
		}
		if n, _ := s.PageCount(); n != 5 {
			t.Errorf("%s: %d pages", when, n)
		}
	}
	select {
	case err := <-changed:
		if err != nil {
			t.Error(err)
		} else {
			check("during the build")
		}
		close(h.let)
	case <-time.After(10 * time.Second):
		t.Error("the changes wait for the build")
		close(h.let)
		<-changed
	}
	if err := <-built; err != nil {
		t.Fatal(err)
	}
	if !t.Failed() {
		check("after the build")
	}
}

// A space can be closed while its index is built anew.
func TestClosingEndsARebuild(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := openAt(t, t.TempDir())
	mustCreateAs(t, s, Author{}, "Alpha")
	h := &heldWalk{Source: s.src, entered: make(chan struct{}), let: make(chan struct{})}
	s.src = h
	built := make(chan error, 1)
	go func() { _, err := s.Reindex(); built <- err }()
	<-h.entered
	closed := make(chan error, 1)
	go func() { closed <- s.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(10 * time.Second):
		t.Error("closing waits for the build")
	}
	close(h.let)
	if err := <-built; err == nil {
		t.Error("a build of a closed space succeeded")
	}
}

// TestMeasureSavesWhileIndexing prints how long saves take while the index is
// brought up to date. It is skipped unless PETALBOOK_MEASURE_SAVES is a number of
// pages; PB_TEST_STORE=files measures the store without Git.
func TestMeasureSavesWhileIndexing(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("PETALBOOK_MEASURE_SAVES"))
	if n == 0 {
		t.Skip("PETALBOOK_MEASURE_SAVES is not set")
	}
	needGit(t)
	root := t.TempDir()
	seedPages(t, root, n, strings.Fields("spring river flower moon night garden mountain rain wind autumn cloud snow 春眠 不觉 晓 处处 闻 啼鸟"))
	start := time.Now()
	s := openAt(t, root, func(o *Options) { o.Index = index.Limits{BulkCacheKiB: 16 << 10, Readers: 2} })
	t.Logf("open, with the first build: %v", time.Since(start).Round(time.Millisecond))
	p, err := s.Create(Author{}, CreateInput{Meta: meta("title", "Diary"), Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	during := func(what string, f func() error) {
		done := make(chan error, 1)
		start := time.Now()
		var took time.Duration
		go func() { err := f(); took = time.Since(start); done <- err }()
		var saves []time.Duration
		for i := 0; ; i++ {
			select {
			case err := <-done:
				if err != nil {
					t.Fatal(err)
				}
				t.Logf("%s: %v; %d saves: %s, longest %v", what, took.Round(time.Millisecond), len(saves), pct(saves), slices.Max(saves).Round(time.Millisecond))
				return
			default:
			}
			b := time.Now()
			if p, err = s.Save(Author{}, p.ID, p.Rev, meta("title", "Diary"), fmt.Sprintf("%s %d\n", what, i)); err != nil {
				t.Fatal(err)
			}
			saves = append(saves, time.Since(b))
			time.Sleep(5 * time.Millisecond)
		}
	}
	during("nothing else", func() error { time.Sleep(time.Second); return nil })
	during("a rebuild on demand", func() error { _, err := s.Reindex(); return err })
	touch := func() {
		at := time.Now().Add(-time.Hour)
		filepath.WalkDir(root, func(p string, e os.DirEntry, _ error) error {
			if strings.HasPrefix(e.Name(), "page") {
				os.Chtimes(p, at, at)
			}
			if e.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		})
	}
	touch()
	during("a sync of files changed outside", func() error { _, err := s.idx.SyncContext(context.Background(), s.src, false); return err })
}
