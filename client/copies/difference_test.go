package copies_test

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// writingKept is a phone's copy that can be written in, and of which nothing goes.
func writingKept(t *testing.T, n int, before ...func(*kept)) *kept {
	t.Helper()
	k := newKept(t, n, 100)
	k.d.writes = true
	k.d.restart()
	for _, f := range before {
		f(k)
	}
	k.keep(t)
	k.srv.Grant("bo", k.sp.ID, "readonly")
	return k
}

func (k *kept) differs(t *testing.T, pageID, path string) copies.Difference {
	t.Helper()
	d, err := k.d.svc.Difference(t.Context(), k.id, pageID, path)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func (k *kept) draftOf(t *testing.T, pageID, title, body string) {
	t.Helper()
	if _, err := userstate.PutDraft(t.Context(), k.d.state.Q(), userstate.Draft{SpaceID: k.id, PageID: pageID, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{"title":"` + title + `"}`, Body: body, Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
}

// told is what a side has: its path and its body, "-" for a side that is not there.
func told(s *copies.Side) string {
	switch {
	case s == nil:
		return "-"
	case s.Why != "":
		return s.Path + " why " + s.Why
	case s.Body == nil || s.Meta == nil:
		return s.Path + " no text"
	}
	draft := ""
	if s.Draft {
		draft = " draft"
	}
	return s.Path + " " + s.Meta.Title() + ": " + *s.Body + draft
}

func sides(t *testing.T, d copies.Difference, kind, server, device string) {
	t.Helper()
	if d.Kind != kind || told(d.Server) != server || told(d.Device) != device {
		t.Errorf("%s %q %q, not %s %q %q", d.Kind, told(d.Server), told(d.Device), kind, server, device)
	}
}

func (k *kept) serverBody(t *testing.T, pageID string) (body string) {
	t.Helper()
	k.d.in(k.id, func(sp *space.Space) { body = bodyOf(t, sp, pageID) })
	return body
}

// Both versions of each kind of thing that is not sent are told, also after a start,
// when the space is looked at on the disk.
func TestTheDifferenceOfWhatIsNotSent(t *testing.T) {
	t.Parallel()
	k := writingKept(t, 6)
	was := k.serverBody(t, k.pages[0])
	bodies := []string{was, k.serverBody(t, k.pages[1]), k.serverBody(t, k.pages[2]), k.serverBody(t, k.pages[3]), k.serverBody(t, k.pages[4]), k.serverBody(t, k.pages[5])}
	var made string
	k.d.in(k.id, func(sp *space.Space) {
		made = create(t, sp, "Made here", "here\n")
		edit(t, sp, k.pages[0], add("more\n"))
		edit(t, sp, k.pages[1], add("more\n"))
		if _, err := sp.Move(space.Author{}, k.pages[1], "Else"); err != nil {
			t.Fatal(err)
		}
		if err := sp.Delete(space.Author{}, k.pages[2]); err != nil {
			t.Fatal(err)
		}
		if _, err := sp.Move(space.Author{}, k.pages[3], "Else"); err != nil {
			t.Fatal(err)
		}
		edit(t, sp, k.pages[5], add("more\n"))
	})
	k.draftOf(t, k.pages[4], "Drafted", "only a draft\n")
	k.draftOf(t, k.pages[5], "Newer", "a draft on top\n")
	k.draftOf(t, "01JD3K8Q83", "Nowhere", "of no page\n")
	check := func() {
		t.Helper()
		page := func(i int) string { return "Page 000" + string(rune('0'+i)) + ".md" }
		title := func(i int) string { return " Page 000" + string(rune('0'+i)) + ": " }
		sides(t, k.differs(t, k.pages[0], ""), copies.ItemChanged, page(0)+title(0)+bodies[0], page(0)+title(0)+bodies[0]+"more\n")
		d := k.differs(t, k.pages[1], "")
		sides(t, d, copies.ItemMoved, page(1)+title(1)+bodies[1], "Else/"+page(1)+title(1)+bodies[1]+"more\n")
		if d.Path != "Else/"+page(1) || d.From != page(1) || d.Device.Size <= d.Server.Size || d.Server.Size == 0 {
			t.Errorf("%+v %+v %+v", d, d.Server, d.Device)
		}
		sides(t, k.differs(t, k.pages[2], ""), copies.ItemDeleted, page(2)+title(2)+bodies[2], "-")
		sides(t, k.differs(t, k.pages[3], ""), copies.ItemMoved, page(3)+title(3)+bodies[3], "Else/"+page(3)+title(3)+bodies[3])
		d = k.differs(t, k.pages[4], "")
		sides(t, d, copies.ItemDraft, page(4)+title(4)+bodies[4], page(4)+" Drafted: only a draft\n draft")
		if d.Path != "" || d.From != "" {
			t.Errorf("%+v", d)
		}
		sides(t, k.differs(t, k.pages[5], ""), copies.ItemChanged, page(5)+title(5)+bodies[5], page(5)+" Newer: a draft on top\n draft")
		sides(t, k.differs(t, made, ""), copies.ItemNew, "-", "Made here.md Made here: here\n")
		sides(t, k.differs(t, "01JD3K8Q83", ""), copies.ItemDraft, "-", " Nowhere: of no page\n draft")
	}
	check()
	k.d.restart() // without the space being open
	if _, release, ok := k.d.mgr.AcquireOpen(k.id); ok {
		release()
		t.Fatal("it is open")
	}
	k.srv.CloseClientConnections()
	k.srv.Close() // and without a network
	check()
}

// What has no text to give says why, and what is no page has no text at all.
func TestTheDifferenceWithoutAText(t *testing.T) {
	t.Parallel()
	odd := "01JD3K8Q85" // the server has a text that is none
	k := writingKept(t, 3, func(k *kept) {
		k.outside(t, func(root string) {
			write(t, filepath.Join(root, "Odd.md"), "---\nid: "+odd+"\ntitle: Odd\n---\nbytes \xff\n")
		})
	})
	var big, gone string
	long := strings.Repeat(strings.Repeat("x", 99)+"\n", (2<<20)/100+1)
	k.d.in(k.id, func(sp *space.Space) {
		big = create(t, sp, "Big", long)
		gone = create(t, sp, "Gone", "lost\n")
		if err := sp.Delete(space.Author{}, odd); err != nil {
			t.Fatal(err)
		}
		if _, err := sp.PutAsset(space.Author{}, k.pages[0], "Photo.png", []byte("a picture")); err != nil {
			t.Fatal(err)
		}
	})
	// Without its record and its file a text is nowhere: who asks for a large one has
	// not read it.
	for id, name := range map[string]string{big: "Big.md", gone: "Gone.md"} {
		if err := errors.Join(os.Remove(filepath.Join(k.d.dir, "unsent", k.id, id+".unsent")), os.Remove(filepath.Join(k.d.dir, "spaces", k.id, name))); err != nil {
			t.Fatal(err)
		}
	}
	sides(t, k.differs(t, big, ""), copies.ItemNew, "-", "Big.md why too_large")
	sides(t, k.differs(t, gone, ""), copies.ItemNew, "-", "Gone.md why missing")
	sides(t, k.differs(t, odd, ""), copies.ItemDeleted, "Odd.md why not_text", "-")
	k.draftOf(t, k.pages[1], "Big draft", long)
	if d := k.differs(t, k.pages[1], ""); d.Device.Why != copies.WhyTooLarge || !d.Device.Draft || d.Server.Body == nil {
		t.Errorf("%+v %+v", d.Server, d.Device)
	}
	u, err := k.d.svc.Unsent(t.Context(), k.id)
	if err != nil {
		t.Fatal(err)
	}
	asset := ""
	for _, it := range u.Items {
		if it.Page == "" {
			asset = it.Path
		}
	}
	d := k.differs(t, "", asset)
	sides(t, d, copies.ItemNew, "-", asset+" no text")
	if d.Device.Size != 9 || d.Device.Why != "" {
		t.Errorf("%+v", d.Device)
	}
	for _, q := range [][2]string{{k.pages[2], ""}, {"01JD3K8Q99", ""}, {"", "Page 0002.md"}, {"", "Big.md"}, {"", "nothing"}} {
		if _, err := k.d.svc.Difference(t.Context(), k.id, q[0], q[1]); !errors.Is(err, copies.ErrNotUnsent) {
			t.Errorf("%q: %v", q, err)
		}
	}
	if _, err := k.d.svc.Difference(t.Context(), "0000000000", k.pages[0], ""); !errors.Is(err, copies.ErrNoCopy) {
		t.Error(err)
	}
}

// Of a record that cannot be read the device's side is missing, and the server's is
// the page as the database has it.
func TestTheDifferenceOfAnUnreadableRecord(t *testing.T) {
	t.Parallel()
	k := writingKept(t, 1)
	k.d.in(k.id, func(sp *space.Space) { edit(t, sp, k.pages[0], add("more\n")) })
	k.d.close()
	write(t, filepath.Join(k.d.dir, "unsent", k.id, k.pages[0]+".unsent"), "damaged")
	k.d.open()
	d := k.differs(t, k.pages[0], "")
	if d.Kind != copies.ItemUnreadable || told(d.Device) != " why missing" || d.Server == nil {
		t.Errorf("%s %q %q", d.Kind, told(d.Server), told(d.Device))
	}
}

// One that a later version of the app wrote is told from one that is damaged.
func TestTheDifferenceOfARecordOfANewerVersion(t *testing.T) {
	t.Parallel()
	k := writingKept(t, 1)
	k.d.in(k.id, func(sp *space.Space) { edit(t, sp, k.pages[0], add("more\n")) })
	k.d.close()
	file := filepath.Join(k.d.dir, "unsent", k.id, k.pages[0]+".unsent")
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	magic, rest, _ := strings.Cut(string(data), " 1 ")
	write(t, file, magic+" 99 "+rest)
	k.d.open()
	d := k.differs(t, k.pages[0], "")
	if d.Kind != copies.ItemNewer || told(d.Device) != " why missing" || d.Server == nil {
		t.Errorf("%s %q %q", d.Kind, told(d.Server), told(d.Device))
	}
}

// What was sent meanwhile is not there to be asked about.
func TestTheDifferenceOfWhatWasSent(t *testing.T) {
	t.Parallel()
	k := writingKept(t, 1)
	k.d.in(k.id, func(sp *space.Space) { edit(t, sp, k.pages[0], add("more\n")) })
	k.differs(t, k.pages[0], "")
	k.srv.Grant("bo", k.sp.ID, "ok")
	k.d.sync(k.id)
	if _, err := k.d.svc.Difference(t.Context(), k.id, k.pages[0], ""); !errors.Is(err, copies.ErrNotUnsent) {
		t.Fatal(err)
	}
}
