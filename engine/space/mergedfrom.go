package space

// Whose changes a merged save brought into the text. The saves made here are
// remembered, in memory alone, with who made each; the answer goes from one to
// the one before it, from the file as it is back to the base. Where one is
// missing (a change made in another way, or before the space was opened) nothing
// is said. The history is not asked: anybody can write a name into a commit.

import (
	"slices"
	"strings"
	"time"
)

// MergedFrom is whose changes a merge brought in.
type MergedFrom struct {
	// Changes are the others', newest first, one for each person.
	Changes []MergedChange
	// Self: changes of the saver's own, made elsewhere, are among them.
	Self bool
	// At is the time of the newest change, the saver's own included.
	At time.Time
}

// MergedChange is the newest merged change of one person.
type MergedChange struct {
	Name string
	At   time.Time
}

const (
	// keptWrites bounds the saves remembered.
	keptWrites = 2000
	// keptAnchors bounds the bases in no version of a file that are remembered.
	keptAnchors = 1000
)

// pageWrite is a save that made page id's file at old the one at rev.
type pageWrite struct {
	id, old, rev string
	who, name    string
	at           time.Time
}

// personOf tells people apart by the address their changes are made under. What
// follows a "+" may change with the person's name.
func personOf(by Author) string {
	local, domain, _ := strings.Cut(strings.ToLower(by.Email), "@")
	local, _, _ = strings.Cut(local, "+")
	return local + "@" + domain
}

// wrote remembers the save by made that was answered with p and err.
func (s *Space) wrote(by Author, p *Page, err error) {
	if err != nil || p == nil || p.before == "" || p.before == p.Rev || s.mb == nil {
		return
	}
	b := s.mb
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.writes) >= keptWrites {
		b.writes = slices.Delete(b.writes, 0, keptWrites/2)
	}
	b.writes = append(b.writes, pageWrite{p.ID, p.before, p.Rev, personOf(by), by.Name, time.Now().UTC()})
}

// textBase is what a text kept as a base stands on: it has all the file had at
// base, and was saved as the file at saved, "" for one that was not saved.
type textBase struct{ base, saved string }

// anchor remembers that a text kept as a base, at rev, stands on t: it was never
// the file, so no save leads to it.
func (b *mergeBases) anchor(id, rev string, t textBase) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.anchors == nil || len(b.anchors) >= keptAnchors {
		b.anchors = map[string]textBase{}
	}
	b.anchors[id+"-"+rev] = t
}

// mergedFrom is whose changes page id's file at cur has that the text at
// baseRev does not, for a save by by of the text at sent. nil when it is not
// known.
func (b *mergeBases) mergedFrom(by Author, id, cur, baseRev, sent string) *MergedFrom {
	b.mu.Lock()
	defer b.mu.Unlock()
	from := []string{baseRev}
	// The text has these saves of the person's own: a save sent once more is no
	// change made elsewhere.
	had := []string{sent, b.anchors[id+"-"+sent].saved}
	for t, ok := b.anchors[id+"-"+baseRev]; ok && !slices.Contains(from, t.base); t, ok = b.anchors[id+"-"+t.base] {
		from, had = append(from, t.base), append(had, t.saved)
	}
	self := personOf(by)
	f := &MergedFrom{}
	seen := map[string]bool{}
	for _, w := range slices.Backward(b.writes) {
		if slices.Contains(from, cur) {
			break
		}
		if w.id != id {
			continue
		}
		if w.rev != cur {
			return nil
		}
		cur = w.old
		if w.who == self && slices.Contains(had, w.rev) {
			continue
		}
		if f.At.IsZero() {
			f.At = w.at
		}
		switch {
		case w.who == self:
			f.Self = true
		case w.name == "":
			return nil
		case !seen[w.who]:
			seen[w.who] = true
			f.Changes = append(f.Changes, MergedChange{Name: w.name, At: w.at})
		}
	}
	if f.At.IsZero() || !slices.Contains(from, cur) {
		return nil
	}
	return f
}
