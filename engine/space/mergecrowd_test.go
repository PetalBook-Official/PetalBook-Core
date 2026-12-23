package space

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"
)

// Eight people save one page at once, each their own paragraph, again and
// again: each merge is made while the others save, and hardly any has to ask.
// A save waits for its turn no longer than mergeTurn and then may ask, so how
// many do is only counted where all of them take less than that together; no
// text is lost in either case.
func TestEightPeopleSaveAtOnce(t *testing.T) {
	s := open(t)
	const people, saves = 8, 10
	line := func(who, n int) string { return fmt.Sprintf("Person %d, text %d.", who, n) }
	var start []string
	for i := range people {
		start = append(start, line(i, 0))
	}
	p := mustCreate(t, s, "", meta("title", "N"), strings.Join(start, "\n\n")+"\n")
	began := time.Now()
	var wg sync.WaitGroup
	var mu sync.Mutex
	asked := 0
	for i := range people {
		wg.Go(func() {
			cur := p
			for n := 1; n <= saves; n++ {
				body := strings.Replace(cur.Body, line(i, n-1), line(i, n), 1)
				q, err := s.Save(Author{Name: fmt.Sprint("P", i), Email: fmt.Sprintf("p%d@example.test", i)}, p.ID, cur.Rev, cur.Meta, body)
				var ce *ConflictError
				if errors.As(err, &ce) {
					mu.Lock()
					asked++
					mu.Unlock()
					// Chosen by hand: the file, with the person's paragraph.
					cur, n = ce.Current, n-1
					continue
				}
				if err != nil {
					t.Error(err)
					return
				}
				cur = q
			}
		})
	}
	wg.Wait()
	// One round is what the last of eight waits for.
	round := time.Since(began) / saves
	got, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	for i := range people {
		if !strings.Contains(got.Body, line(i, saves)) {
			t.Errorf("the text of person %d is gone:\n%s", i, got.Body)
		}
	}
	if asked > people*saves/10 && round < mergeTurn/2 {
		t.Errorf("%d of %d saves asked, %v a round", asked, people*saves, round)
	}
}
