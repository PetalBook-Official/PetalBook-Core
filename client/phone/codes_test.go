package phone

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// deviceCodes is the list of the words that the page is told of the copies. The web app
// has a test that every one of them has its text (src/i18n/deviceCodes.test.ts).
const deviceCodes = "../../web/src/i18n/deviceCodes.json"

// codesInSource are the words by what they are about: the exported constants of the
// two packages whose names begin so.
func codesInSource(t *testing.T) map[string][]string {
	t.Helper()
	prefixes := map[string]string{"Held": "held", "Item": "kinds", "Reason": "reasons", "State": "states"}
	found := map[string]map[string]bool{}
	for _, dir := range []string{"../copies", "."} {
		files, err := filepath.Glob(filepath.Join(dir, "*.go"))
		if err != nil {
			t.Fatal(err)
		}
		for _, name := range files {
			if strings.HasSuffix(name, "_test.go") {
				continue
			}
			f, err := parser.ParseFile(token.NewFileSet(), name, nil, 0)
			if err != nil {
				t.Fatal(err)
			}
			for _, d := range f.Decls {
				g, ok := d.(*ast.GenDecl)
				if !ok || g.Tok != token.CONST {
					continue
				}
				for _, s := range g.Specs {
					v := s.(*ast.ValueSpec)
					for i, n := range v.Names {
						for prefix, group := range prefixes {
							if !strings.HasPrefix(n.Name, prefix) || i >= len(v.Values) {
								continue
							}
							lit, ok := v.Values[i].(*ast.BasicLit)
							if !ok || lit.Kind != token.STRING {
								continue // another name for one of them
							}
							word, err := strconv.Unquote(lit.Value)
							if err != nil {
								t.Fatal(err)
							}
							if found[group] == nil {
								found[group] = map[string]bool{}
							}
							found[group][word] = true
						}
					}
				}
			}
		}
	}
	out := map[string][]string{}
	for group, words := range found {
		out[group] = slices.Sorted(maps.Keys(words))
	}
	return out
}

func TestTheWebKnowsEveryWord(t *testing.T) {
	t.Parallel()
	want := codesInSource(t)
	b, err := os.ReadFile(deviceCodes)
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	var got map[string][]string
	if err == nil && json.Unmarshal(b, &got) == nil && reflect.DeepEqual(got, want) {
		return
	}
	if b, err = json.MarshalIndent(want, "", "  "); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(deviceCodes, append(b, '\n'), fs.FileMode(0o644)); err != nil {
		t.Fatal(err)
	}
	t.Errorf("%s was not up to date and is written anew: format it (npm run format in web), commit it, and give the new words their texts in web/src/i18n/kept", deviceCodes)
}
