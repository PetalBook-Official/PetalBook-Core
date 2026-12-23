package merge

// Line diff. matchLines finds a common subsequence of two line sequences (as
// interned ids) and reports it as a map from the lines of a to the lines of b.
//
// It is patience diff with Myers underneath: lines that occur exactly once on
// each side are anchors, the longest increasing run of them is kept, and the
// stretches between anchors are handled the same way again. A stretch with no
// anchor goes to Myers' O(ND) algorithm, with a cap on D so a pathological
// pair of stretches costs bounded memory; past the cap the stretch counts as
// replaced, which can only turn a clean merge into a conflict copy, never
// lose text.

// maxEdits caps the edit distance Myers explores in one stretch.
const maxEdits = 1500

type span struct{ alo, ahi, blo, bhi int }

// matchLines returns out with len(a) entries: out[i] is the index in b that
// line i of a is matched with, or -1.
func matchLines(a, b []int32) []int { return matchLinesIn(nil, a, b) }

// matchLinesIn is matchLines for a merge that may only cost so much: past that,
// what is left counts as replaced.
func matchLinesIn(w *work, a, b []int32) []int {
	out := make([]int, len(a))
	for i := range out {
		out[i] = -1
	}
	work := []span{{0, len(a), 0, len(b)}}
	for len(work) > 0 {
		s := work[len(work)-1]
		work = work[:len(work)-1]
		alo, ahi, blo, bhi := s.alo, s.ahi, s.blo, s.bhi
		for alo < ahi && blo < bhi && a[alo] == b[blo] {
			out[alo] = blo
			alo++
			blo++
		}
		for alo < ahi && blo < bhi && a[ahi-1] == b[bhi-1] {
			ahi--
			bhi--
			out[ahi] = bhi
		}
		if alo == ahi || blo == bhi {
			continue
		}
		if !w.do((ahi - alo + bhi - blo) * 20) {
			break
		}
		anchors := uniqueAnchors(a[alo:ahi], b[blo:bhi])
		if len(anchors) == 0 {
			myers(w, a[alo:ahi], b[blo:bhi], alo, blo, out)
			continue
		}
		pa, pb := alo, blo
		for _, p := range anchors {
			i, j := alo+p[0], blo+p[1]
			out[i] = j
			work = append(work, span{pa, i, pb, j})
			pa, pb = i+1, j+1
		}
		work = append(work, span{pa, ahi, pb, bhi})
	}
	return out
}

// uniqueAnchors returns pairs (i, j) of lines that occur once in a and once in
// b, as the longest chain increasing in both.
func uniqueAnchors(a, b []int32) [][2]int {
	type count struct{ na, nb, pos int32 }
	seen := make(map[int32]*count, len(a))
	for _, id := range a {
		c := seen[id]
		if c == nil {
			c = &count{}
			seen[id] = c
		}
		c.na++
	}
	for j, id := range b {
		if c := seen[id]; c != nil && c.na == 1 {
			c.nb++
			c.pos = int32(j)
		}
	}
	var cand [][2]int
	for i, id := range a {
		if c := seen[id]; c.na == 1 && c.nb == 1 {
			cand = append(cand, [2]int{i, int(c.pos)})
		}
	}
	if len(cand) == 0 {
		return nil
	}
	// Longest increasing subsequence on the b index (patience sorting).
	tails := make([]int, 0, len(cand)) // index into cand of the tail of each pile
	prev := make([]int, len(cand))
	for k, c := range cand {
		lo, hi := 0, len(tails)
		for lo < hi {
			mid := (lo + hi) / 2
			if cand[tails[mid]][1] < c[1] {
				lo = mid + 1
			} else {
				hi = mid
			}
		}
		if lo > 0 {
			prev[k] = tails[lo-1]
		} else {
			prev[k] = -1
		}
		if lo == len(tails) {
			tails = append(tails, k)
		} else {
			tails[lo] = k
		}
	}
	chain := make([][2]int, len(tails))
	k := tails[len(tails)-1]
	for n := len(tails) - 1; n >= 0; n-- {
		chain[n] = cand[k]
		k = prev[k]
	}
	return chain
}

// myers matches a with b (offsets ao, bo are added to the recorded indexes).
func myers(w *work, a, b []int32, ao, bo int, out []int) {
	n, m := len(a), len(b)
	lim := n + m
	if lim > maxEdits {
		lim = maxEdits
	}
	off := lim + 1
	v := make([]int32, 2*lim+3)
	trace := make([][]int32, 0, 16)
	found := -1
search:
	for d := 0; d <= lim; d++ {
		if !w.do(2 * (d + 1)) {
			return
		}
		for k := -d; k <= d; k += 2 {
			var x int
			if k == -d || (k != d && v[off+k-1] < v[off+k+1]) {
				x = int(v[off+k+1])
			} else {
				x = int(v[off+k-1]) + 1
			}
			y := x - k
			for x < n && y < m && a[x] == b[y] {
				x++
				y++
			}
			v[off+k] = int32(x)
			if x >= n && y >= m {
				found = d
				trace = append(trace, append([]int32(nil), v[off-d:off+d+1]...))
				break search
			}
		}
		trace = append(trace, append([]int32(nil), v[off-d:off+d+1]...))
	}
	if found < 0 {
		return
	}
	x, y := n, m
	for d := found; d > 0; d-- {
		vp := trace[d-1]
		k := x - y
		var pk int
		if k == -d || (k != d && vp[k-1+d-1] < vp[k+1+d-1]) {
			pk = k + 1
		} else {
			pk = k - 1
		}
		px := int(vp[pk+d-1])
		py := px - pk
		for x > px && y > py {
			x--
			y--
			out[ao+x] = bo + y
		}
		x, y = px, py
	}
	for x > 0 && y > 0 {
		x--
		y--
		out[ao+x] = bo + y
	}
}
