package space

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// A step whose line is longer than any fixed scanner buffer (a folder move
// that took thousands of pages) must not hide the steps written after it.
func TestTheRebaseLogKeepsStepsAfterALongLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rebase.log")
	l := openRebaseLog(path)
	var moves []stepMove
	for i := 0; i < 40000; i++ {
		moves = append(moves, stepMove{ID: fmt.Sprintf("01JD3K8Q7Z%010d", i), From: fmt.Sprintf("Old/page-%d.md", i), To: fmt.Sprintf("New/page-%d.md", i)})
	}
	l.add(rebaseStep{ID: "long", Old: "r1", New: "r2", OldAt: "Old/a.md", NewAt: "New/a.md", Moves: moves})
	l.add(rebaseStep{ID: "after", Old: "r3", New: "r4", OldAt: "a.md", NewAt: "a.md"})

	back := openRebaseLog(path)
	if _, ok := back.steps[rebaseKey("long", "r1")]; !ok {
		t.Error("the long step is lost on reopening")
	}
	if _, ok := back.steps[rebaseKey("after", "r3")]; !ok {
		t.Error("the step written after the long one is lost on reopening")
	}
}

// A torn or garbled line (a crash in the middle of an append) is passed over;
// the lines after it are still read.
func TestTheRebaseLogPassesOverAGarbledLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rebase.log")
	l := openRebaseLog(path)
	l.add(rebaseStep{ID: "a", Old: "r1", New: "r2"})
	if err := appendRaw(path, "{\"id\":\"torn\",\"old\n"); err != nil {
		t.Fatal(err)
	}
	l.add(rebaseStep{ID: "b", Old: "r3", New: "r4"})
	back := openRebaseLog(path)
	for _, k := range []string{rebaseKey("a", "r1"), rebaseKey("b", "r3")} {
		if _, ok := back.steps[k]; !ok {
			t.Errorf("step %q is lost", k)
		}
	}
}

func appendRaw(path, s string) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return err
	}
	_, err = f.WriteString(s)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return err
}

// A crash in the middle of an append leaves a line without its newline. The
// first step appended after reopening must not be glued onto it.
func TestTheRebaseLogStartsAFreshLineAfterATornTail(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rebase.log")
	l := openRebaseLog(path)
	l.add(rebaseStep{ID: "a", Old: "r1", New: "r2"})
	if err := appendRaw(path, "{\"id\":\"torn\",\"ol"); err != nil {
		t.Fatal(err)
	}
	again := openRebaseLog(path)
	again.add(rebaseStep{ID: "b", Old: "r3", New: "r4"})
	back := openRebaseLog(path)
	for _, k := range []string{rebaseKey("a", "r1"), rebaseKey("b", "r3")} {
		if _, ok := back.steps[k]; !ok {
			t.Errorf("step %q is lost", k)
		}
	}
}
