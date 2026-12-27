package copies_test

import (
	"bytes"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// The server refuses the files of many pages, one after the other: no page gets
// there without its file, and the pages without one do.
func TestManyAddedFilesAreRefused(t *testing.T) {
	t.Parallel()
	for _, n := range []int{5, 8} {
		for _, size := range []int{100, 100 << 10} {
			for _, named := range []bool{true, false} {
				t.Run(fmt.Sprint(n, " files of ", size, " bytes, named ", named), func(t *testing.T) {
					t.Parallel()
					a := newAdder(t, false, size)
					rel := map[string]string{}
					for i := range n {
						a.data = append(bytes.Clone(a.data), byte(i))
						id := a.d.create(a.id, fmt.Sprintf("With %02d", i), "a picture\n")
						a.add(t, id)
						rel[id] = a.rel
					}
					a.make(3)
					a.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
						for _, f := range files {
							if strings.HasPrefix(f.Path, space.AssetsDir+"/") {
								fault := &copiestest.Fault{Status: 400, Code: "invalid"}
								if named {
									fault.Path = f.Path
								}
								return fault
							}
						}
						return nil
					})
					for range 3 {
						a.d.svc.SyncNow(t.Context(), a.id)
						a.later()
					}
					a.arrived(t, 3)
					list, err := filepath.Glob(filepath.Join(a.sp.Root, "With *.md"))
					if err != nil || len(list) != 0 {
						t.Errorf("the server has pages whose file it refused: %v, %v", list, err)
					}
					if s := a.d.status(a.id); s.Unsent != 2*n || len(s.Held) != 2*n {
						t.Errorf("%d not sent, %d held", s.Unsent, len(s.Held))
					}
				})
			}
		}
	}
}

// A page with more files than a change has, in a server that takes few: the files go
// first.
func TestAPageWithTooManyFilesForAChange(t *testing.T) {
	t.Parallel()
	a := newAdder(t, false, 100)
	var rels []string
	for i := range 6 {
		a.data = append(bytes.Clone(a.data), byte(i))
		a.add(t, a.page)
		rels = append(rels, a.rel)
	}
	a.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if len(files) > 2 {
			return &copiestest.Fault{Status: 413, Code: "change_too_large"}
		}
		if slices.ContainsFunc(files, func(s copiestest.Sent) bool { return s.Path == rels[5] }) {
			return &copiestest.Fault{Status: 400, Code: "invalid", Path: rels[5]}
		}
		return nil
	})
	a.d.svc.SyncNow(t.Context(), a.id)
	a.sp.Tip()
	if strings.Contains(bodyOf(t, a.sp.Sp(), a.page), rels[5]) {
		t.Error("the page names a file that is not there")
	}
	a.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if len(files) > 2 {
			return &copiestest.Fault{Status: 413, Code: "change_too_large"}
		}
		return nil
	})
	a.d.svc.SyncNow(t.Context(), a.id)
	a.there(t, a.page)
}

// A file whose bytes do not get through holds back nothing that is written later,
// here or by others, whatever is in the way; and it goes once they do. The same when
// an earlier run had written its change down.
func TestWhatIsWrittenAfterAFileThatDoesNotGetThrough(t *testing.T) {
	t.Parallel()
	for name, fault := range map[string]copiestest.Fault{
		"the line breaks":       {Drop: "before"},
		"the server is busy":    {Status: 503},
		"no room for the bytes": {Status: 507, Code: "staging_full"},
	} {
		for _, size := range []int{100, 3 << 20} {
			for _, noted := range []bool{false, true} {
				t.Run(fmt.Sprint(name, ", ", size, " bytes, noted before ", noted), func(t *testing.T) {
					t.Parallel()
					a := newAdder(t, false, size)
					a.add(t, a.page)
					if noted {
						a.d = a.d.killAt("send:noted", 1, func() { a.d.svc.SyncNow(t.Context(), a.id) })
						a.srv.DropStaged()
					}
					a.srv.Always(copiestest.Stage, fault)
					if err := a.d.svc.SyncNow(t.Context(), a.id); err == nil {
						t.Error("nothing is said of the file")
					}
					for i := range 3 {
						line := fmt.Sprintf("only text %d\n", i)
						mine := a.d.create(a.id, fmt.Sprint("Later ", i), line)
						theirs := create(t, a.sp.Sp(), fmt.Sprint("Theirs ", i), line)
						a.sp.Tip()
						a.d.pass(time.Minute + 10*time.Second)
						a.d.svc.Poll()
						a.d.pass(10 * time.Second)
						a.d.svc.Poll()
						a.sp.Tip()
						if got := bodyOf(t, a.sp.Sp(), mine); got != line {
							t.Errorf("%d: the server has %q; %+v", i, got, a.d.status(a.id))
						}
						if got := a.d.body(a.id, theirs); got != line {
							t.Errorf("%d: the device has %q", i, got)
						}
					}
					if got := bodyOf(t, a.sp.Sp(), a.page); strings.Contains(got, a.rel) {
						t.Errorf("the page names a file that is not there: %q", got)
					}
					// It is not tried every minute.
					a.srv.Reset()
					for range 60 {
						a.d.pass(time.Minute)
						a.d.svc.Poll()
					}
					if n := a.srv.Count(copiestest.Stage); n == 0 || n > 8 {
						t.Errorf("tried %d times in an hour", n)
					}
					a.srv.Always(copiestest.Stage, copiestest.Fault{})
					a.later()
					a.there(t, a.page)
				})
			}
		}
	}
}

// What is written while a large file is on its way does not wait for its end, and what
// others write comes meanwhile.
func TestWhatIsWrittenWhileAFileIsOnItsWay(t *testing.T) {
	t.Parallel()
	a := newAdder(t, false, 3<<20)
	a.add(t, a.page)
	a.srv.Next(copiestest.Stage, copiestest.Fault{Before: func() {
		theirs := create(t, a.sp.Sp(), "Theirs", "from the web\n")
		a.sp.Tip()
		mine := a.d.create(a.id, "Mine", "meanwhile\n")
		for end := time.Now().Add(20 * time.Second); ; time.Sleep(50 * time.Millisecond) {
			a.sp.Tip()
			_, err := a.sp.Sp().Get(mine)
			var came error
			a.d.in(a.id, func(sp *space.Space) { _, came = sp.Get(theirs) })
			if err == nil && came == nil {
				return
			} else if time.Now().After(end) {
				t.Errorf("the text waits for the file: %v, %v", err, came)
				return
			}
		}
	}})
	a.d.sync(a.id)
	a.there(t, a.page)
	if n := a.srv.Count(copiestest.Stage); n != 1 {
		t.Errorf("the bytes went %d times", n)
	}
}

// The same file added again to its page once the server has it leaves nothing in the
// folder of the space.
func TestAFileIsAddedAgainAfterItWasSent(t *testing.T) {
	t.Parallel()
	for _, separate := range []bool{false, true} {
		for _, size := range []int{100, 3 << 20} {
			t.Run(fmt.Sprint("apart ", separate, ", ", size, " bytes"), func(t *testing.T) {
				t.Parallel()
				a := newAdder(t, separate, size)
				a.add(t, a.page)
				a.d.sync(a.id)
				a.d.in(a.id, func(sp *space.Space) {
					if _, err := sp.PutAssetFrom(space.Author{}, a.page, "Photo.png", bytes.NewReader(a.data), 0, nil); err != nil {
						t.Fatal(err)
					}
				})
				a.shown(t)
				a.d.restart()
				a.d.sync(a.id)
				if left := a.folder(t); len(left) != 0 {
					t.Errorf("still in the folder of the space: %v", left)
				}
				a.there(t, a.page)
				a.shown(t)
			})
		}
	}
}

// A file that the server refuses goes out of the space once nothing shows it, and is
// kept beside it: not while a page, or a draft, names it.
func TestARefusedFileThatNothingShows(t *testing.T) {
	t.Parallel()
	for name, size := range map[string]int{"small": 100, "large": 3 << 20} {
		for _, how := range []string{"taken out", "page deleted"} {
			t.Run(name+", "+how, func(t *testing.T) {
				t.Parallel()
				a := newAdder(t, false, size)
				a.add(t, a.page)
				a.refuses(a.rel, copiestest.Fault{Status: 400, Code: "invalid", Path: a.rel})
				a.d.svc.SyncNow(t.Context(), a.id)
				if err := a.d.svc.LetRefusedGo(t.Context(), a.id); err != nil {
					t.Fatal(err)
				}
				a.shown(t)
				if s := a.d.status(a.id); s.Unsent != 2 {
					t.Fatalf("%+v", s)
				}
				if how == "taken out" {
					a.d.edit(a.id, a.page, func(string) string { return text })
				} else {
					a.d.in(a.id, func(sp *space.Space) {
						if err := sp.Delete(space.Author{}, a.page); err != nil {
							t.Fatal(err)
						}
					})
				}
				if err := a.d.svc.LetRefusedGo(t.Context(), a.id); err != nil {
					t.Fatal(err)
				}
				a.d.sync(a.id)
				if u, err := a.d.svc.Unsent(t.Context(), a.id); err != nil || len(u.Items) != 0 || u.Aside == 0 {
					t.Errorf("%+v, %v", u, err)
				}
				if left := a.folder(t); len(left) != 0 {
					t.Errorf("still in the folder of the space: %v", left)
				}
				if kept := a.aside(t); len(kept) != 1 || kept[0] != string(a.data) {
					t.Errorf("%d files are kept beside the space", len(kept))
				}
			})
		}
	}
}

// A file that the server refused and nothing shows takes no room for good.
func TestARefusedFileTakesNoRoomForGood(t *testing.T) {
	t.Parallel()
	a := newAdder(t, false, 3<<20)
	a.add(t, a.page)
	a.refuses(a.rel, copiestest.Fault{Status: 400, Code: "invalid", Path: a.rel})
	a.d.svc.SyncNow(t.Context(), a.id)
	a.sp.MaxFile = 2 << 30
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 1<<30, 0); !errors.Is(err, copies.ErrFilesFull) {
		t.Fatalf("%v", err)
	}
	a.d.edit(a.id, a.page, func(string) string { return text })
	// A window has a text that shows it, which is not here.
	if err := a.d.svc.LetRefusedGo(t.Context(), a.id, a.rel); err != nil {
		t.Fatal(err)
	}
	a.shown(t)
	if err := a.d.svc.LetRefusedGo(t.Context(), a.id); err != nil {
		t.Fatal(err)
	}
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 1<<30, 0); err != nil {
		t.Errorf("%v", err)
	}
}
