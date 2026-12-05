package gitstore

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"
)

// TestSpaceStaysBehindTheStore keeps the seam closed: engine/space reaches a
// repository only through Store (and PartialStore) and Open. Naming Repo,
// Runner or Cmd there would tie the space code to the backend that runs the
// git program. Test files may name them; they set up and inspect the backend.
func TestSpaceStaysBehindTheStore(t *testing.T) {
	t.Parallel()
	files, err := filepath.Glob(filepath.Join("..", "space", "*.go"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no space sources found: %v", err)
	}
	banned := map[string]bool{"Repo": true, "Runner": true, "Cmd": true}
	// The two exceptions are test hooks of the git-program backend, not a way
	// to reach a repository: hookRunner in git.go wraps the real runner to
	// count and hold git commands (it has to be a Runner, which takes a Cmd),
	// and RemoteOptions.Runner in remote.go passes a test's recorder through
	// to Options.Runner (sync.go's SyncOptions does the same). A backend that does not run git ignores both.
	allowed := map[string]bool{"git.go:Cmd": true, "remote.go:Runner": true, "sync.go:Runner": true}
	fset := token.NewFileSet()
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		af, err := parser.ParseFile(fset, f, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(af, func(n ast.Node) bool {
			sel, ok := n.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			if id, ok := sel.X.(*ast.Ident); ok && id.Name == "gitstore" && banned[sel.Sel.Name] &&
				!allowed[filepath.Base(f)+":"+sel.Sel.Name] {
				t.Errorf("%s: engine/space names gitstore.%s; use gitstore.Store", fset.Position(sel.Pos()), sel.Sel.Name)
			}
			return true
		})
	}
}
