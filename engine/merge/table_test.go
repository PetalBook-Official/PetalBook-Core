package merge

import (
	"strings"
	"testing"
)

// A row says what its columns are only together with the head of its table: a
// row written under one head is not put under another.
func TestARowIsNotPutUnderAnotherHead(t *testing.T) {
	t.Parallel()
	const base = "| Name | Age |\n| --- | --- |\n| Al | 30 |\n| Bo | 40 |\n"
	const city = "| Name | City |\n| --- | --- |\n| Al | Rome |\n| Bo | Oslo |\n"
	const swapped = "| Age | Name |\n| --- | --- |\n| 30 | Al |\n| 40 | Bo |\n"
	row := base + "| Cy | 50 |\n"
	const renamed = "| Name | Years |\n| --- | --- |\n| Al | 30 |\n| Bo | 40 |\n"
	const right = "| Name | Age |\n| --- | ---: |\n| Al | 30 |\n| Bo | 40 |\n"
	const text = "Before.\n\n"
	for _, c := range []struct{ name, base, ours, theirs, want string }{
		{"a column gone and another in its place, a row added", base, city, row, ask},
		{"columns swapped, a row added", base, swapped, row, ask},
		{"columns swapped, a cell changed", base, swapped, strings.Replace(base, "| 40 |", "| 41 |", 1), ask},
		{"a column renamed, a row added", base, renamed, row, ask},
		{"a column renamed, a row added that is there already", base, renamed, base + "| Bo | 40 |\n", ask},
		{"a column renamed, a row added at the top", base, renamed, strings.Replace(base, "| Al |", "| Cy | 50 |\n| Al |", 1), ask},
		{"the alignment changed, a row added", base, right, row, ask},
		{"in a quote", quoted(base), quoted(city), quoted(row), ask},

		{"both renamed it the same, one added a row", base, renamed, renamed + "| Cy | 50 |\n", renamed + "| Cy | 50 |\n"},
		{"a column renamed, text changed", text + base, text + renamed, "Before!\n\n" + base, "Before!\n\n" + renamed},
		{"nobody touched the head", base, strings.Replace(base, "| 30 |", "| 31 |", 1), row, strings.Replace(row, "| 30 |", "| 31 |", 1)},
		{"nobody touched the head, a row gone", base, strings.Replace(base, "| Al | 30 |\n", "", 1), row, strings.Replace(row, "| Al | 30 |\n", "", 1)},
		{"the head of another table", base + "\nText.\n\n" + swapped, renamed + "\nText.\n\n" + swapped, base + "\nText.\n\n" + swapped + "| 50 | Cy |\n", renamed + "\nText.\n\n" + swapped + "| 50 | Cy |\n"},
	} {
		t.Run(c.name, func(t *testing.T) {
			for _, way := range [][2]string{{c.ours, c.theirs}, {c.theirs, c.ours}} {
				got, ok := mergeText(c.base, way[0], way[1])
				if !ok {
					got = ask
				}
				if got != c.want {
					t.Errorf("got %q, want %q", got, c.want)
				}
			}
		})
	}
}

func quoted(s string) string {
	return "> " + strings.TrimSuffix(strings.ReplaceAll(s, "\n", "\n> "), "> ")
}
