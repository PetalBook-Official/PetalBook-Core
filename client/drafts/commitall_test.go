package drafts

import (
	"errors"
	"testing"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// All drafts of a person become files at once, due or not. One that cannot stays
// with its text, is named, and keeps no other.
func TestCommitAll(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		a, b, c := f.page("A", "a\n"), f.page("B", "b\n"), f.page("C", "c\n")
		for _, p := range []*space.Page{a, b, c} {
			f.put(p, p.Rev, p.Body+"typed\n")
		}
		if _, err := f.sp.Save(space.Author{}, b.ID, b.Rev, page.Meta{{Key: "title", Value: "B"}}, "another line\n"); err != nil {
			t.Fatal(err)
		}
		err := f.svc.CommitAll(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID)
		var no *Conflict
		if !errors.As(err, &no) {
			t.Errorf("%v", err)
		}
		for p, want := range map[*space.Page]string{a: "a\ntyped\n", b: "another line\n", c: "c\ntyped\n"} {
			if now, err := f.sp.Get(p.ID); err != nil || now.Body != want {
				t.Errorf("%+v %v, not %q", now, err, want)
			}
		}
		if d, err := userstate.GetDraft(ctx, f.st.Q(), userstate.LocalSpaceID, b.ID, userstate.LocalUserID); err != nil || d.Body != "b\ntyped\n" || f.count() != 1 {
			t.Errorf("the draft that could not be: %+v %v, of %d", d, err, f.count())
		}
	})
}
