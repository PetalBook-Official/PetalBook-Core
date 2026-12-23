package merge

import (
	"fmt"
	"math/rand"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
)

const ask = "\x00ask"

func TestMergeText(t *testing.T) {
	t.Parallel()
	const three = "One.\n\nTwo.\n\nThree.\n"
	const list = "- [ ] milk\n- [ ] bread\n- [ ] eggs\n"
	const table = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |\n"
	const code = "Before.\n\n```go\nx := 1\ny := 2\nz := 3\n```\n\nAfter.\n"
	for _, c := range []struct{ name, base, ours, theirs, want string }{
		{"different paragraphs", three, "One!\n\nTwo.\n\nThree.\n", "One.\n\nTwo.\n\nThree!\n", "One!\n\nTwo.\n\nThree!\n"},
		{"neighbouring paragraphs", three, "One!\n\nTwo.\n\nThree.\n", "One.\n\nTwo!\n\nThree.\n", "One!\n\nTwo!\n\nThree.\n"},
		{"the same paragraph", three, "One.\n\nTwo!\n\nThree.\n", "One.\n\nTwo?\n\nThree.\n", ask},
		{"the same change", three, "One.\n\nTwo!\n\nThree.\n", "One.\n\nTwo!\n\nThree!\n", "One.\n\nTwo!\n\nThree!\n"},
		{"two lines of one paragraph", "a\nb\nc\nd\n", "a!\nb\nc\nd\n", "a\nb\nc\nd!\n", ask},
		{"added after an edited one", three, "One.\n\nTwo.\n\nThree.\n\nFour.\n", "One.\n\nTwo.\n\nThree!\n", "One.\n\nTwo.\n\nThree!\n\nFour.\n"},
		{"added before an edited one", three, "Zero.\n\nOne.\n\nTwo.\n\nThree.\n", "One!\n\nTwo.\n\nThree.\n", "Zero.\n\nOne!\n\nTwo.\n\nThree.\n"},
		{"both add at the end", three, three + "\nFour.\n", three + "\nFive.\n", ask},
		{"both add in different places", three, "One.\n\nNew.\n\nTwo.\n\nThree.\n", three + "\nFive.\n", "One.\n\nNew.\n\nTwo.\n\nThree.\n\nFive.\n"},
		{"deleted and edited", three, "One.\n\nThree.\n", "One.\n\nTwo!\n\nThree.\n", ask},
		{"deleted stays deleted", three, "One.\n\nThree.\n", "One.\n\nTwo.\n\nThree!\n", "One.\n\nThree!\n"},
		{"both moved it", "P.\n\nA.\n\nB.\n\nC.\n\nD.\n", "A.\n\nB.\n\nP.\n\nC.\n\nD.\n", "A.\n\nB.\n\nC.\n\nD.\n\nP.\n", ask},
		{"moved and deleted", "P.\n\nA.\n\nB.\n\nC.\n", "A.\n\nB.\n\nP.\n\nC.\n", "A.\n\nB.\n\nC.\n", ask},
		{"moved with a change and deleted", "P one.\n\nA.\n\nB.\n\nC.\n", "A.\n\nB.\n\nP two.\n\nC.\n", "A.\n\nB.\n\nC.\n", ask},
		{"moved and edited", "P.\n\nA.\n\nB.\n\nC.\n", "A.\n\nB.\n\nP.\n\nC.\n", "P!\n\nA.\n\nB.\n\nC.\n", ask},
		{"added to a deleted section", "Top.\n\n## H\n\nText.\n\n## I\n\nEnd.\n", "Top.\n\n## I\n\nEnd.\n", "Top.\n\n## H\n\nText.\n\nMore.\n\n## I\n\nEnd.\n", ask},
		{"two paragraphs joined, one edited", "a.\n\nb.\n\nc.\n", "a.\nb.\n\nc.\n", "a!\n\nb.\n\nc.\n", ask},

		{"two items of a list", list, "- [x] milk\n- [ ] bread\n- [ ] eggs\n", "- [ ] milk\n- [x] bread\n- [ ] eggs\n", "- [x] milk\n- [x] bread\n- [ ] eggs\n"},
		{"the same item", list, "- [x] milk\n- [ ] bread\n- [ ] eggs\n", "- [ ] oat milk\n- [ ] bread\n- [ ] eggs\n", ask},
		{"an item added below the parent someone deleted", "- p\n  - c\n- z\n", "  - c\n- z\n", "- p\n  - c\n  - d\n- z\n", ask},
		{"an item that would hang elsewhere", "- a\n\nText.\n\n  1. x\n  2. y\n", "Text.\n\n  1. x\n  2. y\n", "- a\n\nText.\n\n  1. x\n  2. y!\n", "Text.\n\n  1. x\n  2. y!\n"},
		{"numbers made new", "1. a\n2. b\n3. c\n", "1. a\n2. n\n3. b\n4. c\n", "1. a\n2. b\n3. c!\n", ask},

		{"two rows", table, strings.Replace(table, "| 1 |", "| 1! |", 1), strings.Replace(table, "| 6 |", "| 6! |", 1), "| a | b |\n| --- | --- |\n| 1! | 2 |\n| 3 | 4 |\n| 5 | 6! |\n"},
		{"a column and a row", table, "| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | |\n| 3 | 4 | |\n| 5 | 6 | |\n", table + "| 7 | 8 |\n", ask},
		{"a column and a cell", table, "| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | |\n| 3 | 4 | |\n| 5 | 6 | |\n", strings.Replace(table, "| 1 |", "| 1! |", 1), ask},
		{"the head goes, a row changes", table, "| 3 | 4 |\n| 5 | 6 |\n", strings.Replace(table, "| 6 |", "| 7 |", 1), ask},

		{"two lines of one code block", code, strings.Replace(code, "x := 1", "x := 9", 1), strings.Replace(code, "z := 3", "z := 9", 1), ask},
		{"code and text", code, strings.Replace(code, "x := 1", "x := 9", 1), strings.Replace(code, "After.", "After!", 1), strings.Replace(strings.Replace(code, "x := 1", "x := 9", 1), "After.", "After!", 1)},
		{"a fence opened around someone's text", three, "```\nOne.\n\nTwo.\n\nThree.\n```\n", "One.\n\nTwo!\n\nThree.\n", ask},
		{"a fence taken away", code, "Before.\n\nx := 1\ny := 2\nz := 3\n\nAfter.\n", strings.Replace(code, "y := 2", "y := 9", 1), ask},
		{"a fence left open above", "One.\n\nTwo.\n\nThree.\n", "```\nOne.\n\nTwo.\n\nThree.\n", "One.\n\nTwo.\n\nThree!\n", ask},
		{"two parts of one formula", "$$\na\n\nb\n\nc\n$$\n", "$$\na!\n\nb\n\nc\n$$\n", "$$\na\n\nb\n\nc!\n$$\n", ask},
		{"a comment opened above", "One.\n\nTwo.\n\nThree.\n", "<!--\nOne.\n\nTwo.\n\nThree.\n", "One.\n\nTwo.\n\nThree!\n", ask},

		{"a footnote made twice", "A.\n\nB.\n\nC.\n\nD.\n", "A[^1].\n\n[^1]: one\n\nB.\n\nC.\n\nD.\n", "A.\n\nB.\n\nC.\n\nD[^1].\n\n[^1]: two\n", ask},
		{"a definition gone that is still named", "A.\n\nB.\n\nC.\n\n[x]: https://a.example\n", "A.\n\nB.\n\nC.\n", "A [x].\n\nB.\n\nC.\n\n[x]: https://a.example\n", ask},

		{"ours did nothing", three, three, "Else.\n", "Else.\n"},
		{"theirs did nothing", three, "Else.\n", three, "Else.\n"},
		{"an empty page filled by both", "", "A.\n", "B.\n", ask},
		{"the end of the last line", "a\n\nb", "a!\n\nb", "a\n\nb\n", "a!\n\nb\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			for _, way := range [][2]string{{c.ours, c.theirs}, {c.theirs, c.ours}} {
				got, ok := mergeText(c.base, way[0], way[1])
				if !ok {
					got = ask
				}
				if got != c.want {
					t.Fatalf("got %q, want %q", got, c.want)
				}
			}
		})
	}
}

func TestSaveMergesTheHeaderByField(t *testing.T) {
	t.Parallel()
	doc := func(header string) *page.Doc {
		return page.Parse([]byte("---\nid: 01JD3K8Q7Z\n" + header + "---\n\nText.\n"))
	}
	base := "title: A\ntags: [x]\ncover: a.png\ncover_position: 20\n"
	for _, c := range []struct{ name, ours, theirs, want string }{
		{"title and tags", strings.Replace(base, "A", "B", 1), strings.Replace(base, "[x]", "[x, y]", 1), "B|x,y"},
		{"the title twice", strings.Replace(base, "A", "B", 1), strings.Replace(base, "A", "C", 1), ask},
		{"tags twice", strings.Replace(base, "[x]", "[x, z]", 1), strings.Replace(base, "[x]", "[x, y]", 1), ask},
		{"a field taken out stays out", strings.Replace(base, "tags: [x]\n", "", 1), strings.Replace(base, "A", "B", 1), "B|"},
		{"taken out and changed", strings.Replace(base, "tags: [x]\n", "", 1), strings.Replace(base, "[x]", "[y]", 1), ask},
		{"a cover and the place of the old one", strings.Replace(base, "a.png", "b.png", 1), strings.Replace(base, "20", "80", 1), ask},
		{"a header that does not read", "title: [\n", base, ask},
	} {
		t.Run(c.name, func(t *testing.T) {
			meta, _, ok := Save(doc(base), doc(c.ours), doc(c.theirs))
			got := meta.Title() + "|" + strings.Join(meta.Tags(), ",")
			if !ok {
				got = ask
			}
			if got != c.want {
				t.Fatalf("got %q, want %q", got, c.want)
			}
		})
	}
}

// Whatever two people do to a page, a merge has every line either wrote, once,
// and none that either deleted.
func TestMergeTextLosesAndDoublesNothing(t *testing.T) {
	t.Parallel()
	r := rand.New(rand.NewSource(1))
	merged, asked := 0, 0
	for round := range 20000 {
		var base []string
		for i := range 3 + r.Intn(8) {
			base = append(base, fmt.Sprintf("p%d", i))
		}
		change := func(who string) []string {
			out := slices.Clone(base)
			for n := range 1 + r.Intn(3) {
				i := 0
				if len(out) > 0 {
					i = r.Intn(len(out))
				}
				switch k := r.Intn(4); {
				case k == 0 || len(out) == 0:
					out = slices.Insert(out, i, fmt.Sprintf("%s new %d", who, n))
				case k == 1:
					out = slices.Delete(out, i, i+1)
				case k == 2:
					out[i] = fmt.Sprintf("%s %s", out[i], who)
				default: // moved
					l := out[i]
					out = slices.Delete(out, i, i+1)
					out = slices.Insert(out, r.Intn(len(out)+1), l)
				}
			}
			return out
		}
		ours, theirs := change("o"), change("t")
		sep := []string{"\n\n", "\n- "}[round%2]
		text := func(ps []string) string {
			if len(ps) == 0 {
				return ""
			}
			return strings.TrimPrefix(sep, "\n") + strings.Join(ps, sep) + "\n"
		}
		got, ok := mergeText(text(base), text(ours), text(theirs))
		if !ok {
			asked++
			continue
		}
		merged++
		n := map[string]int{}
		for _, l := range strings.Split(got, "\n") {
			n[strings.TrimPrefix(l, "- ")]++
		}
		for _, l := range slices.Concat(base, ours, theirs) {
			want := 1
			if inBase := slices.Contains(base, l); inBase && (!slices.Contains(ours, l) || !slices.Contains(theirs, l)) {
				want = 0
			}
			if n[l] != want {
				t.Fatalf("round %d: %q is there %d times, want %d\nbase   %q\nours   %q\ntheirs %q\nmerged %q", round, l, n[l], want, base, ours, theirs, got)
			}
		}
	}
	if merged < 2000 || asked < 2000 {
		t.Fatalf("the test says little: %d merged, %d asked", merged, asked)
	}
}

// A page written to be slow to merge costs a bounded time.
func TestMergeTextOfALongPageIsQuick(t *testing.T) {
	t.Parallel()
	var base, ours, theirs strings.Builder
	for i := range 40000 {
		fmt.Fprintf(&base, "%d\n\n", i%7)
		fmt.Fprintf(&ours, "%d\n\n", i%5)
		fmt.Fprintf(&theirs, "%d\n\n", i%3)
	}
	start := time.Now()
	mergeText(base.String(), ours.String(), theirs.String())
	mergeText(base.String(), "x\n\n"+base.String(), base.String()+"\ny\n")
	if d := time.Since(start); d > 20*time.Second {
		t.Fatalf("took %v", d)
	}
}

func BenchmarkMergeText(b *testing.B) {
	for _, n := range []int{50, 5000} {
		var s strings.Builder
		for i := range n {
			fmt.Fprintf(&s, "Paragraph %d of a page that somebody wrote, long enough to be one.\n\n", i)
		}
		base := s.String()
		b.Run(fmt.Sprint(len(base)), func(b *testing.B) {
			for range b.N {
				mergeText(base, "First.\n\n"+base, base+"Last.\n")
			}
		})
	}
}
