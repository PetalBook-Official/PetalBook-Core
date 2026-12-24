package drafts

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// stuck is a DB that cannot remove a draft while on.
type stuck struct {
	DB
	on bool
}

type stuckQ struct {
	userstate.Q
	s *stuck
}

func (s *stuck) Q() userstate.Q { return stuckQ{s.DB.Q(), s} }

func (q stuckQ) Exec(ctx context.Context, query string, args ...any) (sql.Result, error) {
	if q.s.on && strings.HasPrefix(query, "DELETE FROM drafts") {
		return nil, errors.New("the database is locked")
	}
	return q.Q.Exec(ctx, query, args...)
}

const (
	mine   = "One.\n\nTwo.\n\nThree.\n\nFour, by me.\n"
	byBo   = "One, by Bo.\n\nTwo.\n\nThree.\n"
	both   = "One, by Bo.\n\nTwo.\n\nThree.\n\nFour, by me.\n"
	typed  = mine + "\nFive, by me.\n"
	result = both + "\nFive, by me.\n"
)

func (f *fixture) commit(p *space.Page, version string) (*space.Page, error) {
	return f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, version)
}

func (f *fixture) body(p *space.Page) string {
	f.t.Helper()
	q, err := f.sp.Get(p.ID)
	if err != nil {
		f.t.Fatal(err)
	}
	return q.Body
}

// goOn stores and commits what was typed on the text that was sent, on the rev
// the server gave for it.
func (f *fixture) goOn(p *space.Page, textRev string) {
	f.t.Helper()
	s := f.stored(p, "", textRev, typed)
	if _, err := f.commit(p, s.Version); err != nil {
		f.t.Fatal(err)
	}
	if got := f.body(p); got != result {
		f.t.Fatalf("typed on, the page is %q", got)
	}
}

// A draft that was merged and written, and could not be removed: when it goes
// at last, the answer says that its text lacks what others wrote. Said to have
// it, what is typed on it would take their words out.
func TestADraftRemovedLateSaysWhichTextItWas(t *testing.T) {
	t.Parallel()
	for name, retry := range map[string]func(f *fixture, p *space.Page, version string) string{
		"by the sweep": func(f *fixture, p *space.Page, version string) string {
			f.clk.t = f.clk.t.Add(time.Hour)
			f.svc.Sweep(ctx)
			c := f.svc.Committed(userstate.LocalSpaceID, p.ID, userstate.LocalUserID)
			if c == nil || c.Version != version || !c.Merged {
				f.t.Fatalf("committed: %+v", c)
			}
			return c.TextRev
		},
		"by a commit again": func(f *fixture, p *space.Page, version string) string {
			q, err := f.commit(p, version)
			if err != nil || !q.Merged {
				f.t.Fatalf("%+v %v", q, err)
			}
			return q.TextRev
		},
	} {
		t.Run(name, func(t *testing.T) {
			eachState(t, func(t *testing.T, st DB) {
				db := &stuck{DB: st}
				f := newFixture(t, db, Config{})
				p := f.page("N", threeParagraphs)
				s := f.stored(p, "", p.Rev, mine)
				f.other(p, byBo)
				db.on = true
				if _, err := f.commit(p, s.Version); err == nil {
					t.Fatal("removed")
				}
				db.on = false
				if got := f.body(p); got != both {
					t.Fatalf("written: %q", got)
				}
				textRev := retry(f, p, s.Version)
				if f.count() != 0 {
					t.Fatal("still there")
				}
				if cur, _ := f.sp.Get(p.ID); textRev == cur.Rev || textRev == "" {
					t.Fatal("the text is said to be the file's")
				}
				f.goOn(p, textRev)
			})
		})
	}
}

// Nothing that happens to a draft by the way makes one that may be in the file
// a draft like any other: not that its removal failed and it is put off, and not
// a hold.
func TestADraftPutOffAfterItWasWrittenIsNotMergedAgain(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		db := &stuck{DB: st}
		f := newFixture(t, db, Config{})
		p := f.page("N", threeParagraphs)
		f.stored(p, "", p.Rev, mine)
		f.other(p, byBo)
		db.on = true
		f.clk.t = f.clk.t.Add(time.Hour)
		if r := f.svc.Sweep(ctx); r.Failed != 1 {
			t.Fatalf("%+v", r)
		}
		f.other(p, byBo) // Bo takes the paragraph out
		db.on = false
		for range 3 {
			f.clk.t = f.clk.t.Add(time.Hour)
			f.svc.Sweep(ctx)
		}
		if got := f.body(p); got != byBo {
			t.Fatalf("the sweep made it %q", got)
		}
		if d := f.draft(p); d == nil || !d.Stale {
			t.Fatalf("shown as %+v", d)
		}
	})
}

// After a crash Bo takes the page back to exactly what the draft started from,
// and the author types on in the editor that is still open.
func TestTypingOnAfterACrashAsks(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		s := f.stored(p, "", p.Rev, mine)
		f.clk.t = f.clk.t.Add(3 * time.Minute)
		f.crashed()
		f.other(p, threeParagraphs)
		if s = f.stored(p, s.Version, p.Rev, typed); !s.Stale {
			t.Fatal("it counts as a draft on the file")
		}
		f.clk.t = f.clk.t.Add(time.Hour)
		f.svc.Sweep(ctx)
		var cf *Conflict
		if _, err := f.commit(p, s.Version); !errors.As(err, &cf) || cf.Draft == nil || !cf.Draft.Stale {
			t.Fatalf("committed: %v", err)
		}
		if got := f.body(p); got != threeParagraphs {
			t.Fatalf("the page is %q", got)
		}
	})
}

// When the text is still in the file, typing on is typing on after a commit:
// the store is told so and nothing is asked.
func TestTypingOnAfterACrashGoesOnFromTheFile(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		s := f.stored(p, "", p.Rev, mine)
		f.other(p, byBo)
		f.clk.t = f.clk.t.Add(3 * time.Minute)
		f.crashed()
		_, err := f.svc.Put(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version, p.Rev, p.Meta, typed)
		var cf *Conflict
		if !errors.As(err, &cf) || cf.Draft != nil || cf.Committed == nil || cf.Committed.Version != s.Version || !cf.Committed.Merged {
			t.Fatalf("%+v %v", cf, err)
		}
		f.goOn(p, cf.Committed.TextRev)
	})
}
