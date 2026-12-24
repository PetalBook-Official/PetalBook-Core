package merge

// merge3 merges the lines of ours and theirs, both edits of base, and says
// whether some stretch was changed differently on both sides. A stretch is
// what lies between two base lines that survive unchanged on both sides; in
// such a stretch a side that left it alone yields to the other, two equal
// edits are one, and different edits keep ours and report a conflict. The
// result with conflicts is ours for those stretches and the merge elsewhere.
func merge3(base, ours, theirs []string) (merged []string, conflict bool) {
	ids := make(map[string]int32, len(base)+len(ours)+len(theirs))
	intern := func(lines []string) []int32 {
		out := make([]int32, len(lines))
		for i, l := range lines {
			id, ok := ids[l]
			if !ok {
				id = int32(len(ids))
				ids[l] = id
			}
			out[i] = id
		}
		return out
	}
	b, o, t := intern(base), intern(ours), intern(theirs)
	mo, mt := matchLines(b, o), matchLines(b, t)

	merged = make([]string, 0, len(ours)+len(theirs)-len(base)+8)
	bi, oi, ti := 0, 0, 0
	chunk := func(bj, oj, tj int) {
		bs, os, ts := b[bi:bj], o[oi:oj], t[ti:tj]
		switch {
		case equalIDs(os, ts), equalIDs(bs, ts):
			merged = append(merged, ours[oi:oj]...)
		case equalIDs(bs, os):
			merged = append(merged, theirs[ti:tj]...)
		default:
			conflict = true
			merged = append(merged, ours[oi:oj]...)
		}
	}
	for i := range b {
		if mo[i] < 0 || mt[i] < 0 {
			continue
		}
		chunk(i, mo[i], mt[i])
		merged = append(merged, base[i])
		bi, oi, ti = i+1, mo[i]+1, mt[i]+1
	}
	chunk(len(b), len(o), len(t))
	return merged, conflict
}

func equalIDs(a, b []int32) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// Onto brings what ours changed since base onto theirs, another version of
// base, line by line: where both changed the same lines, ours is taken whole.
// A line ours left alone is the one theirs has.
func Onto(base, ours, theirs string) string {
	if ours == base {
		return theirs
	}
	bl, bnl := splitLines(base)
	ol, onl := splitLines(ours)
	tl, tnl := splitLines(theirs)
	lines, _ := merge3(bl, ol, tl)
	nl, _ := scalar3(bnl, onl, tnl)
	return joinLines(lines, nl)
}
