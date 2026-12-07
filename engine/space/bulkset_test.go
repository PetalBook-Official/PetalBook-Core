package space

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writePage(t *testing.T, s *Space, rel, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(s.Root(), filepath.FromSlash(rel)), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// One page that its type refuses the value for refuses the whole batch: no
// page changes and nothing is committed.
func TestBatchSetRefusesEveryPageWhenOneIsRefused(t *testing.T) {
	t.Parallel()
	s := open(t)
	if _, err := putCurrent(s, "doc", TypeInput{Fields: []FieldInput{{Key: "status", Kind: KindSelect, Options: []string{"草稿", "完成"}}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := putCurrent(s, "memo", TypeInput{Fields: []FieldInput{{Key: "status", Kind: KindNumber}}}); err != nil {
		t.Fatal(err)
	}
	a := mustCreate(t, s, "F", meta("title", "A", "type", "doc", "status", "草稿"), "a\n")
	b := mustCreate(t, s, "F", meta("title", "B", "type", "doc"), "b\n")
	c := mustCreate(t, s, "F", meta("title", "C", "type", "memo", "status", int64(3)), "c\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	before := map[string]string{}
	for _, p := range []*Page{a, b, c} {
		before[p.Path] = readDisk(t, s, p.Path)
	}

	_, err := s.BatchSet(Author{}, []string{a.ID, b.ID, c.ID}, "status", "完成")
	var refused *BulkRefusedError
	if !errors.As(err, &refused) {
		t.Fatalf("want a refusal of the pages, got %v", err)
	}
	if len(refused.Pages) != 1 || refused.Pages[0].ID != c.ID || refused.Pages[0].Reason == "" {
		t.Fatalf("the refused pages: %+v", refused.Pages)
	}
	for _, p := range []*Page{a, b, c} {
		if got := readDisk(t, s, p.Path); got != before[p.Path] {
			t.Errorf("%s was changed although the batch was refused:\n%s", p.Path, got)
		}
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Error("a refused batch made a commit")
	}

	// Without the page that refuses, the same value goes through.
	res, err := s.BatchSet(Author{}, []string{a.ID, b.ID}, "status", "完成")
	if err != nil || res.Pages != 2 || res.Changed != 2 {
		t.Fatalf("%+v %v", res, err)
	}
}

// A refusal names at most 50 pages.
func TestBatchSetNamesAtMostFiftyRefusedPages(t *testing.T) {
	t.Parallel()
	s := open(t)
	if _, err := putCurrent(s, "n", TypeInput{Fields: []FieldInput{{Key: "points", Kind: KindNumber}}}); err != nil {
		t.Fatal(err)
	}
	var ids []string
	for i := 0; i < 60; i++ {
		ids = append(ids, mustCreate(t, s, "", meta("title", "P"+strings.Repeat("x", i), "type", "n"), "x\n").ID)
	}
	_, err := s.BatchSet(Author{}, ids, "points", "many")
	var refused *BulkRefusedError
	if !errors.As(err, &refused) || len(refused.Pages) != MaxBulkNamed || refused.Total != 60 {
		t.Fatalf("%v", err)
	}
}

// The other header keys, their order and the comments stay as the file has
// them; a key the page lacks goes at the end; null takes a key away.
func TestBatchSetKeepsTheRestOfTheHeader(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "F", meta("title", "A"), "正文\n")
	b := mustCreate(t, s, "F", meta("title", "B"), "正文 b\n")
	text := func(id, title, extra string) string {
		return "---\n# written by hand\nid: " + id + "\ntitle: " + title + "\nz-first: 1 # last word\n" + extra + "tags: 冬季\nstatus: 草稿\na-last: yes # old\n---\n正文\n"
	}
	writePage(t, s, a.Path, text(a.ID, "A", ""))
	writePage(t, s, b.Path, text(b.ID, "B", "")+"")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	res, err := s.BatchSet(Author{}, []string{a.ID, b.ID}, "status", "定稿")
	if err != nil || res.Pages != 2 || res.Changed != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	want := func(id, title string) string {
		return "---\n# written by hand\nid: " + id + "\ntitle: " + title + "\nz-first: 1 # last word\ntags: 冬季\nstatus: 定稿\na-last: yes # old\n---\n正文\n"
	}
	if got := readDisk(t, s, a.Path); got != want(a.ID, "A") {
		t.Errorf("A:\n%s", got)
	}
	if got := readDisk(t, s, b.Path); got != want(b.ID, "B") {
		t.Errorf("B:\n%s", got)
	}

	// A new key goes at the end; null takes one away.
	res, err = s.BatchSet(Author{}, []string{a.ID}, "owner", "小明")
	if err != nil || res.Changed != 1 {
		t.Fatalf("%+v %v", res, err)
	}
	if got := readDisk(t, s, a.Path); !strings.Contains(got, "a-last: yes # old\nowner: 小明\n---\n") || !strings.Contains(got, "# written by hand\n") {
		t.Errorf("%s", got)
	}
	res, err = s.BatchSet(Author{}, []string{a.ID, b.ID}, "z-first", nil)
	if err != nil || res.Changed != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	if got := readDisk(t, s, b.Path); strings.Contains(got, "z-first") || !strings.Contains(got, "id: "+b.ID+"\ntitle: B\ntags: 冬季\nstatus: 定稿\n") {
		t.Errorf("%s", got)
	}
}

// A page that has the value counts and is not written; with nothing to change
// there is no commit. The commit of a change names the field and the count.
func TestBatchSetCountsUnchangedPagesAndNamesTheCommit(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "A", "status", "定稿"), "a\n")
	b := mustCreate(t, s, "", meta("title", "B"), "b\n")
	c := mustCreate(t, s, "", meta("title", "C"), "c\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.BatchSet(Author{}, []string{a.ID}, "status", "定稿")
	if err != nil || res.Pages != 1 || res.Changed != 0 {
		t.Fatalf("%+v %v", res, err)
	}
	if err := s.Flush(); err != nil || git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Fatalf("a batch that changed nothing made a commit: %v", err)
	}
	res, err = s.BatchSet(Author{}, []string{a.ID, b.ID, c.ID}, "status", "定稿")
	if err != nil || res.Pages != 3 || res.Changed != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if n := git(t, s.Root(), "rev-list", "--count", head+"..HEAD"); n != "1" {
		t.Fatalf("%s commits for one batch", n)
	}
	if got := git(t, s.Root(), "log", "-1", "--format=%s"); got != "Set status on 2 pages" {
		t.Errorf("the commit says %q", got)
	}
}

func TestBatchSetKeyAndValueRules(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "A"), "a\n")
	for _, key := range []string{"id", "type", "tags", "cover", "publish", "", "a\nb"} {
		_, err := s.BatchSet(Author{}, []string{a.ID}, key, "x")
		wantInvalid(t, "set "+key, err, "")
	}
	for _, key := range []string{"title", "subtitle", "icon", "color", "created"} {
		_, err := s.BatchSet(Author{}, []string{a.ID}, key, int64(3))
		wantInvalid(t, "set "+key+" to a number", err, "text")
	}
	_, err := s.BatchSet(Author{}, []string{a.ID, a.ID}, "x", "y")
	wantInvalid(t, "twice", err, "twice")
	_, err = s.BatchSet(Author{}, nil, "x", "y")
	wantInvalid(t, "none", err, "")
	if _, err = s.BatchSet(Author{}, []string{a.ID, "ZZZZZZZZZZ"}, "x", "y"); !errors.Is(err, ErrNotFound) {
		t.Errorf("%v", err)
	}
	// An icon that is none is refused as a save refuses it, as a page's.
	_, err = s.BatchSet(Author{}, []string{a.ID}, "icon", "no such icon at all")
	var refused *BulkRefusedError
	if !errors.As(err, &refused) || len(refused.Pages) != 1 {
		t.Errorf("%v", err)
	}
	// A header field that has its own way: the subtitle.
	res, err := s.BatchSet(Author{}, []string{a.ID}, "subtitle", "副标题")
	if err != nil || res.Changed != 1 {
		t.Fatalf("%+v %v", res, err)
	}
	if got := readDisk(t, s, a.Path); !strings.Contains(got, "subtitle: 副标题\n") {
		t.Errorf("%s", got)
	}
}

func TestBatchTags(t *testing.T) {
	t.Parallel()
	s := open(t)
	one := mustCreate(t, s, "", meta("title", "One", "tags", "草稿"), "1\n")
	two := mustCreate(t, s, "", meta("title", "Two", "tags", []any{"草稿", "春"}), "2\n")
	none := mustCreate(t, s, "", meta("title", "None"), "3\n")
	has := mustCreate(t, s, "", meta("title", "Has", "tags", []any{"冬季"}), "4\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.BatchTags(Author{}, []string{one.ID, two.ID, none.ID, has.ID}, []string{"冬季"}, []string{"草稿"})
	if err != nil || res.Pages != 4 || res.Changed != 3 {
		t.Fatalf("%+v %v", res, err)
	}
	// A single tag written as text stays text while it is the only one.
	if got := readDisk(t, s, one.Path); !strings.Contains(got, "tags: 冬季\n") {
		t.Errorf("One:\n%s", got)
	}
	if got := readDisk(t, s, two.Path); !strings.Contains(got, "tags: [春, 冬季]\n") {
		t.Errorf("Two:\n%s", got)
	}
	if got := readDisk(t, s, none.Path); !strings.Contains(got, "tags: [冬季]\n") {
		t.Errorf("None:\n%s", got)
	}
	// Two tags make a list of the text; removing all takes the key away.
	if _, err := s.BatchTags(Author{}, []string{one.ID}, []string{"雪"}, nil); err != nil {
		t.Fatal(err)
	}
	if got := readDisk(t, s, one.Path); !strings.Contains(got, "tags: [冬季, 雪]\n") {
		t.Errorf("One:\n%s", got)
	}
	if _, err := s.BatchTags(Author{}, []string{one.ID}, nil, []string{"冬季", "雪"}); err != nil {
		t.Fatal(err)
	}
	if got := readDisk(t, s, one.Path); strings.Contains(got, "tags") {
		t.Errorf("One:\n%s", got)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if got := git(t, s.Root(), "log", "--format=%s", head+"..HEAD"); got != "Change tags on 1 page\nChange tags on 1 page\nChange tags on 3 pages" {
		t.Errorf("commits:\n%s", got)
	}
	// Nothing to change: no commit.
	head = git(t, s.Root(), "rev-parse", "HEAD")
	res, err = s.BatchTags(Author{}, []string{two.ID, has.ID}, []string{"冬季"}, []string{"没有"})
	if err != nil || res.Pages != 2 || res.Changed != 0 {
		t.Fatalf("%+v %v", res, err)
	}
	if err := s.Flush(); err != nil || git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Errorf("a change of nothing made a commit: %v", err)
	}
}

func TestBatchTagsRules(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "A"), "a\n")
	many := make([]string, MaxBulkTags+1)
	for i := range many {
		many[i] = string(rune('a' + i))
	}
	for name, c := range map[string]struct{ add, remove []string }{
		"none at all":   {nil, nil},
		"in both":       {[]string{"x", "y"}, []string{" y "}},
		"too many add":  {many, nil},
		"too many drop": {nil, many},
		"a blank tag":   {[]string{"  "}, nil},
		"a tag too big": {[]string{strings.Repeat("x", MaxTagBytes+1)}, nil},
	} {
		_, err := s.BatchTags(Author{}, []string{a.ID}, c.add, c.remove)
		wantInvalid(t, name, err, "")
	}
	if _, err := s.BatchTags(Author{}, []string{a.ID, "ZZZZZZZZZZ"}, []string{"x"}, nil); !errors.Is(err, ErrNotFound) {
		t.Errorf("%v", err)
	}
	// Exactly 20 each is fine.
	if _, err := s.BatchTags(Author{}, []string{a.ID}, many[:MaxBulkTags], many[MaxBulkTags:]); err != nil {
		t.Error(err)
	}
}

// A new title renames the files, as a save of the page does; still one commit.
func TestBatchSetTitleRenamesThePages(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "F", meta("title", "甲"), "a\n")
	b := mustCreate(t, s, "F", meta("title", "乙"), "b\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	res, err := s.BatchSet(Author{}, []string{a.ID, b.ID}, "title", "同名")
	if err != nil || res.Changed != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	pa, pb := pathOf(t, s, a.ID), pathOf(t, s, b.ID)
	if pa == pb || !strings.HasPrefix(pa, "F/同名") || !strings.HasPrefix(pb, "F/同名") {
		t.Errorf("the files are %s and %s", pa, pb)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if n := git(t, s.Root(), "rev-list", "--count", head+"..HEAD"); n != "1" {
		t.Errorf("%s commits", n)
	}
	if got := git(t, s.Root(), "log", "-1", "--format=%s"); got != "Set title on 2 pages" {
		t.Errorf("the commit says %q", got)
	}
}
