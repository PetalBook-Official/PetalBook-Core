package phone

import (
	"errors"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"petalbook.app/core/client/copies"
)

// differs asks for the difference of one entry of the list.
func differs(t *testing.T, e *Engine, space, query string) (d copies.Difference) {
	t.Helper()
	if code := ask(t, e.Handle, "GET", "/api/copies/"+space+"/unsent/item?"+query, nil, &d); code != 200 {
		t.Fatalf("%s: %d", query, code)
	}
	return d
}

// Looking at a difference changes nothing: not the list and its mark, not the disk,
// and it is no agreement to have it deleted.
func TestTheDifferenceOfAnUnsentPage(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	w.sent.off.Store(true)
	w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), mine+"\n"))
	before, disk := w.unsent(t), w.disk(t)
	d := differs(t, w.e, w.bo.ID, "page="+w.page1())
	if d.Kind != copies.ItemChanged || d.Path != "One.md" || d.Server == nil || d.Server.Body == nil || d.Device == nil || d.Device.Body == nil ||
		*d.Device.Body != *d.Server.Body+mine+"\n" || d.Device.Meta.Title() != "One" {
		t.Fatalf("%+v %+v %+v", d, d.Server, d.Device)
	}
	if after := w.unsent(t); after.Seen != before.Seen || len(after.Items) != len(before.Items) || !maps.Equal(disk, w.disk(t)) {
		t.Errorf("%+v, was %+v", after, before)
	}
	if err := w.e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("not asked: %v", err)
	}
	of := "/api/copies/" + w.bo.ID + "/unsent/item"
	for _, q := range []string{"", "?page=", "?path=", "?page=" + w.page1() + "&path=One.md", "?page=a&page=b"} {
		w.refused(t, "GET", of+q, nil, 400, "invalid")
	}
	w.refused(t, "GET", of+"?path="+url.QueryEscape("Two.md"), nil, 404, "not_found")
	w.refused(t, "GET", of+"?path=One.md", nil, 404, "not_found") // a page is asked for by its id
	w.refused(t, "GET", "/api/copies/"+w.kim.ID+"/unsent/item?page="+w.page1(), nil, 404, "not_found")
	w.offline()
	differs(t, w.e, w.bo.ID, "page="+w.page1())
	w.sent.off.Store(true)
}

// What was agreed to before stays agreed to, and the sign-out goes on as it would.
func TestTheDifferenceLeavesAnAnswer(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	agree(t, e)
	differs(t, e, w.bo.ID, "page="+w.page)
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil && !errors.Is(err, ErrLeft) {
		t.Fatal(err)
	}
}

// Nor is it taken for an answer that the list could be read after all.
func TestTheDifferenceDoesNotEndUnknown(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	if code := ask(t, e.Handle, "POST", "/api/copies/"+w.bo.ID+"/unsent/seen", `{"unknown": true}`, nil); code != 200 {
		t.Fatal(code)
	}
	differs(t, e, w.bo.ID, "page="+w.page)
	if !e.copies.Agreed(t.Context(), w.bo.ID, "", errors.New("cannot be looked at")) {
		t.Error("the answer is gone")
	}
}

func TestTheDifferenceOfASpaceThatDoesNotOpen(t *testing.T) {
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("nothing keeps a folder from being written in")
	}
	t.Parallel()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	if err := e.mgr.Retire(t.Context(), w.bo.ID); err != nil {
		t.Fatal(err)
	}
	e.mgr.Restore(w.bo.ID)
	state := filepath.Join(e.root, "state", w.bo.ID)
	if err := os.Chmod(state, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(state, 0o700)
	if _, release, err := e.mgr.AcquireQuiet(t.Context(), w.bo.ID); err == nil {
		release()
		t.Skip("it opens")
	}
	d := differs(t, e, w.bo.ID, "page="+w.page)
	if d.Server == nil || d.Server.Body == nil || d.Device == nil || d.Device.Body == nil || *d.Device.Body != *d.Server.Body+mine+"\n" {
		t.Fatalf("%+v %+v", d.Server, d.Device)
	}
}
