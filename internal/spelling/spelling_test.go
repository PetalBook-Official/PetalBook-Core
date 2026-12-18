// Package spelling holds one test: the English that Core's Go code says to
// people is written in US spelling (en-US), never British.
package spelling

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// british is the British forms the web app's guard (web/src/i18n/orgWord.test.ts)
// also looks for: the -ise words by their stem and ending, and the other
// spellings by word.
var british = regexp.MustCompile(`(?i)` +
	`(?:organ|recogn|normal|summar|author|apolog|minim|priorit|custom|optim|final|initial|serial|synchron|local|visual|sanit|util|real|emphas|capital|token|memo)is(?:e|ed|es|ing|ation|ations|er|ers|able)\b|` +
	`colour|favour|honour|neighbour|behaviour|cancelled|cancelling|labelled|labelling|modelled|travell|` +
	`licence|judgement|artefact|defence|catalogue|\bgrey|whilst|amongst|programme|\benrol\b|\bfulfil\b|` +
	`\banalys(?:e|ed|es|ing|er|ers)\b|dialled|signalled|learnt|enrolment|fulfilment|\bmetres?\b|` +
	`(?-i:\b[Cc]entre|[a-z]Centre)`)

// allowed lists the strings that may keep a British form, each with the reason.
// An entry that matches nothing fails too, so the list cannot outlive its need.
var allowed = []struct {
	text *regexp.Regexp
	why  string
}{
	{
		text: regexp.MustCompile(`^grey$`),
		why:  "internal/icons/icons_test.go: an input the icon colour check must refuse, the British name of a colour that is not one of the eight",
	},
}

func TestUserFacingGoStringsAreUSEnglish(t *testing.T) {
	root := moduleRoot(t)
	used := make([]bool, len(allowed))
	var bad []string
	files := 0
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			switch d.Name() {
			case ".git", "node_modules", "testdata", "dist":
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".go") {
			return nil
		}
		if filepath.Base(path) == "spelling_test.go" {
			return nil // this file spells the forms it looks for
		}
		files++
		fset := token.NewFileSet()
		f, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(f, func(n ast.Node) bool {
			if _, ok := n.(*ast.ImportSpec); ok {
				return false
			}
			lit, ok := n.(*ast.BasicLit)
			if !ok || lit.Kind != token.STRING {
				return true
			}
			s, err := strconv.Unquote(lit.Value)
			if err != nil || !british.MatchString(s) {
				return true
			}
			rest := s
			for i, a := range allowed {
				if a.text.MatchString(rest) {
					used[i] = true
					rest = a.text.ReplaceAllString(rest, "")
				}
			}
			if british.MatchString(rest) {
				rel, _ := filepath.Rel(root, path)
				bad = append(bad, rel+":"+strconv.Itoa(fset.Position(lit.Pos()).Line)+": "+s)
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if files < 100 {
		t.Fatalf("walked only %d Go files: the guard is looking in the wrong place", files)
	}
	for _, b := range bad {
		t.Errorf("British spelling in a string (use US spelling): %s", b)
	}
	for i, a := range allowed {
		if !used[i] {
			t.Errorf("allowed entry no longer needed: %s", a.why)
		}
	}
}

func TestGuardSeesBritishForms(t *testing.T) {
	for _, s := range []string{"organisation", "Organisations", "The colour", "Favourites", "was cancelled", "centred", "recognised", "labelled", "licence", "analysed", "capitalise", "tokenised", "memoised", "dialled", "signalled", "learnt", "enrolment", "fulfilment", "two metres", "optimised", "customised", "prioritised", "minimised", "apologised", "finalised", "utilised", "initialised", "serialised"} {
		if !british.MatchString(s) {
			t.Errorf("%q is not seen", s)
		}
	}
	for _, s := range []string{"organization", "color", "favorites", "canceled", "cancellation", "centered", "recognized", "labeled", "license", "organism", "optimistic", "analysis", "metered", "analyze", "promise", "otherwise", "noise"} {
		if british.MatchString(s) {
			t.Errorf("%q is wrongly seen", s)
		}
	}
}

func moduleRoot(t *testing.T) string {
	t.Helper()
	dir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir
		}
		up := filepath.Dir(dir)
		if up == dir {
			t.Fatal("go.mod not found above the test")
		}
		dir = up
	}
}
