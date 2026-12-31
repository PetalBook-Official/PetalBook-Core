package space

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/engine/page"
)

// A page stays when the same change deletes a file without saying which page it
// was, and the page ends up in that very file: two files had its id, or the
// device names one page twice.
func TestApplyADeletionDoesNotTakeAPageTheChangeKeeps(t *testing.T) {
	t.Parallel()
	const id = "AAAAAAAAA1"
	text := titled(id, "Alpha", lines)
	holds := func(t *testing.T, s *Space, res *ApplyResult, want string) {
		t.Helper()
		found, line := false, false
		for _, c := range files(t, s) {
			found = found || page.Parse([]byte(c)).Meta().ID() == id
			line = line || strings.Contains(c, want)
		}
		if !found || !line {
			t.Errorf("the page is gone: %q", files(t, s))
		}
		if i := slices.IndexFunc(res.Files, func(f AppliedFile) bool { return f.Page == id }); res.Files[i].Deleted {
			t.Errorf("said to be deleted: %+v", res.Files)
		}
	}
	t.Run("a copy made by hand", func(t *testing.T) {
		t.Parallel()
		s := open(t)
		writeRaw(t, s, "Alpha.md", text)
		writeRaw(t, s, "Beta.md", text)
		commitRaw(t, s, "two files, one id")
		alpha, beta := fromCommit(t, s, "Alpha.md"), fromCommit(t, s, "Beta.md")
		git(t, s.Root(), "rm", "-q", "Alpha.md")
		commitRaw(t, s, "others delete one")
		res := apply(t, s, "chg-1", ApplyFile{Page: id, Path: "Sub/Alpha.md", Base: alpha}, ApplyFile{Delete: true, Base: beta})
		holds(t, s, res, "three")
	})
	for what, now := range map[string]string{"the same text": text, "another text": text + "more\n"} {
		for _, first := range []bool{false, true} {
			t.Run(fmt.Sprintf("one page twice, %s, %v", what, first), func(t *testing.T) {
				t.Parallel()
				s := open(t)
				writeRaw(t, s, "Alpha.md", text)
				commitRaw(t, s, "a page")
				s.resyncNow() // the index knows it
				fs := []ApplyFile{putPage(id, "Sub/Alpha.md", now, nil), {Delete: true, Base: fromCommit(t, s, "Alpha.md")}}
				if first {
					slices.Reverse(fs)
				}
				res := apply(t, s, "chg-1", fs...)
				holds(t, s, res, now[len(now)-8:])
			})
		}
	}
}

// history gives a space n commits to its page, fast, and returns them, the
// oldest first.
func history(t *testing.T, s *Space, n int, text func(i int) string) []string {
	t.Helper()
	var in strings.Builder
	head := headOf(t, s)
	for i := range n {
		fmt.Fprintf(&in, "commit refs/heads/main\ncommitter x <x@example.test> %d +0000\ndata 1\nc\n", 1700000000+i)
		if i == 0 {
			fmt.Fprintf(&in, "from %s\n", head)
		}
		d := text(i)
		fmt.Fprintf(&in, "M 100644 inline P.md\ndata %d\n%s\n", len(d), d)
	}
	gitIn(t, s.Root(), in.String(), "fast-import", "--quiet", "--force")
	git(t, s.Root(), "reset", "-q", "--hard")
	return strings.Fields(git(t, s.Root(), "rev-list", "--reverse", head+"..HEAD"))
}

// However many commits, bases and changes a request names, it starts a few git
// processes and no more.
func TestARequestStartsAFewGitProcesses(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "First"), "x\n")
	flushedAt(t, s)
	const n, id, most = 60, "AAAAAAAAA1", 45
	at := history(t, s, n, func(i int) string { return titled(id, "P", fmt.Sprintf("%sv%d\n", lines, i)) })
	count := func(what string, do func()) {
		t.Helper()
		var mu sync.Mutex
		subs := map[string]int{}
		all := 0
		s.cm.git.setBefore(func(args []string) { mu.Lock(); defer mu.Unlock(); subs[args[0]]++; all++ })
		do()
		s.cm.git.setBefore(nil)
		if all > most {
			t.Errorf("%s starts git %d times: %v", what, all, subs)
		}
	}
	lost := func(i int) string { return fmt.Sprintf("%040x", i+1) }
	count("asking about commits", func() {
		req := ChangesRequest{Since: headOf(t, s)}
		for i, c := range at {
			req.Ask = append(req.Ask, c, lost(i))
		}
		if a := changesOf(t, s, req); !slices.Equal(a.start.Asked, at) {
			t.Errorf("%d of %d", len(a.start.Asked), len(at))
		}
	})
	pages := func(base func(i int) *ApplyBase) (fs []ApplyFile) {
		for i := range n {
			id := fmt.Sprintf("BBBBBBB%03d", i)
			b := base(i)
			if b.Change != "" {
				b.Content = []byte(titled(id, "N", "n\n"))
			}
			fs = append(fs, putPage(id, fmt.Sprintf("N%d.md", i), titled(id, "N", "n\n"), b))
		}
		return fs
	}
	refused := func(what string, fs []ApplyFile) {
		t.Helper()
		count(what, func() {
			var be *BasesError
			if _, err := s.Apply(context.Background(), deviceBo, "chg-1", fs); !errors.As(err, &be) || len(be.Files) != n {
				t.Errorf("%s: %v", what, err)
			}
		})
	}
	refused("a base each, of another text", pages(func(i int) *ApplyBase { return &ApplyBase{Commit: at[i], Path: "P.md", Blob: lost(i)} }))
	refused("a lost commit each", pages(func(i int) *ApplyBase { return &ApplyBase{Commit: lost(i), Path: "P.md", Blob: lost(i)} }))
	refused("one lost commit", pages(func(i int) *ApplyBase { return &ApplyBase{Commit: lost(1), Path: "P.md", Blob: lost(i)} }))
	refused("a change each", pages(func(i int) *ApplyBase { return &ApplyBase{Commit: at[i], Path: "P.md", Change: fmt.Sprintf("c-%d", i)} }))

	// Bases that can be used: each page from the commit that made it, and then
	// from a change that was merged and moved.
	var made []ApplyFile
	for i := range n {
		id := fmt.Sprintf("CCCCCCC%03d", i)
		made = append(made, putPage(id, fmt.Sprintf("Many/M%d.md", i), titled(id, "M", lines), nil))
	}
	first := apply(t, s, "chg-made", made...)
	for i := range at {
		if i < 12 {
			setBody(t, s, id, func(string) string { return fmt.Sprintf("w%d\n", i) })
			at[i] = headOf(t, s)
		} else {
			at[i] = at[i%12]
		}
	}
	var next []ApplyFile
	for i, r := range first.Files {
		next = append(next, putPage(r.Page, r.Path, titled(r.Page, "M", lines+"next\n"), &ApplyBase{Commit: at[i], Path: r.Path, Blob: r.Blob}))
	}
	var second *ApplyResult
	count("an apply on many commits", func() {
		var err error
		if second, err = s.Apply(context.Background(), deviceBo, "chg-next", next); err != nil {
			t.Fatal(err)
		}
	})
	for i := range next { // the pages were elsewhere than the device had them
		r := second.Files[i]
		next[i] = putPage(r.Page, "Mine/"+fmt.Sprint(i)+".md", titled(r.Page, "M", lines+"next\nagain\n"),
			&ApplyBase{Change: "chg-next", Commit: second.Commit, Path: fmt.Sprintf("Was/%d.md", i), Content: []byte(titled(r.Page, "M", lines+"next\n"))})
	}
	count("an apply on a change", func() {
		if _, err := s.Apply(context.Background(), deviceBo, "chg-again", next); err != nil {
			t.Fatal(err)
		}
	})
}

// The id of a change names what the device sent with it. Sent with something
// else it is no repeat, and is refused; sent in another order it is one.
func TestApplyTheSameIDForAnotherChange(t *testing.T) {
	t.Parallel()
	eachPlace(t, func(t *testing.T, s *Space) {
		was := titled("AAAAAAAAA1", "A", "was\n")
		zero := apply(t, s, "chg-0", putPage("AAAAAAAAA1", "A.md", was, nil))
		base := &ApplyBase{Commit: zero.Commit, Path: "A.md", Blob: blobOf(was)}
		a := putPage("AAAAAAAAA1", "A.md", titled("AAAAAAAAA1", "A", "a\n"), base)
		b := putPage("AAAAAAAAA2", "B.md", titled("AAAAAAAAA2", "B", "b\n"), nil)
		res := apply(t, s, "chg-1", a, b)
		with := func(f ApplyFile, do func(*ApplyFile)) ApplyFile { do(&f); return f }
		for what, fs := range map[string][]ApplyFile{
			"another page":   {putPage("AAAAAAAAA3", "C.md", titled("AAAAAAAAA3", "C", "c\n"), nil)},
			"a page less":    {a},
			"another path":   {with(a, func(f *ApplyFile) { f.Path = "A2.md" }), b},
			"another text":   {with(a, func(f *ApplyFile) { f.Data = append(slices.Clone(f.Data), 'x') }), b},
			"without a base": {with(a, func(f *ApplyFile) { f.Base = nil }), b},
			"a deletion":     {{Page: a.Page, Delete: true, Base: base}, b},
		} {
			if _, err := s.Apply(context.Background(), deviceBo, "chg-1", fs); !errors.Is(err, ErrApplyReused) {
				t.Errorf("%s: %v", what, err)
			}
		}
		if headOf(t, s) != res.Commit {
			t.Error("something was written")
		}
		again, err := s.Apply(context.Background(), deviceBo, "chg-1", []ApplyFile{b, a})
		if err != nil || !again.Repeated || again.Commit != res.Commit || again.Files[0].Page != b.Page {
			t.Errorf("in another order: %+v %v", again, err)
		}
		// A deletion has no path of its own, and a content that is the base's may
		// be left out.
		del := ApplyFile{Page: b.Page, Delete: true, Base: &ApplyBase{Commit: res.Commit, Path: "B.md", Blob: blobOf(string(b.Data))}}
		move := ApplyFile{Page: a.Page, Path: "Sub/A.md", Base: &ApplyBase{Commit: res.Commit, Path: "A.md", Blob: blobOf(string(a.Data))}}
		apply(t, s, "chg-2", del, move)
		again, err = s.Apply(context.Background(), deviceBo, "chg-2", []ApplyFile{with(move, func(f *ApplyFile) { f.Data = a.Data }), with(del, func(f *ApplyFile) { f.Path = "B.md" })})
		if err != nil || !again.Repeated {
			t.Errorf("the same in other words: %v", err)
		}
		// One that comes from a later commit than the change with its id is not
		// taken for that one either: it is written.
		late := apply(t, s, "chg-1", putPage(a.Page, "Sub/A.md", titled(a.Page, "A", "late\n"), &ApplyBase{Commit: again.Commit, Path: "Sub/A.md", Blob: blobOf(string(a.Data))}))
		if got := files(t, s)["Sub/A.md"]; !strings.Contains(got, "late") || late.Commit == res.Commit {
			t.Errorf("not written: %q", got)
		}
	})
}

// The texts of pages that are only moved have to be read, and count.
func TestApplyCountsTheTextsOfMovedPages(t *testing.T) {
	t.Parallel()
	s := open(t)
	var fs []*applyFile
	size := 0
	for i := range 3 {
		p := mustCreate(t, s, "", meta("title", fmt.Sprintf("P%d", i)), lines)
		text := readDisk(t, s, p.Path)
		size += len(text)
		fs = append(fs, &applyFile{ApplyFile: ApplyFile{Page: p.ID, Path: "Sub/" + p.Path}, page: true, from: p.Path, was: blobOf(text)})
	}
	flushedAt(t, s)
	fs = append(fs, &applyFile{ApplyFile: putPage("AAAAAAAAA1", "N.md", "12345", nil), page: true})
	for limit, want := range map[int]error{size + 5: nil, size + 4: ErrApplyTooLarge} {
		if err := s.checkMovedText(context.Background(), s.cm.git.own(), fs, limit); !errors.Is(err, want) || (err == nil) != (want == nil) {
			t.Errorf("limit %d of %d: %v", limit, size+5, err)
		}
	}
}

// eachPlace runs a test in a space of its own and in one that follows a remote.
func eachPlace(t *testing.T, do func(t *testing.T, s *Space)) {
	t.Run("local", func(t *testing.T) { t.Parallel(); do(t, open(t)) })
	t.Run("remote", func(t *testing.T) { t.Parallel(); do(t, newRemoteSpace(t).s) })
}

func gitIn(t *testing.T, dir, in string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_SYSTEM=/dev/null")
	cmd.Stdin = strings.NewReader(in)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %q: %v\n%s", args, err, out)
	}
}

// A deletion that names no page is of a second file with the id of a page. Where
// it is the last file with that id, it is the page itself, and stays: a phone
// that still took it for the second one did not mean the page.
func TestApplyADeletionThatNamesNoPageKeepsTheLastFile(t *testing.T) {
	t.Parallel()
	const id, first, second = "N000000001", "New.md", "Sub/New.md"
	eachPlace(t, func(t *testing.T, s *Space) {
		commit := func(do func()) {
			do()
			commitRaw(t, s, "by hand")
			if s.rem.Load() != nil {
				git(t, s.Root(), "push", "-q", "origin", "HEAD:main")
				git(t, s.Root(), "fetch", "-q", "origin")
			}
			s.resyncNow()
		}
		commit(func() {
			writeRaw(t, s, first, titled(id, "New", ""))
			writeRaw(t, s, second, titled(id, "New", "theirs\n"))
		})
		page := fromCommit(t, s, first)
		commit(func() { git(t, s.Root(), "rm", "-q", first) })
		// The page of the phone is merged into the other file, and that is where
		// the answer says it is.
		res := apply(t, s, "chg-1", putPage(id, first, titled(id, "New", "phone\n"), page))
		at := res.Files[0]
		if at.Path != second {
			t.Fatalf("%+v", res.Files)
		}
		// The phone deletes "the second file".
		res = apply(t, s, "chg-2", ApplyFile{Delete: true, Base: &ApplyBase{Commit: res.Commit, Path: second, Blob: at.Blob}})
		if r := res.Files[0]; r.Deleted || r.Path != second || r.Blob != at.Blob || res.Written != 0 {
			t.Errorf("%+v", res)
		}
		if got := readDisk(t, s, second); !strings.Contains(got, "theirs") {
			t.Errorf("%q", got)
		}
		// Two of them, and neither names the page: one stays.
		commit(func() { writeRaw(t, s, "Third.md", titled(id, "New", "third\n")) })
		res = apply(t, s, "chg-3", ApplyFile{Delete: true, Base: fromCommit(t, s, second)}, ApplyFile{Delete: true, Base: fromCommit(t, s, "Third.md")})
		if res.Files[0].Deleted == res.Files[1].Deleted {
			t.Errorf("%+v", res.Files)
		}
		left := second
		if res.Files[0].Deleted {
			left = "Third.md"
		}
		// With the page deleted by its id in the same change, both go: so does a
		// desktop where somebody deleted all of them.
		commit(func() { writeRaw(t, s, "Fourth.md", titled(id, "New", "fourth\n")) })
		res = apply(t, s, "chg-4", ApplyFile{Page: id, Delete: true, Base: fromCommit(t, s, left)}, ApplyFile{Delete: true, Base: fromCommit(t, s, "Fourth.md")})
		if !res.Files[0].Deleted || !res.Files[1].Deleted || exists(s, left) || exists(s, "Fourth.md") {
			t.Errorf("%+v", res.Files)
		}
		// A file without an id is no page of anybody's.
		commit(func() { writeRaw(t, s, "Plain.md", "no header\n") })
		if res = apply(t, s, "chg-5", ApplyFile{Delete: true, Base: fromCommit(t, s, "Plain.md")}); !res.Files[0].Deleted {
			t.Errorf("%+v", res.Files)
		}
		applied(t, s)
	})
}

// A change that is sent again is answered as the first time, also when several
// files have the page's id: apply compares the two answers.
func TestApplyTheSameAnswerWithSecondFiles(t *testing.T) {
	t.Parallel()
	const id, first, second = "N000000001", "New.md", "Sub/New.md"
	base := titled(id, "New", lines)
	for name, k := range map[string]struct {
		others func(t *testing.T, s *Space) // between the base and the change
		files  func(page, other *ApplyBase) []ApplyFile
		later  func(t *testing.T, s *Space)
		at     string // of the page, "" when it is gone
	}{
		"moved to where the second is": {
			files: func(b, _ *ApplyBase) []ApplyFile { return []ApplyFile{{Page: id, Path: second, Base: b}} }, at: "Sub/New 2.md"},
		"written and moved there": {
			files: func(b, _ *ApplyBase) []ApplyFile { return []ApplyFile{putPage(id, second, base+"more\n", b)} }, at: "Sub/New 2.md"},
		"the second deleted, the page as it was": {
			files: func(b, o *ApplyBase) []ApplyFile {
				return []ApplyFile{putPage(id, first, base, b), {Delete: true, Base: o}}
			}, at: first},
		"wanted where the second is, others moved it": {
			others: func(t *testing.T, s *Space) {
				os.Mkdir(s.Root()+"/Srv", 0o755)
				git(t, s.Root(), "mv", first, "Srv/New.md")
			},
			files: func(b, _ *ApplyBase) []ApplyFile { return []ApplyFile{putPage(id, first, base, b)} }, at: "Srv/New.md"},
		"deleted, and the second stays": {
			files: func(b, _ *ApplyBase) []ApplyFile { return []ApplyFile{{Page: id, Delete: true, Base: b}} }},
		"a second one made later": {
			files: func(b, _ *ApplyBase) []ApplyFile { return []ApplyFile{putPage(id, "Else/New.md", base+"more\n", b)} },
			later: func(t *testing.T, s *Space) { writeRaw(t, s, "A.md", base) }, at: "Else/New.md"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			writeRaw(t, s, first, base)
			writeRaw(t, s, second, titled(id, "New", "theirs\n"))
			commitRaw(t, s, "two files")
			s.resyncNow()
			b, o := fromCommit(t, s, first), fromCommit(t, s, second)
			if k.others != nil {
				k.others(t, s)
				commitRaw(t, s, "others")
				s.resyncNow()
			}
			fs := k.files(b, o)
			res := apply(t, s, "chg-1", fs...)
			if r := res.Files[0]; r.Deleted != (k.at == "") || k.at != "" && r.Path != k.at {
				t.Errorf("%+v", res.Files)
			}
			// And after others changed the space.
			gitO(t, s.Root(), "rm", "-q", "--ignore-unmatch", second)
			if k.later != nil {
				k.later(t, s)
			}
			writeRaw(t, s, "Other.md", titled("N000000002", "Other", "o\n"))
			commitRaw(t, s, "later")
			s.resyncNow()
			again, err := s.Apply(context.Background(), deviceBo, "chg-1", fs)
			if err != nil || !reflect.DeepEqual(again.Files, res.Files) {
				t.Errorf("%v\n%+v\n%+v", err, again, res)
			}
		})
	}
}

// The same where the index did not know of the second file yet when the change was
// made: it was copied by hand just before.
func TestApplyTheSameAnswerWithASecondFileNobodySaw(t *testing.T) {
	t.Parallel()
	const id = "N000000001"
	text := titled(id, "New", lines)
	for name, c := range map[string]struct {
		moved bool // others moved the page before the change
		file  func(b *ApplyBase) ApplyFile
		at    string
	}{
		"deleted, and others moved it": {true, func(b *ApplyBase) ApplyFile { return ApplyFile{Page: id, Delete: true, Base: b} }, "Srv/New.md"},
		"as it was, others moved it":   {true, func(b *ApplyBase) ApplyFile { return putPage(id, "New.md", text, b) }, "Srv/New.md"},
		"deleted":                      {false, func(b *ApplyBase) ApplyFile { return ApplyFile{Page: id, Delete: true, Base: b} }, ""},
		"as it was":                    {false, func(b *ApplyBase) ApplyFile { return putPage(id, "New.md", text, b) }, "New.md"},
		"moved":                        {false, func(b *ApplyBase) ApplyFile { return putPage(id, "Else/New.md", text, b) }, "Else/New.md"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			if err := os.Mkdir(s.Root()+"/Srv", 0o755); err != nil {
				t.Fatal(err)
			}
			writeRaw(t, s, "New.md", text)
			commitRaw(t, s, "a page")
			s.resyncNow()
			b := fromCommit(t, s, "New.md")
			if c.moved {
				if _, err := s.Move(Author{}, id, "Srv"); err != nil {
					t.Fatal(err)
				}
			}
			writeRaw(t, s, "Copy.md", text)
			commitRaw(t, s, "a copy")
			f := c.file(b)
			first, err := s.Apply(context.Background(), deviceBo, "chg-1", []ApplyFile{f})
			if err != nil {
				t.Fatal(err)
			}
			if r := first.Files[0]; r.Deleted != (c.at == "") || c.at != "" && r.Path != c.at {
				t.Fatalf("%+v", first.Files)
			}
			s.resyncNow()
			if c.at != "" {
				if _, err := s.Move(Author{}, id, "Far"); err != nil {
					t.Fatal(err)
				}
			}
			again, err := s.Apply(context.Background(), deviceBo, "chg-1", []ApplyFile{f})
			if err != nil || !reflect.DeepEqual(again.Files, first.Files) {
				t.Errorf("%v\n%+v\n%+v", err, again, first)
			}
		})
	}
}
