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
		if err != nil || len(m) != 1 || len(m["change-1"]) != 1 {
			t.Fatal(m, err)
		}
		if w := m["change-1"][0]; string(w.Text) != pageText(idA, "Alder", "mine\n") || w.Page != idA || w.Base != has("", seeds["Alder.md"]).Blob || w.Commit != commit(1) {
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
func TestAChangeOnItsWayThatCannotBeRead(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := copied(t)
	edited(t, d)
	if err := d.st.Send(ctx, "change-1", []string{"Alder.md"}); err != nil {
		t.Fatal(err)
	}
	d.close()
	file := filepath.Join(d.dir, "unsent", "change-1"+wayExt)
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(strings.Replace(string(data), "mine", "nine", 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	d.open()
	mustUpdate(t, d, idA, "alder\n")
	d.close()
	d.open()
	if got := d.unsent(); got != "Alder.md" {
		t.Fatalf("not sent: %q", got)
	}
	if err := d.st.Settled(ctx, "change-1"); err != nil {
		t.Fatal(err)
	}
	if got := d.unsent(); got != "" {
		t.Fatalf("not sent: %q", got)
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
