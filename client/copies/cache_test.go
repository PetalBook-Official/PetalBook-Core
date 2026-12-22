package copies_test

import (
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// apart is a copy of a space that keeps its attachments outside its repository:
// a page with n of them, 1000 bytes each.
func apart(t *testing.T, n int) (o *solo, rels []string) {
	t.Helper()
	o = &solo{srv: copiestest.New(t)}
	o.sp = o.srv.AddSpace("SPACE00001", "Work", "bo", true)
	body := text
	for i := range n {
		rel := fmt.Sprintf("PAGE/f%02d.bin", i)
		o.sp.PutAsset(rel, content(i))
		rels = append(rels, "assets/"+rel)
		body += fmt.Sprintf("![f%d](/assets/%s)\n", i, rel)
	}
	o.page = create(t, o.sp.Sp(), "Page", body)
	o.d, o.tok = newDevice(t), o.srv.Token("bo")
	o.id = o.d.keep(o.srv, o.tok, o.sp.ID)
	return o, rels
}

func content(i int) string { return strings.Repeat(fmt.Sprintf("%04d", i), 250) }

func read(t *testing.T, sp *space.Space, rel string) (string, error) {
	t.Helper()
	f, _, _, err := sp.OpenFileTag(t.Context(), rel)
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	return string(b), err
}

func (o *solo) missing(t *testing.T) (n int) {
	t.Helper()
	o.d.in(o.id, func(sp *space.Space) {
		m, err := sp.CheckCounts()
		if err != nil {
			t.Fatal(err)
		}
		n = m["missing_asset"]
	})
	return n
}

// Attachments come when somebody looks at them, many in one request, and stay.
func TestAttachmentsOnDemand(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 30)
	acc := o.d.svc.Accounts()[0].ID
	if b, _ := o.d.svc.Cached(acc); b != 0 || o.srv.Count(copiestest.Files) != 0 {
		t.Error("they came with the copy")
	}
	if n := o.missing(t); n != 0 {
		t.Errorf("%d are said to be missing, and are only not here", n)
	}
	o.d.in(o.id, func(sp *space.Space) {
		o.srv.Next(copiestest.Files, copiestest.Fault{Drop: "before"})
		var nc *space.NotCachedError
		if _, err := read(t, sp, rels[0]); !errors.As(err, &nc) {
			t.Errorf("offline: %v", err)
		}
		o.srv.Reset()
		var wg sync.WaitGroup
		for i, rel := range rels {
			wg.Go(func() {
				if b, err := read(t, sp, rel); err != nil || b != content(i) {
					t.Errorf("%s: %d bytes, %v", rel, len(b), err)
				}
			})
		}
		wg.Wait()
		if n := o.srv.Count(copiestest.Files); n > 15 {
			t.Errorf("%d requests for %d files at once", n, len(rels))
		}
		o.srv.Reset()
		if b, err := read(t, sp, rels[3]); err != nil || b != content(3) || o.srv.Count("") != 0 {
			t.Errorf("again: %d bytes, %v, %d requests", len(b), err, o.srv.Count(""))
		}
		// One the server does not have.
		if _, err := read(t, sp, "assets/PAGE/none.bin"); !errors.Is(err, space.ErrNotFound) {
			t.Errorf("one that is not there: %v", err)
		}
	})
	o.d.restart()
	o.srv.Reset()
	o.d.in(o.id, func(sp *space.Space) {
		if b, err := read(t, sp, rels[7]); err != nil || b != content(7) || o.srv.Count("") != 0 {
			t.Errorf("after a restart: %d bytes, %v", len(b), err)
		}
	})
	if n := o.missing(t); n != 0 {
		t.Errorf("%d are said to be missing after a restart", n)
	}
}

// Too many of them, the ones nobody looked at for the longest go, and are had
// again when they are asked for.
func TestAttachmentsAreLimited(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 20)
	acc := o.d.svc.Accounts()[0].ID
	o.d.svc.SetCacheLimit(10_000)
	o.d.in(o.id, func(sp *space.Space) {
		for i, rel := range rels {
			o.d.pass(1e9)
			if _, err := read(t, sp, rel); err != nil {
				t.Fatal(err)
			}
			o.d.pass(1e9)
			if _, err := read(t, sp, rels[0]); err != nil {
				t.Fatal(err)
			}
			if b, n := o.d.svc.Cached(acc); b > 10_000 || int64(n)*1000 != b {
				t.Fatalf("after %d: %d bytes in %d files", i, b, n)
			}
		}
		o.srv.Reset()
		for i, want := range map[int]int{0: 0, 19: 0, 1: 1} {
			o.srv.Reset()
			if b, err := read(t, sp, rels[i]); err != nil || b != content(i) || o.srv.Count(copiestest.Files) != want {
				t.Errorf("%d: %d bytes, %v, %d requests", i, len(b), err, o.srv.Count(copiestest.Files))
			}
		}
	})
}

// What is attached here is a file of the copy until the server has it, however
// full the cache; then the server keeps it, and it can still be read here.
func TestAttachmentsAreSent(t *testing.T) {
	t.Parallel()
	for name, limit := range map[string]int64{"kept": 1 << 20, "no room for it": 100} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o, rels := apart(t, 2)
			o.d.svc.SetCacheLimit(limit)
			var rel string
			o.d.in(o.id, func(sp *space.Space) {
				rel = attach(t, sp, o.page, "new.bin", 3000)
				edit(t, sp, o.page, add("![new](/"+rel+")\n"))
				for _, r := range rels {
					read(t, sp, r)
				}
				if b, err := read(t, sp, rel); err != nil || len(b) != 3000 {
					t.Errorf("before it is sent: %d bytes, %v", len(b), err)
				}
			})
			o.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "after"})
			if err := o.d.svc.SyncNow(t.Context(), o.id); err == nil {
				t.Error("no error")
			}
			if len(files(t, o.d.svc.Root(o.id))[rel]) != 3000 {
				t.Fatal("it left before the server was known to have it")
			}
			o.d.pass(1e13)
			o.d.sync(o.id)
			if got := o.sp.Assets()[strings.TrimPrefix(rel, "assets/")]; len(got) != 3000 {
				t.Errorf("the server has %d bytes", len(got))
			}
			o.d.same(o.id, o.sp)
			o.d.in(o.id, func(sp *space.Space) {
				o.srv.Reset()
				b, err := read(t, sp, rel)
				if n := o.srv.Count(copiestest.Files); limit > 3000 && (err != nil || len(b) != 3000 || n != 0) {
					t.Errorf("after: %d bytes, %v, %d requests", len(b), err, n)
				}
			})
			if s := o.d.status(o.id); s.Unsent != 0 || len(s.Held) != 0 {
				t.Errorf("%+v", s)
			}
			if n := o.missing(t); n != 0 {
				t.Errorf("%d are said to be missing", n)
			}
		})
	}
}
