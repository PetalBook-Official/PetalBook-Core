package drafts

import (
	"errors"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

const threeParagraphs = "One.\n\nTwo.\n\nThree.\n"

// other saves body as somebody else, on the file as it is.
func (f *fixture) other(p *space.Page, body string) *space.Page {
	f.t.Helper()
	cur, err := f.sp.Get(p.ID)
	if err != nil {
		f.t.Fatal(err)
	}
	q, err := f.sp.Save(space.Author{Name: "Bo", Email: "bo@example.test"}, p.ID, cur.Rev, cur.Meta, body)
	if err != nil {
		f.t.Fatal(err)
	}
	return q
}

func (f *fixture) stored(p *space.Page, prev, rev, body string) *Stored {
	f.t.Helper()
	st, err := f.svc.Put(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, prev, rev, page.Meta{{Key: "title", Value: p.Meta.String("title")}}, body)
	if err != nil {
		f.t.Fatal(err)
	}
	return st
}

// Someone saved another paragraph while a person types: nothing is asked, the
// draft is shown with both, and its commit has both. What was typed on the text
// that was sent goes the same way.
func TestADraftIsMergedWithWhatOthersSaved(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		if s := f.stored(p, "", p.Rev, "One.\n\nTwo.\n\nThree!\n"); s.Stale {
			t.Fatal("a draft on the file as it is counts as stale")
		}
		d, _ := f.svc.Get(ctx, f.sp, userstate.LocalSpaceID, p.ID, userstate.LocalUserID, p.Rev)
		b := f.other(p, "One, by Bo.\n\nTwo.\n\nThree.\n")
		s := f.stored(p, d.Version, p.Rev, "One.\n\nTwo.\n\nThree, by me.\n")
		if s.Stale || s.BaseRev != p.Rev {
			t.Fatalf("%+v", s)
		}
		both := "One, by Bo.\n\nTwo.\n\nThree, by me.\n"
		if d, err := f.svc.Get(ctx, f.sp, userstate.LocalSpaceID, p.ID, userstate.LocalUserID, b.Rev); err != nil ||
			d.Stale || !d.Merged || d.BaseRev != b.Rev || d.Body != both || d.Version != s.Version {
			t.Fatalf("%+v %v", d, err)
		}
		if m, err := f.svc.GetMany(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, map[string]string{p.ID: b.Rev}); err != nil || !m[p.ID].Stale || m[p.ID].Merged || m[p.ID].Body != "One.\n\nTwo.\n\nThree, by me.\n" {
			// (A list says what is stored: nothing is merged for it.)
			t.Fatalf("%+v %v", m, err)
		}
		c, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version)
		if err != nil || c.Body != both || !c.Merged || f.count() != 0 {
			t.Fatalf("%+v %v", c, err)
		}
		// Typed while the commit was out.
		s = f.stored(p, "", c.TextRev, "One.\n\nTwo, too.\n\nThree, by me.\n")
		if s.Stale {
			t.Fatal("text typed during a merged save is stale")
		}
		c, err = f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version)
		if err != nil || c.Body != "One, by Bo.\n\nTwo, too.\n\nThree, by me.\n" {
			t.Fatalf("%+v %v", c, err)
		}
	})
}

// Who was shown their draft merged types on that text, which no file has. When
// the draft was applied meanwhile, and the page saved once more, what they do to
// their own paragraph still counts, and what others took out stays out.
func TestTypingOnADraftShownMerged(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		f.stored(p, "", p.Rev, "One.\n\nTwo.\n\nThree.\n\nMine.\n")
		b := f.other(p, "One, by Bo.\n\nTwo.\n\nThree.\n")
		d, err := f.svc.Get(ctx, f.sp, userstate.LocalSpaceID, p.ID, userstate.LocalUserID, b.Rev)
		if err != nil || d.Body != "One, by Bo.\n\nTwo.\n\nThree.\n\nMine.\n" {
			t.Fatalf("%+v %v", d, err)
		}
		f.other(p, "Two.\n\nThree.\n")
		f.clk.t = f.clk.t.Add(time.Hour)
		if r := f.svc.Sweep(ctx); r.Applied != 1 {
			t.Fatalf("%+v", r)
		}
		s := f.stored(p, "", d.TextRev, "One, by Bo.\n\nTwo.\n\nThree.\n")
		c, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version)
		if err != nil || c.Body != "Two.\n\nThree.\n" {
			t.Fatalf("%+v %v", c, err)
		}
	})
}

// The same paragraph is for the person to see, as it always was.
func TestADraftOfTheSameParagraphIsStale(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		f.other(p, "One, by Bo.\n\nTwo.\n\nThree.\n")
		s := f.stored(p, "", p.Rev, "One, by me.\n\nTwo.\n\nThree.\n")
		if !s.Stale {
			t.Fatal("not stale")
		}
		var c *Conflict
		if _, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version); !errors.As(err, &c) ||
			!c.Draft.Stale || c.Draft.Body != "One, by me.\n\nTwo.\n\nThree.\n" || f.count() != 1 {
			t.Fatalf("%v", err)
		}
	})
}

// The server's own commit of a draft merges as well, and says so to the editor
// that finds its draft gone.
func TestTheSweepMergesADraft(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		s := f.stored(p, "", p.Rev, "One.\n\nTwo.\n\nThree, by me.\n")
		f.other(p, "One, by Bo.\n\nTwo.\n\nThree.\n")
		f.clk.t = f.clk.t.Add(time.Hour)
		if r := f.svc.Sweep(ctx); r.Applied != 1 || r.Held != 0 {
			t.Fatalf("%+v", r)
		}
		q, err := f.sp.Get(p.ID)
		if err != nil || q.Body != "One, by Bo.\n\nTwo.\n\nThree, by me.\n" {
			t.Fatalf("%+v %v", q, err)
		}
		c := f.svc.Committed(userstate.LocalSpaceID, p.ID, userstate.LocalUserID)
		if c == nil || c.Version != s.Version || !c.Merged || c.TextRev == c.Rev {
			t.Fatalf("%+v", c)
		}
	})
}
