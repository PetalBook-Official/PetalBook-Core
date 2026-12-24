package copies_test

import (
	"encoding/json"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/engine/space"
)

// docs/api.md and Core's test server say the same: every refusal of the routes
// it describes, every field of an answer of changes, and the examples as they
// are printed there.
func TestTheDocumentSaysWhatTheTestServerDoes(t *testing.T) {
	t.Parallel()
	read := func(p string) string {
		t.Helper()
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		return strings.ReplaceAll(string(b), "\r\n", "\n")
	}
	_, doc, ok := strings.Cut(read("../../docs/api.md"), "\n## Offline copies: the routes of a device\n")
	if !ok {
		t.Fatal("the section is gone")
	}
	doc, _, _ = strings.Cut(doc, "\n## ")
	server := read("copiestest/server.go")

	// The routes described there, and the refusals of what answers them.
	for _, route := range regexp.MustCompile("(?m)^### `([A-Z]+ [^`]+)`").FindAllStringSubmatch(doc, -1) {
		if !strings.Contains(server, `"`+route[1]+`"`) {
			t.Errorf("the test server has no %s", route[1])
		}
	}
	refusal := regexp.MustCompile(`deny\(w, [A-Za-z0-9.]+, "([a-z_]+)"|"error": "([a-z_]+)"`)
	for _, name := range []string{"enterAs", "heads", "apply", "changes"} {
		_, body, ok := strings.Cut(server, "func (s *Server) "+name+"(")
		if !ok {
			t.Fatalf("no %s", name)
		}
		body, _, _ = strings.Cut(body, "\n}\n")
		for _, m := range refusal.FindAllStringSubmatch(body, -1) {
			if code := m[1] + m[2]; !strings.Contains(doc, " "+code+"`") {
				t.Errorf("%s answers %s, which is not described", name, code)
			}
		}
	}
	for _, reason := range []string{copies.UnsharedSpace, copies.UnsharedMembership} {
		if !strings.Contains(doc, "| `"+reason+"` |") {
			t.Errorf("the reason %s is not described", reason)
		}
	}

	// The fields of changes, and its example.
	for _, v := range []any{space.ChangesStart{}, space.ChangedFile{}, space.ChangesEnd{}} {
		for i := range reflect.TypeOf(v).NumField() {
			f, _, _ := strings.Cut(reflect.TypeOf(v).Field(i).Tag.Get("json"), ",")
			if !strings.Contains(doc, "`"+f) {
				t.Errorf("the field %s of %T is not described", f, v)
			}
		}
	}
	strict := func(what, text string, into any) {
		t.Helper()
		d := json.NewDecoder(strings.NewReader(text))
		d.DisallowUnknownFields()
		if err := d.Decode(into); err != nil {
			t.Errorf("%s: %v: %s", what, err, text)
		}
	}
	blocks := regexp.MustCompile("(?s)\n```(json)?\n(.*?)\n```\n").FindAllStringSubmatch(doc, -1)
	if len(blocks) != 3 {
		t.Fatalf("%d examples", len(blocks))
	}
	lines := strings.Split(blocks[0][2], "\n")
	strict("the first line", lines[0], &space.ChangesStart{})
	strict("the last line", lines[len(lines)-1], &space.ChangesEnd{})
	for _, l := range lines[1 : len(lines)-1] {
		strict("a file", l[strings.Index(l, "{"):], &space.ChangedFile{})
	}
	var in struct {
		Form   int
		Change string
		Files  []struct {
			Page, Path, Content, SHA256 string
			Deleted                     bool
			Base                        *struct{ Commit, Path, Blob, Change, Content string }
		}
	}
	strict("an apply", blocks[1][2], &in)
	if in.Form != copies.ApplyForm || len(in.Files) != 6 {
		t.Errorf("%+v", in)
	}
	var out struct {
		Commit    string
		Written   int
		Conflicts []any
		Files     []struct {
			Page, Path, Blob, Content string
			Deleted                   bool
		}
	}
	strict("its answer", blocks[2][2], &out)

	// The query of changes.
	q := regexp.MustCompile(`q\.Get\("([a-z]+)"\)|list\("([a-z]+)"\)`).FindAllStringSubmatch(server, -1)
	var names []string
	for _, m := range q {
		names = append(names, m[1]+m[2])
	}
	slices.Sort(names)
	for _, n := range slices.Compact(names) {
		if !strings.Contains(doc, "| `"+n+"` |") {
			t.Errorf("the parameter %s is not described", n)
		}
	}
	if len(names) < 7 {
		t.Error(names)
	}
}
