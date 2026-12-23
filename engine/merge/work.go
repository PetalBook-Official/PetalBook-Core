package merge

import (
	"bytes"
	"time"
)

// What one merge of a save may cost before a person is asked instead: steps
// that take about a nanosecond each, and time, for a machine that is slow.
const (
	maxWork = 1 << 30
	maxTime = 10 * time.Second
)

// work counts what a merge has cost. A nil *work has no bound (Merge).
type work struct {
	done, max int64
	until     time.Time
}

func newWork() *work { return &work{max: maxWork, until: time.Now().Add(maxTime)} }

// do adds n steps, and reports whether the merge may go on.
func (w *work) do(n int) bool { return w.spend(int64(n)) }

func (w *work) spend(n int64) bool {
	if w == nil {
		return true
	}
	w.done += n
	return w.done <= w.max
}

// late reports whether the merge has to stop. It is asked between its parts.
func (w *work) late() bool { return w.done > w.max || time.Now().After(w.until) }

// The costs of parsing, measured with goldmark.
const (
	costLine  = 500 // a line, in no list or quote
	costDepth = 150 // more for each list or quote it is in
	costCell  = 200 // a cell of a table, also one a short row is filled up with
)

// parseCost is about what it takes to find the blocks of body, from one pass
// over its bytes and without parsing it. ok is false when lists and quotes are
// nested deeper than maxDepth, as far as that shows in a line: parsing takes
// the square of the depth. (Where it does not show, blocksOf finds out.)
func parseCost(body string) (cost int64, ok bool) {
	src := []byte(body)
	lines, depth := 0, 0
	// Of the lines since the last blank one, which can be one paragraph or
	// table: how many there are, how many can be definitions (each is looked for
	// again from the top of its paragraph), and the most cells in one.
	run, defs, cells := 0, 0, 0
	flush := func() {
		cost += int64(defs)*int64(defs) + int64(run)*int64(cells)*costCell
		run, defs, cells = 0, 0, 0
	}
	for len(src) > 0 {
		line := src
		if i := bytes.IndexByte(src, '\n'); i >= 0 {
			line, src = src[:i], src[i+1:]
		} else {
			src = nil
		}
		lines++
		n, rest := containers(line)
		if n > maxDepth {
			return 0, false
		}
		depth = max(depth, n)
		if len(bytes.TrimSpace(rest)) == 0 {
			flush()
			continue
		}
		run++
		if rest[0] == '[' {
			defs++
		}
		cells = max(cells, bytes.Count(rest, []byte{'|'}))
	}
	flush()
	return cost + int64(len(body)) + int64(lines)*int64(costLine+depth*costDepth), true
}

// containers is how many lists, quotes and footnotes the start of a line can be
// in, and the line after their marks. A list inside another is written at least
// two columns further in.
func containers(line []byte) (n int, rest []byte) {
	marks, col, open := 0, 0, 0
	for i := 0; i < len(line); {
		switch c := line[i]; {
		case c == ' ':
			col++
			i++
			continue
		case c == '\t':
			col += 4 - col%4
			i++
			continue
		case c == '>':
			i++
			// Those before the first mark are of the lines above.
			open = max(open, col/2+1)
		default:
			w := listMark(line[i:])
			if w == 0 {
				return max(open, marks), line[i:]
			}
			i += w
			open = max(open, col/2+1)
			col += w - 1
		}
		marks++
		col++
	}
	return max(open, marks), nil
}

// listMark is how long the mark at the start of b is, that begins a list item
// or a footnote, or 0.
func listMark(b []byte) int {
	n := 0
	switch {
	case b[0] == '-' || b[0] == '+' || b[0] == '*':
		n = 1
	case b[0] >= '0' && b[0] <= '9':
		for n < len(b) && n < 10 && b[n] >= '0' && b[n] <= '9' {
			n++
		}
		if n == len(b) || b[n] != '.' && b[n] != ')' {
			return 0
		}
		n++
	case bytes.HasPrefix(b, []byte("[^")):
		i := bytes.Index(b, []byte("]:"))
		if i < 0 {
			return 0
		}
		return i + 2
	default:
		return 0
	}
	if n < len(b) && b[n] != ' ' && b[n] != '\t' {
		return 0
	}
	return n
}
