package merge

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// A page of definitions, thousands of them, one side of which takes most out:
// the text is gone through a few times, not once for each.
func TestAMergeCostsAFewReadingsOfThePage(t *testing.T) {
	t.Parallel()
	var base, ours strings.Builder
	base.WriteString("Top.\n\n")
	ours.WriteString("Top.\n\n")
	for i := range 9000 {
		s := fmt.Sprintf("A line with [name %d] and some words.\n\n", i)
		base.WriteString(s)
		if i%3 > 0 {
			s = fmt.Sprintf("A line without the %d and some words.\n\n", i)
		}
		ours.WriteString(s)
	}
	for i := range 9000 {
		s := fmt.Sprintf("[name %d]: https://example.test/%d\n\n", i, i)
		base.WriteString(s)
		if i%3 == 0 {
			ours.WriteString(s)
		}
	}
	base.WriteString("End.\n")
	ours.WriteString("End.\n")
	theirs := strings.Replace(base.String(), "Top.", "Top!", 1)
	once, ok := parseCost(base.String())
	if !ok || base.Len() < 700<<10 {
		t.Fatal(ok, base.Len())
	}
	for _, way := range [][2]string{{ours.String(), theirs}, {theirs, ours.String()}} {
		w := newWork()
		got, ok := mergeTextIn(w, base.String(), way[0], way[1])
		if !ok || got != strings.Replace(ours.String(), "Top.", "Top!", 1) {
			t.Fatal("not merged", ok)
		}
		if w.done > 6*once {
			t.Fatalf("%d steps, where reading the page takes %d", w.done, once)
		}
	}
}

// What would take long to parse is asked about without parsing it.
func TestAPageWrittenToBeSlowAsks(t *testing.T) {
	t.Parallel()
	list := func(depth int) string {
		var b strings.Builder
		for i := range depth {
			b.WriteString(strings.Repeat("  ", i) + "- x\n")
		}
		return b.String()
	}
	for name, s := range map[string]string{
		"one line of lists":      strings.Repeat("- ", 32000) + "a\n",
		"one line of quotes":     strings.Repeat(">", 32000) + "a\n",
		"one line of footnotes":  strings.Repeat("[^a]: ", 9000) + "a\n",
		"numbers and quotes":     strings.Repeat("1. > ", 9000) + "a\n",
		"lists over many lines":  list(1200),
		"definitions in a run":   strings.Repeat("[a]: b\n", 100000),
		"a wide and long table":  strings.Repeat("a|", 40000) + "\n" + strings.Repeat("-|", 40000) + "\n" + strings.Repeat("a|b\n", 40000),
		"deep, then blank lines": list(30) + strings.Repeat("\n", 1<<20),
	} {
		t.Run(name, func(t *testing.T) {
			base := "One.\n\nTwo.\n\n" + s
			w := newWork()
			start := time.Now()
			if _, ok := mergeTextIn(w, base, "One!\n\nTwo.\n\n"+s, "One.\n\nTwo!\n\n"+s); ok {
				t.Error("merged")
			}
			t.Logf("%d steps, %v", w.done, time.Since(start))
		})
	}
}

// The guess of what is deep does not refuse what people write.
func TestContainers(t *testing.T) {
	t.Parallel()
	for line, want := range map[string]int{
		"text": 0, "- a": 1, "  - a": 2, "    1. a": 3, "> - a": 2, "- - a": 2, "\t- a": 3,
		"-": 1, "---": 0, "**a**": 0, "-a": 0, "1.5": 0, "[^1]: a": 1, "[a]: b": 0,
		strings.Repeat(" ", 200) + "code": 0, "": 0, "   ": 0,
	} {
		if n, _ := containers([]byte(line)); n != want {
			t.Errorf("%q: %d, want %d", line, n, want)
		}
	}
}

// Time ends a merge too.
func TestAMergeThatIsLateAsks(t *testing.T) {
	t.Parallel()
	w := newWork()
	w.until = time.Now().Add(-time.Second) // the clock of Windows moves in steps
	if _, ok := mergeTextIn(w, "One.\n\nTwo.\n", "One!\n\nTwo.\n", "One.\n\nTwo!\n"); ok {
		t.Error("merged")
	}
}
