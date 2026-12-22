package localapi

import (
	"testing"
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A draft that is due goes into its page's file; in a space that may only be
// read it is kept as it is, until the space can be written again.
func TestTheEngineAppliesDueDrafts(t *testing.T) {
	t.Parallel()
	may := false
	l := local(t, LocalOptions{DraftIdle: time.Millisecond, DraftMax: time.Millisecond, DraftTick: time.Hour, MayWrite: func(id string) bool { return may && id == LocalSpaceID }})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Page"}}, Body: "old\n"})
	if err != nil {
		t.Fatal(err)
	}
	put := func(prev string) {
		t.Helper()
		if _, err := l.drafts.Put(t.Context(), sp, LocalSpaceID, LocalUserID, p.ID, prev, p.Rev, p.Meta, "typed\n"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(5 * time.Millisecond) // past DraftMax
	}
	put("")
	if r := l.drafts.Sweep(t.Context()); r.Denied != 1 || r.Applied != 0 {
		t.Fatalf("read-only: %+v", r)
	}
	d, err := l.drafts.Get(t.Context(), sp, LocalSpaceID, p.ID, LocalUserID, p.Rev)
	if err != nil || d == nil || d.Body != "typed\n" {
		t.Fatalf("the draft: %+v, %v", d, err)
	}
	may = true
	put(d.Version)
	if r := l.drafts.Sweep(t.Context()); r.Applied != 1 {
		t.Fatalf("writable: %+v", r)
	}
	if got, err := sp.Get(p.ID); err != nil || got.Body != "typed\n" {
		t.Fatalf("the page has %q, %v", got.Body, err)
	}
}
