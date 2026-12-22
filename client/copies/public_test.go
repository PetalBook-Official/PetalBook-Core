package copies_test

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// Two devices that keep a server's space changed one public page: after the
// syncs it is public everywhere at its address, and the conflict copy nowhere.
func TestAConflictCopyFromADeviceIsNotPublic(t *testing.T) {
	t.Parallel()
	var id string
	slug := "hello"
	p := newPair(t, func(sp *space.Space) {
		id = create(t, sp, "Page", text)
		if _, err := sp.SetPublic(space.Author{}, id, true, &slug); err != nil {
			t.Fatal(err)
		}
	})
	p.a.edit(p.ia, id, func(b string) string { return strings.Replace(b, "second line", "second by a", 1) })
	p.b.edit(p.ib, id, func(b string) string { return strings.Replace(b, "second line", "second by b", 1) })
	p.settle(t)
	copies := 0
	for name, root := range map[string]string{"server": p.sp.Root, "a": p.a.svc.Root(p.ia), "b": p.b.svc.Root(p.ib)} {
		for at, content := range files(t, root) {
			if !strings.HasSuffix(at, ".md") {
				continue
			}
			m := page.Parse([]byte(content)).Meta()
			on, _ := space.Public(m)
			if m.String(page.ConflictOfKey) != "" {
				copies++
				if on || m.String("slug") != "" {
					t.Errorf("%s: %s is\n%s", name, at, content)
				}
			} else if !on || m.String("slug") != slug {
				t.Errorf("%s: %s is\n%s", name, at, content)
			}
		}
	}
	if copies != 3 {
		t.Errorf("%d conflict copies in three places", copies)
	}
}

// A draft that is exported is a page beside the one it is a draft of. That page
// keeps its state; the draft is not public.
func TestAnExportedDraftIsNotPublic(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	slug := "hello"
	if _, err := o.sp.Sp().SetPublic(space.Author{}, o.page, true, &slug); err != nil {
		t.Fatal(err)
	}
	o.d.sync(o.id)
	o.d.edit(o.id, o.page, add("only here\n"))
	if _, err := userstate.PutDraft(t.Context(), o.d.state.Q(), userstate.Draft{SpaceID: o.id, PageID: o.page, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{"id":"` + o.page + `","title":"Page","tags":["x"],"publish":true,"slug":"hello"}`, Body: "a draft\n", Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
	to := filepath.Join(t.TempDir(), "export")
	if err := o.d.svc.ExportUnsent(t.Context(), o.id, to); err != nil {
		t.Fatal(err)
	}
	got := files(t, to)
	d := page.Parse([]byte(got["Page (draft).md"]))
	m := d.Meta()
	if len(m) != 3 || m.ID() == "" || m.ID() == o.page || m.Title() != "Page" || m.Index("tags") < 0 || d.Body != "a draft\n" {
		t.Errorf("the draft is\n%s", got["Page (draft).md"])
	}
	if on, s := space.Public(page.Parse([]byte(got["Page.md"])).Meta()); !on || s != slug {
		t.Errorf("the page is\n%s", got["Page.md"])
	}
}
