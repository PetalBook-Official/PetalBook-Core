package space

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/engine/filestore"
)

// The tests of this package are of three kinds:
//
//   - what every store must do, listed in testdata/every_store.txt: they run on
//     the Git repository with the rest, and once more on the store without Git
//     (TestEveryStore), and on that one when it owns its space
//     (TestTheOwnersStore), with those of the older versions in
//     testdata/own_store.txt;
//   - what is of folders that people change with other programs, listed in
//     testdata/edited_folders.txt: the store without Git has the opposite rule, a
//     file is never an edit (engine/filestore's TestAFileIsNeverAnEdit);
//   - the rest looks at Git itself, at its history, or at a remote.
//
// A new test that opens its space with openAt and does not look at Git belongs
// in the first list.

// storeEnv has the tests of this package open their spaces (openAt) without a
// repository: storeFiles for the store of engine/filestore, and storeOwn for the
// one there that owns its space.
const (
	storeEnv   = "PB_TEST_STORE"
	storeFiles = "files"
	storeOwn   = "own"
)

// onFiles gives opt the store without Git when the run is one of those, beside
// the space's folder.
func onFiles(opt *Options) {
	if os.Getenv(storeEnv) == "" || opt.Store != nil || opt.Remote != nil {
		return
	}
	if opt.StateDir == "" {
		opt.StateDir = stateAt(opt.Root)
	}
	if os.Getenv(storeEnv) == storeOwn {
		opt.Store = filestore.NewOwn(keptIn(opt.Root))
		return
	}
	opt.Store = keptStore(opt.Root)
}

// stateAt is where openAt's space at root has its journal.
func stateAt(root string) string {
	if os.Getenv(storeEnv) != "" {
		return filepath.Join(root+"-kept", "state")
	}
	return DefaultStateDir(root)
}

// keptStore is the store of the space at root.
func keptStore(root string) *filestore.Store { return filestore.New(keptIn(root)) }

func keptIn(root string) filestore.Options {
	at := root + "-kept"
	return filestore.Options{Root: root, State: filepath.Join(at, "copy"), Unsent: filepath.Join(at, "unsent"), Kept: filepath.Join(at, "kept"),
		Space: "space", Owner: "ann"}
}

func testList(t *testing.T, file string) []string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", file))
	if err != nil {
		t.Fatal(err)
	}
	return strings.Fields(string(data))
}

// The tests of testdata/every_store.txt hold for a space kept without Git too.
func TestEveryStore(t *testing.T) { runOn(t, storeFiles, "every_store.txt") }

// And for one that this device owns, which has the older versions too.
func TestTheOwnersStore(t *testing.T) { runOn(t, storeOwn, "every_store.txt", "own_store.txt") }

// noBase are tests of a save that is based on a text no commit has. To an owner's
// store every text a page had is a version, so there is always one to merge from.
var noBase = []string{"TestABaseThatIsNotFoundAsks", "TestSaveBasedBeforeALinkRewriteIsRebased"}

// runOn runs the tests of these lists once more on another store.
func runOn(t *testing.T, store string, lists ...string) {
	if os.Getenv(storeEnv) != "" {
		t.Skip("this is that run")
	}
	t.Parallel()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	var shared []string
	for _, l := range lists {
		shared = append(shared, testList(t, l)...)
	}
	list, err := exec.Command(self, "-test.list", ".").Output()
	if err != nil {
		t.Fatal(err)
	}
	have := strings.Fields(string(list))
	for _, n := range slices.Concat(shared, testList(t, "edited_folders.txt")) {
		if !slices.Contains(have, n) {
			t.Errorf("%s is in a list and is no test of this package", n)
		}
	}
	if store == storeOwn {
		shared = slices.DeleteFunc(shared, func(n string) bool { return slices.Contains(noBase, n) })
	}
	cmd := exec.Command(self, "-test.v", "-test.parallel=4", "-test.run", "^("+strings.Join(shared, "|")+")$")
	cmd.Env = append(cmd.Environ(), storeEnv+"="+store)
	out, err := cmd.CombinedOutput()
	if err != nil {
		var bad []string
		for l := range strings.Lines(string(out)) {
			if !strings.HasPrefix(l, "=== ") && !strings.HasPrefix(strings.TrimSpace(l), "--- PASS") {
				bad = append(bad, l)
			}
		}
		t.Fatalf("%v\n%s", err, strings.Join(bad, ""))
	}
	if ran := strings.Count("\n"+string(out), "\n--- "); ran != len(shared) {
		t.Errorf("%d tests ran, %d are listed", ran, len(shared))
	}
}
