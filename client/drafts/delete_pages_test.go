package drafts

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
)

// deletes counts the statements that delete drafts, and lets the test refuse some.
type deletes struct {
	DB
	mu     sync.Mutex
	n      int
	refuse func(n int) error
}

type deletesQ struct {
	userstate.Q
	c *deletes
}

func (c *deletes) Q() userstate.Q { return deletesQ{c.DB.Q(), c} }

func (q deletesQ) Exec(ctx context.Context, query string, args ...any) (sql.Result, error) {
	if strings.HasPrefix(query, "DELETE FROM drafts") {
		q.c.mu.Lock()
		q.c.n++
		n, refuse := q.c.n, q.c.refuse
		q.c.mu.Unlock()
		if refuse != nil {
			if err := refuse(n); err != nil {
				return nil, err
			}
		}
	}
	return q.Q.Exec(ctx, query, args...)
}

func addDrafts(t *testing.T, st DB, space string, n int) (ids []string) {
	t.Helper()
	for i := range n {
		id := fmt.Sprintf("PAGE%06d", i)
		ids = append(ids, id)
		if _, err := st.Q().Exec(ctx, `INSERT INTO drafts (space_id, page_id, user_id, base_rev, created, updated, due, meta, body) VALUES (?, ?, ?, '', 0, 0, 0, '{}', '')`, space, id, fmt.Sprint("user", i%3)); err != nil {
			t.Fatal(err)
		}
	}
	return ids
}

// A folder of thousands of pages goes with a few statements, and nothing else with it.
func TestTheDraftsOfManyPagesGoTogether(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		c := &deletes{DB: st}
		f := newFixture(t, c, Config{})
		ids := addDrafts(t, st, "S", 3000)
		addDrafts(t, st, "ANOTHER", 5)
		stays := ids[1234]
		gone := append(append([]string{}, ids[:1234]...), ids[1235:]...)
		if err := f.svc.DeletePages(ctx, "S", append(gone, gone[0], "NODRAFT")); err != nil {
			t.Fatal(err)
		}
		if n := f.count(); n != 6 {
			t.Errorf("%d drafts are left", n)
		}
		if err := st.Q().QueryRow(ctx, `SELECT 1 FROM drafts WHERE space_id = 'S' AND page_id = ?`, stays).Scan(new(int)); err != nil {
			t.Errorf("the draft of another page: %v", err)
		}
		if c.n > len(f.svc.locks) {
			t.Errorf("%d statements", c.n)
		}
		if err := f.svc.DeletePages(ctx, "S", nil); err != nil {
			t.Error(err)
		}
	})
}

// The drafts of a page whose file is being written go after that, with one stored
// meanwhile, and the pages beside it can be typed in until then.
func TestTheDraftsOfManyPagesWaitForAFileThatIsWritten(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("One", "one\n")
		l := f.svc.lock(userstate.LocalSpaceID, p.ID, "")
		writing, end, wrote := make(chan struct{}), make(chan struct{}), make(chan struct{})
		go func() {
			defer close(wrote)
			l.Lock()
			defer l.Unlock()
			f.svc.fileCall(l, userstate.LocalSpaceID, p.ID, func() { close(writing); <-end })
			// Still under the lock of the page, as the bookkeeping of a save is.
			if _, err := st.Q().Exec(ctx, `INSERT INTO drafts (space_id, page_id, user_id, base_rev, created, updated, due, meta, body) VALUES (?, ?, 'u', '', 0, 0, 0, '{}', '')`, userstate.LocalSpaceID, p.ID); err != nil {
				t.Error(err)
			}
		}()
		<-writing
		done := make(chan error, 1)
		go func() { done <- f.svc.DeletePages(ctx, userstate.LocalSpaceID, []string{p.ID}) }()
		select {
		case <-done:
			t.Fatal("it did not wait")
		case <-time.After(50 * time.Millisecond):
		}
		l.Lock() // not held while it waits
		l.Unlock()
		close(end)
		<-wrote
		if err := <-done; err != nil || f.count() != 0 {
			t.Errorf("%v, %d drafts are left", err, f.count())
		}
	})
}

// The pages are deleted: who asked may be gone, and one failure leaves only what it is
// about.
func TestTheDraftsOfManyPagesGoWithoutWhoAsked(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		c := &deletes{DB: st}
		f := newFixture(t, c, Config{})
		ids := addDrafts(t, st, "S", 300)
		full := errors.New("the disk is full")
		c.refuse = func(n int) error {
			if n == 2 {
				return full
			}
			return nil
		}
		left, cancel := context.WithCancel(ctx)
		cancel()
		if err := f.svc.DeletePages(left, "S", ids); !errors.Is(err, full) {
			t.Errorf("%v", err)
		}
		if n := f.count(); n == 0 || n > 20 {
			t.Errorf("%d drafts are left", n)
		}
	})
}
