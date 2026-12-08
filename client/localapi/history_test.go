package localapi

import (
	"encoding/base64"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A history cursor the server did not hand out (garbage, or one of the form
// before the present one) is 400 invalid, never a 500 or another page.
func TestHistoryRefusesACursorItDidNotHandOut(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "One"}}, Body: "v1\n"})
	if err != nil {
		t.Fatal(err)
	}
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	base := "/api/spaces/default/pages/" + p.ID + "/history"
	if got, _, _ := get(t, l, base); got != 200 {
		t.Fatalf("history: %d", got)
	}
	old := base64.RawURLEncoding.EncodeToString([]byte("0123456789012345678901234567890123456789\nafter\n" + p.Path))
	forged := base64.RawURLEncoding.EncodeToString([]byte("h3\n\n0123456789012345678901234567890123456789\n0\n" + p.Path))
	for _, c := range []string{"garbage", "!!", old, forged} {
		if got, code, _ := get(t, l, base+"?cursor="+c); got != 400 || code != "invalid" {
			t.Errorf("cursor %q: %d %s", c, got, code)
		}
	}
}
