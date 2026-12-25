package filestore

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The record of a page stays while a change that names it has no answer, also
// when the edit was undone: at once, at a start, and when something is put right.
// The text that was sent can be sent again the same.
func TestTheRecordOfAChangeOnItsWayStays(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := copied(t)
	edited(t, d)
	mustUpdate(t, d, idB, "mine too\n")
	if err := d.st.Send(ctx, "change-1", []string{"Alder.md"}); err != nil {
		t.Fatal(err)
	}
	if err := d.st.Send(ctx, "change-2", []string{"Alder.md", "Birch.md"}); !errors.Is(err, ErrOnItsWay) {
		t.Fatal(err)
	}
	if err := d.st.Send(ctx, "change-2", []string{"Wood/Cedar.md"}); err == nil {
		t.Fatal("a page with nothing unsent was sent")
	}
	mustUpdate(t, d, idA, "alder\n")
	mustUpdate(t, d, idB, "birch\n")
	d.receive(commit(2), commit(1), has("Alder.md", pageText(idA, "Alder", "of the server\n")))
	for range 3 {
		d.takeIn()
		d.is(seeds)
		if got := d.unsent(); got != "Alder.md" {
			t.Fatalf("not sent: %q", got)
		}
		if got := d.waiting(); got != "Alder.md" {
			t.Fatalf("waiting: %q", got)
		}
		m, err := d.st.Sent(ctx)
		if err != nil || len(m) != 1 || m[0].ID != "change-1" || m[0].Damaged || len(m[0].Pages) != 1 {
			t.Fatal(m, err)
		}
		if w := m[0].Pages[0]; string(w.Text) != pageText(idA, "Alder", "mine\n") || w.Page != idA || w.Base != has("", seeds["Alder.md"]).Blob || w.Commit != commit(1) {
			t.Fatalf("%+v", w)
		}
		d.close()
		d.open()
	}
	if err := d.st.Settled(ctx, "change-1"); err != nil {
		t.Fatal(err)
	}
	if got := d.unsent(); got != "" {
		t.Fatalf("not sent: %q", got)
	}
	d.takeIn()
	d.is(with(seeds, "Alder.md", pageText(idA, "Alder", "of the server\n")))
}

// One that cannot be read may name any page: no record goes until it is settled.
// It is listed, with the pages it still tells of, and others can be sent.
func TestAChangeOnItsWayThatCannotBeRead(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for _, all := range []bool{false, true} {
		d := copied(t)
		edited(t, d)
		mustUpdate(t, d, idB, "mine too\n")
		if err := d.st.Send(ctx, "change-1", []string{"Alder.md"}); err != nil {
			t.Fatal(err)
		}
		d.close()
		file := filepath.Join(d.dir, "unsent", "change-1"+wayExt)
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		bad := []byte(strings.Replace(string(data), "mine", "nine", 1))
		if all {
			bad = make([]byte, len(data))
		}
		if err := os.WriteFile(file, bad, 0o600); err != nil {
			t.Fatal(err)
		}
		d.open()
		m, err := d.st.Sent(ctx)
		if err != nil || len(m) != 1 || m[0].ID != "change-1" || !m[0].Damaged {
			t.Fatal(m, err)
		}
		if !all {
			if len(m[0].Pages) != 1 || m[0].Pages[0].Page != idA {
				t.Fatalf("%+v", m[0])
			}
			if err := d.st.Send(ctx, "change-2", []string{"Alder.md"}); !errors.Is(err, ErrOnItsWay) {
				t.Fatal(err)
			}
		}
		if err := d.st.Send(ctx, "change-1", []string{"Birch.md"}); !errors.Is(err, ErrOnItsWay) {
			t.Fatal(err)
		}
		if err := d.st.Send(ctx, "change-2", []string{"Birch.md"}); err != nil {
			t.Fatal(err)
		}
		if m, err := d.st.Sent(ctx); err != nil || len(m) != 2 || m[1].Damaged || m[1].Pages[0].Page != idB {
			t.Fatal(m, err)
		}
		if err := d.st.Settled(ctx, "change-2"); err != nil {
			t.Fatal(err)
		}
		mustUpdate(t, d, idA, "alder\n")
		mustUpdate(t, d, idB, "birch\n")
		d.close()
		d.open()
		if got := d.unsent(); got != "Alder.md Birch.md" {
			t.Fatalf("not sent: %q", got)
		}
		if err := d.st.Settled(ctx, "change-1"); err != nil {
			t.Fatal(err)
		}
		if got := d.unsent(); got != "" {
			t.Fatalf("not sent: %q", got)
		}
		d.close()
	}
}

// A stop while a change is written down, or settled, leaves it whole or not at
// all, and its records with it.
func TestAStopWhileAChangeIsSent(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	ctx := context.Background()
	d := copied(t)
	edited(t, d)
	r := d.record()
	if err := d.st.Send(ctx, "change-1", []string{"Alder.md"}); err != nil {
		t.Fatal(err)
	}
	d.step("may go")
	if err := update(d, idA, body("alder\n")); err != nil {
		t.Fatal(err)
	}
	d.step("undone")
	if err := d.st.Settled(ctx, "change-1"); err != nil {
		t.Fatal(err)
	}
	d.step("over")
	at := ""
	for _, s := range r.end() {
		switch s.name {
		case "may go", "undone", "change settled", "over":
			at = s.name
		}
		for _, c := range s.files.cuts(false) {
			k := c.put(t, filepath.Join(t.TempDir(), "d")).open()
			m, err := k.st.Sent(ctx)
			if err != nil {
				t.Fatalf("%s, %s: %v", s.name, c.what, err)
			}
			unsent := k.unsent()
			switch {
			case len(m) == 1 && unsent != "Alder.md":
				t.Errorf("%s, %s: the change is on its way and its page is not unsent", s.name, c.what)
			case at == "may go" && len(m) != 1:
				t.Errorf("%s, %s: the change is not known", s.name, c.what)
			case at == "over" && (len(m) > 0 || unsent != "" && !c.noDB):
				t.Errorf("%s, %s: %v, %q", s.name, c.what, m, unsent)
			}
			k.close()
		}
	}
}

// What was left is told by the names of files, whether the store is open or not,
// and is told of no store that has nothing.
func TestWhatIsLeftIsToldWithoutOpening(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := copied(t)
	left := func(unsent, sent bool) {
		t.Helper()
		for _, st := range []*Store{d.st, New(Options{Unsent: d.st.opt.Unsent, Look: true})} {
			if u, s, err := st.Left(); u != unsent || s != sent || err != nil {
				t.Fatalf("%v %v %v", u, s, err)
			}
		}
	}
	left(false, false)
	edited(t, d)
	left(true, false)
	if err := d.st.Send(ctx, "change-1", []string{"Alder.md"}); err != nil {
		t.Fatal(err)
	}
	left(true, true)
	if u, s, err := New(Options{Unsent: filepath.Join(t.TempDir(), "none"), Look: true}).Left(); u || s || err != nil {
		t.Fatal(u, s, err)
	}
}
