package space

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// --- merging a save with what others saved meanwhile -----------------------------
//
// A save whose base the file has left for another reason than the service's own
// rewrites (rebase.go) is merged with the file: engine/merge.Save, which says no
// wherever a person has to look, and then the save is the *ConflictError it
// would be without this. Nothing here runs for a save whose base is current.
// The merge is made without the space's lock, and made again when the file has
// changed by the time the save has the lock: a page that takes long to merge
// holds up nobody but its own writer.
//
// The merge needs the text both sides started from. A rev is the id of a Git
// blob, so a base that was committed is read from Git. One text a client goes
// on from never was: what it sent in a save that was merged (Page.TextRev),
// since the file got the merge. That text is kept in a file of the state
// directory for a day, at most keptBases of a page; so is a draft that was shown
// merged (MergeDraft). A base found in neither
// place is a conflict; nothing is guessed.

const (
	keptBases    = 20
	keptBasesFor = 24 * time.Hour
	// A draft on an old base is merged at every store, so the last bases read
	// stay in memory.
	basesInMemory  = 4
	baseMemoryText = 1 << 20
	baseReadTime   = 10 * time.Second
	// How often a save is merged before the person is asked, when the file is
	// another one each time: as many times as mergeTries, and up to mergeTriesMost
	// while all of it has taken less than mergeQuick, as it does for most pages.
	mergeTries     = 4
	mergeTriesMost = 16
	mergeQuick     = time.Second
	// How long a save waits for the merges of others in the same page.
	mergeTurn = 2 * time.Second
)

type mergeBases struct {
	dir string
	// gone are the pages deleted by the change under way (the space's lock).
	gone []string
	// looked is when DropOldBases last looked.
	looked atomic.Int64

	mu  sync.Mutex
	mem []baseText // the one used last at the end
	// anchors are what the texts kept as a base stand on, see anchor.
	anchors map[string]textBase
	// writes are the last saves made here, oldest first, see wrote.
	writes []pageWrite
	// turns are the pages with saves being merged, see turn.
	turns map[string]*mergeTurns
}

// mergeTurns is whose turn it is to merge a save of one page: the one that has
// put something into ch. n are all that have it or wait for it.
type mergeTurns struct {
	ch chan struct{}
	n  int
}

// turn waits until no other save of page id is being merged, and done ends it.
// When several people save one page at the same moment each of their merges
// would otherwise find the file changed by another one, until a person is asked
// for nothing. Only saves that have to be merged with this very page wait, and
// not for longer than mergeTurn: whoever has waited that long goes on without.
func (b *mergeBases) turn(id string) (done func()) {
	b.mu.Lock()
	t := b.turns[id]
	if t == nil {
		t = &mergeTurns{ch: make(chan struct{}, 1)}
		if b.turns == nil {
			b.turns = map[string]*mergeTurns{}
		}
		b.turns[id] = t
	}
	t.n++
	b.mu.Unlock()
	timer := time.NewTimer(mergeTurn)
	defer timer.Stop()
	mine := false
	select {
	case t.ch <- struct{}{}:
		mine = true
	case <-timer.C:
	}
	return func() {
		if mine {
			<-t.ch
		}
		b.mu.Lock()
		if t.n--; t.n == 0 {
			delete(b.turns, id)
		}
		b.mu.Unlock()
	}
}

type baseText struct {
	id, rev string
	data    []byte
}

func openMergeBases(stateDir string) *mergeBases {
	b := &mergeBases{dir: filepath.Join(stateDir, "merge-bases")}
	b.prune("")
	return b
}

func (b *mergeBases) file(id, rev string) string { return filepath.Join(b.dir, id+"-"+rev) }

// keep remembers data, a text of page id that is in no commit, as a base.
// Without it a later save on it is a conflict, so a failure costs a question.
func (b *mergeBases) keep(id string, data []byte) error {
	if !page.ValidID(id) {
		return nil
	}
	if err := os.MkdirAll(b.dir, 0o700); err != nil {
		return err
	}
	name := b.file(id, page.Rev(data))
	// (A page that is opened again and again shows the same text.)
	if fi, err := os.Stat(name); err == nil && time.Since(fi.ModTime()) < time.Hour {
		return nil
	}
	tmp, err := newTempIn(b.dir, data, 0o600)
	if err != nil {
		return err
	}
	if err := osfile.Rename(tmp, name); err != nil {
		os.Remove(tmp)
		return err
	}
	b.prune(id)
	return nil
}

// kept is a text keep has stored, nil when it is not there, too old or damaged.
func (b *mergeBases) kept(id, rev string) []byte {
	if !page.ValidID(id) {
		return nil
	}
	name := b.file(id, rev)
	fi, err := os.Stat(name)
	if err != nil || time.Since(fi.ModTime()) > keptBasesFor {
		return nil
	}
	data, err := osfile.ReadFile(name)
	if err != nil || page.Rev(data) != rev {
		return nil
	}
	return data
}

// prune removes the texts that are too old, and the oldest of page id beyond
// keptBases.
func (b *mergeBases) prune(id string) {
	files, err := os.ReadDir(b.dir)
	if err != nil {
		return
	}
	type old struct {
		name string
		at   time.Time
	}
	var own []old
	for _, f := range files {
		fi, err := f.Info()
		if err != nil {
			continue
		}
		if time.Since(fi.ModTime()) > keptBasesFor {
			os.Remove(filepath.Join(b.dir, f.Name()))
		} else if id != "" && strings.HasPrefix(f.Name(), id+"-") {
			own = append(own, old{f.Name(), fi.ModTime()})
		}
	}
	sort.Slice(own, func(i, j int) bool { return own[i].at.After(own[j].at) })
	for i := keptBases; i < len(own); i++ {
		os.Remove(filepath.Join(b.dir, own[i].name))
	}
}

// drop removes the texts of page id.
func (b *mergeBases) drop(id string) {
	files, err := os.ReadDir(b.dir)
	if err != nil {
		return
	}
	for _, f := range files {
		if strings.HasPrefix(f.Name(), id+"-") {
			os.Remove(filepath.Join(b.dir, f.Name()))
		}
	}
}

// dropBasesOfDeleted ends a change: the texts kept of the pages it deleted go,
// unless it was undone. Hold the space lock.
func (s *Space) dropBasesOfDeleted() {
	gone := s.mb.gone
	s.mb.gone = nil
	for _, id := range gone {
		if !s.idx.HasID(id) {
			s.mb.drop(id)
		}
	}
}

// DropOldBases removes the texts kept for merging that are older than a day.
// It looks at most once an hour, so that it can be called at every pass over
// the open spaces; a space that is opened looks by itself.
func (s *Space) DropOldBases() {
	if s.mb == nil {
		return
	}
	now := time.Now()
	last := s.mb.looked.Load()
	if now.Sub(time.Unix(0, last)) < time.Hour || !s.mb.looked.CompareAndSwap(last, now.UnixNano()) {
		return
	}
	s.mb.prune("")
}

func (b *mergeBases) recall(id, rev string) []byte {
	b.mu.Lock()
	defer b.mu.Unlock()
	for i, t := range b.mem {
		if t.id == id && t.rev == rev {
			b.mem = append(append(b.mem[:i:i], b.mem[i+1:]...), t)
			return t.data
		}
	}
	return nil
}

func (b *mergeBases) remember(id, rev string, data []byte) {
	if len(data) > baseMemoryText {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.mem) >= basesInMemory {
		b.mem = b.mem[1:]
	}
	b.mem = append(b.mem[:len(b.mem):len(b.mem)], baseText{id, rev, data})
}

// needMerge is a save that found, under the lock, that it has to be merged with
// the file as it is now: that is done outside the lock, and the save made again.
type needMerge struct{ current *Page }

func (*needMerge) Error() string { return "the save has to be merged first" }

// preparedMerge is a save merged with page file rel as it was at rev; merged is
// nil when the person has to be asked.
type preparedMerge struct {
	rel, rev string
	merged   *mergedSave
	from     *MergedFrom
}

// prepareMerge merges a save with the page's file as it is now.
func (s *Space) prepareMerge(by Author, id, baseRev string, meta page.Meta, body string) (*preparedMerge, error) {
	rel, data, _, err := s.load(id, true)
	if err != nil {
		return nil, err
	}
	p := &preparedMerge{rel: rel, rev: page.Rev(data)}
	m, ok, err := s.mergeSave(id, rel, baseRev, s.mergeBase(id, baseRev), data, meta, body)
	if err != nil {
		return nil, err
	}
	if ok {
		p.merged = &m
		p.from = s.mb.mergedFrom(by, id, p.rev, baseRev, page.Rev(m.sent))
	}
	return p, s.stepped("save merged")
}

// mergeBase is page id's file as it was at rev, nil when it is not known. It
// never waits for the network: a text a partial clone does not have is not known.
func (s *Space) mergeBase(id, rev string) []byte {
	if len(rev) != 40 || !isCommitID(rev) || s.cm == nil {
		return nil
	}
	if data := s.mb.recall(id, rev); data != nil {
		return data
	}
	data := s.mb.kept(id, rev)
	if data == nil {
		ctx, cancel := context.WithTimeout(s.ctx, baseReadTime)
		defer cancel()
		repo := s.cm.git.r()
		// Any blob of the repository can be named: its size is asked first.
		sizes, err := repo.BlobSizes(ctx, []string{rev})
		if err != nil {
			s.log.Warn("could not look for the base of a save; the person is asked", "error", err)
			return nil
		}
		if size, ok := sizes[rev]; !ok || size > merge.MaxText {
			return nil
		}
		got, err := repo.ReadBlobsByID(ctx, []string{rev})
		if err != nil {
			s.log.Warn("could not read the base of a save; the person is asked", "error", err)
			return nil
		}
		data = got[rev]
	}
	if page.Parse(data).Meta().ID() != id {
		return nil // a file of another page
	}
	s.mb.remember(id, rev, data)
	return data
}

// mergedSave is a save brought onto the file as it is now.
type mergedSave struct {
	meta page.Meta
	body string
	// sent is the page file as the caller's header and body make it on their
	// base: what the caller goes on from.
	sent []byte
}

// mergeSave merges the header and body of a save based on the text base (at
// baseRev) with data, the page's file now, at rel. ok is false when the person
// has to be asked. Nothing is written.
func (s *Space) mergeSave(id, rel, baseRev string, base, data []byte, reqMeta page.Meta, body string) (m mergedSave, ok bool, err error) {
	if base == nil || page.Newer(base) || page.Newer(data) {
		return m, false, nil
	}
	theirs := page.Parse(base)
	meta, err := saveMeta(id, theirs.Meta(), reqMeta)
	if err != nil {
		return m, false, err
	}
	if !page.MetaEqual(meta, theirs.Meta()) {
		if err := theirs.SetMeta(meta); err != nil {
			return m, false, invalidf("%v.", err)
		}
	}
	theirs.SetBody(body)
	m.sent = theirs.Bytes()
	// What the service writes by itself (links rewritten since the base, the
	// ids it gives links) is nobody's edit: both have it.
	steps := s.rb.chain(id, baseRev)
	own := func(data []byte) *page.Doc { return page.Parse(s.withIDs(rel, s.rebaseFile(steps, data))) }
	m.meta, m.body, ok = merge.Save(own(base), page.Parse(data), own(m.sent))
	return m, ok, nil
}

// MergedDraft is a draft merged with the page's file as it is at Rev. TextRev
// is the rev of the file as Meta and Body make it: what a text typed on top of
// them is based on, once the draft has been saved.
type MergedDraft struct {
	Rev, TextRev string
	Meta         page.Meta
	Body         string
}

// MergeDraft is Rebase for a draft whose base the file has left because someone
// changed it: what saving the draft would make of it, or nil when a person has
// to be asked. Nothing of the page is written. show says that somebody is given
// the merged text to type on: the text is kept as a base, since the draft may be
// saved behind their back, and on a file that has changed once more.
func (s *Space) MergeDraft(id, baseRev string, meta page.Meta, body string, show bool) *MergedDraft {
	rel, data, _, err := s.load(id, true)
	if err != nil {
		return nil
	}
	rev := page.Rev(data)
	if rev == baseRev {
		return nil
	}
	m, ok, err := s.mergeSave(id, rel, baseRev, s.mergeBase(id, baseRev), data, meta, body)
	if err != nil || !ok {
		return nil
	}
	doc := page.Parse(data)
	if !page.MetaEqual(m.meta, doc.Meta()) {
		if err := doc.SetMeta(m.meta); err != nil {
			return nil
		}
	}
	doc.SetBody(m.body)
	text := doc.Bytes()
	d := &MergedDraft{Rev: rev, TextRev: page.Rev(text), Meta: m.meta, Body: m.body}
	if show && d.TextRev != rev {
		if err := s.mb.keep(id, text); err != nil {
			s.log.Warn("could not keep the text of a merged draft; the person is asked", "page", id, "error", err)
			return nil
		}
		s.mb.anchor(id, d.TextRev, textBase{base: rev})
	}
	return d
}

// HasText is the page as its file is now, and whether that has all that a text
// based on baseRev says: a save of it would change nothing. TextRev and Merged
// are then those of the answer to such a save, and what is typed on the text
// can be based on TextRev.
func (s *Space) HasText(id, baseRev string, meta page.Meta, body string) (*Page, bool, error) {
	if p, same, err := s.Equivalent(id, baseRev, meta, body); err != nil || same {
		return p, same, err
	}
	rel, data, mtime, err := s.load(id, true)
	if err != nil {
		return nil, false, err
	}
	p := s.pageFrom(rel, data, mtime)
	m, ok, err := s.mergeSave(id, rel, baseRev, s.mergeBase(id, baseRev), data, meta, body)
	if err != nil || !ok {
		return p, false, err
	}
	doc := page.Parse(data)
	if !page.MetaEqual(m.meta, doc.Meta()) {
		return p, false, nil
	}
	doc.SetBody(m.body)
	if !bytes.Equal(s.withIDs(rel, doc.Bytes()), data) {
		return p, false, nil
	}
	s.standsFor(p, m.sent, baseRev)
	p.Merged = p.TextRev != p.Rev
	return p, true, nil
}

// standsFor sets the TextRev of p, the answer to a text that made the file sent,
// and keeps that as a base unless it is the file or the base that was found.
func (s *Space) standsFor(p *Page, sent []byte, baseRev string) {
	p.TextRev = page.Rev(sent)
	if p.TextRev == p.Rev || p.TextRev == baseRev {
		return
	}
	if err := s.mb.keep(p.ID, sent); err != nil {
		s.log.Warn("could not keep the text of a draft; what is typed on it may have to be chosen", "error", err)
	}
}

// TextAt is the header and body of page id's file as it was at rev; ok is false
// when that text is not known any more (see mergeBase). It is what somebody who
// sends a text based on rev was given.
func (s *Space) TextAt(id, rev string) (meta page.Meta, body string, ok bool) {
	_, data, _, err := s.load(id, true)
	if err != nil {
		return nil, "", false
	}
	if page.Rev(data) != rev {
		if data = s.mergeBase(id, rev); data == nil {
			return nil, "", false
		}
	}
	doc := page.Parse(data)
	return doc.Meta(), doc.Body, true
}
