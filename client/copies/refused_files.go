package copies

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// Sending what a copy without Git has, so that nothing the server refuses holds
// back the rest.
//
// What is not sent goes in parts, each a change of its own that is settled before
// the next is written down. What belongs together is in one part: files that take
// each other's places, a page with the attachments it shows, a file that is only
// listed here with the place it was moved from; and a moved folder, where that is
// not too large for a part.
//
// A refusal never says that the change was not made: the server is asked for its id
// first. When it was not, it is on its way no more, what it held is unsent as
// before, with whatever was typed since, and
//
//	a file is named                 it is held, with what belongs to it, and the
//	                                rest goes
//	the change is too large, or     it is divided, until the file is found; that is
//	no file is named                held then
//	the server does not have what   what is unsent begins from what the server has
//	a file began from               now (filestore.Rebase), and goes
//	the bytes of a file do not      its group waits, for longer each time, and the
//	get through                     rest goes: they go ahead, and the change is
//	                                written down when the server has them
//	the server has no room          only deletions go, until something changes here
//	                                or a day has passed: then the least there is goes
//	                                first, and the rest when that was taken
//
// What is before the server may refuse a change for its size as well (refusalOf).
//
// Held is a content at a path (Held.Blob): another one is tried, and by hand
// everything is.

// maxHeld is how many files one sync learns from the server that it does not take.
// After the second the parts are halved each time, so that the others get through.
const maxHeld = 20

// roomAgain is how long after the server had no room it is tried again, with nothing
// changed here: room is made elsewhere too, and nobody says so.
const roomAgain = 24 * time.Hour

// maxAhead is about how much is staged for one change, when it has more than one
// file.
const maxAhead = 16 << 20

// sending is one sync's sending.
type sending struct {
	s      *Service
	r      row
	up     Upstream
	sp     *space.Space
	st     receiver
	byHand bool
	fetch  bool // the server may be asked what it has

	// The most of one part. Its groups are divided only when divide is set, or one is
	// more than any change can have.
	files  int
	text   int64
	divide bool
	// staged are the files of which the server has the bytes, by their Git ids, with
	// their SHA-256; "" for one that goes as text.
	staged map[string]string
	// noFiles: the bytes of files are not sent now, late is why, nil when it is not
	// time to try yet.
	noFiles bool
	late    error
	// todo are the files to be sent, nil before the first part. What is written
	// after that is left for the next sync, or one would never end.
	todo map[string]bool
	// whole: the part is one group, which was not divided.
	whole    bool
	refused  []Held // by the server
	learned  int    // how many files that were
	refusals int    // and of the change as a whole
	held     []Held // everything that does not go, as of the last part
	looked   bool   // held says something
	full     error  // the server has no room: only deletions go
	said     bool   // it has said so now, and not only the last time
	freed    bool   // some went since
	probe    bool   // it had none a day ago: the next part is the least there is
}

// run settles the change that is on its way, and sends what is not sent.
func (p *sending) run(ctx context.Context) (err error) {
	defer func() {
		if p.looked {
			if e := p.s.update(context.WithoutCancel(ctx), p.r.ID, func(r *row) { r.Held = p.held }, nil); err == nil {
				err = e
			}
		}
	}()
	on, err := p.sent(ctx)
	if err != nil {
		return err
	}
	p.s.setSending(p.r.ID, len(on) > 0)
	for _, c := range on {
		if err := p.deliver(ctx, c); err != nil {
			return err
		}
	}
	p.noFiles = p.noFiles || p.s.filesWait(p.r.ID, p.byHand)
	if slices.ContainsFunc(p.r.Held, func(h Held) bool { return h.Reason == HeldTooLarge || h.Reason == HeldType || h.Reason == HeldContent }) {
		p.refreshLimit(ctx)
	}
	if err := p.noRoomStill(ctx); err != nil {
		return err
	}
	if err := p.parts(ctx); err != nil {
		return err
	}
	if p.said && !p.freed {
		mark, err := p.st.Mark(ctx)
		if err != nil {
			return err
		}
		p.quotaAt(mark)
	}
	return p.full
}

// parts sends what is not sent, part by part, until nothing more can go.
func (p *sending) parts(ctx context.Context) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		id := randomID()
		var c []filestore.Change
		var again []filestore.Name
		var ahead []*unsentItem
		// Under the space's lock: no change is half made then, which may be taken back.
		if err := p.sp.WhileStill(ctx, func() error {
			paths, bytes, unsure, err := p.part(ctx)
			if again, ahead = unsure, bytes; err != nil || len(again)+len(ahead) > 0 || len(paths) == 0 {
				return err
			}
			if err := p.st.Send(context.WithoutCancel(ctx), id, paths); err != nil {
				return err
			}
			c, err = p.st.Sent(ctx)
			return err
		}); err != nil {
			return err
		}
		if len(again) > 0 {
			if err := p.beginAgain(ctx, again, "", errors.New("what the server has of some pages cannot be found out")); err != nil {
				return err
			}
			continue
		}
		if len(ahead) > 0 {
			if err := p.sendAhead(ctx, ahead); err != nil {
				return err
			}
			continue
		}
		if len(c) == 0 {
			return nil
		}
		for _, c := range c {
			p.s.setSending(p.r.ID, true)
			p.s.at("send:noted")
			if err := p.deliver(ctx, c); err != nil {
				return err
			}
		}
	}
}

func (p *sending) sent(ctx context.Context) (on []filestore.Change, err error) {
	err = p.sp.WhileStill(ctx, func() (err error) {
		on, err = p.st.Sent(ctx)
		return err
	})
	return on, err
}

func (p *sending) quotaAt(mark string) {
	p.s.mu.Lock()
	defer p.s.mu.Unlock()
	if c := p.s.copies[p.r.ID]; c != nil {
		c.quotaAt, c.quotaDate, c.quotaRan = mark, p.s.now().Round(0), p.s.opt.Running()
	}
}

// noRoomStill finds out whether everything is as it was when the server had no room,
// and that not long ago. Either clock will do: the one that nobody sets may stand
// while a phone sleeps, and a wrong date costs one small part.
func (p *sending) noRoomStill(ctx context.Context) error {
	p.s.mu.Lock()
	at, long := "", false
	if c := p.s.copies[p.r.ID]; c != nil {
		at = c.quotaAt
		long = p.s.now().Round(0).Sub(c.quotaDate) >= roomAgain || p.s.opt.Running()-c.quotaRan >= roomAgain
	}
	p.s.mu.Unlock()
	if at == "" || p.byHand {
		return nil
	}
	mark, err := p.st.Mark(ctx)
	if err != nil {
		return err
	}
	switch {
	case mark != at:
		p.quotaAt("")
	case long:
		p.probe = true
	default:
		p.full = errQuota
	}
	return nil
}

// refreshLimit asks for the server's rules on a file, which may be others by now.
func (p *sending) refreshLimit(ctx context.Context) {
	in, err := p.up.Info(ctx, p.r.Space)
	if err != nil || sameRules(p.r, in) {
		return // what follows meets the same
	}
	if err := p.s.update(ctx, p.r.ID, func(r *row) { r.MaxFile, r.Types = in.MaxFile, in.AttachmentTypes }, nil); err != nil {
		p.s.log.Warn("the server's rules on a file could not be noted", "error", err)
		return
	}
	p.r.MaxFile, p.r.Types = in.MaxFile, in.AttachmentTypes
}

// --- the next part --------------------------------------------------------------

// unsentItem is an unsent file while a part is put together.
type unsentItem struct {
	filestore.UnsentFile
	at     string // where it is, or was
	reason string
	limit  int64
}

func nameOf(page, path string) string { return cmp.Or(page, "f:"+path) }

func (i *unsentItem) name() string { return nameOf(i.Page, i.at) }

// deleted says that a deletion is all there is to send.
func (i *unsentItem) deleted() bool { return i.Path == "" }

// ahead is what goes before the change, in requests of its own.
func (i *unsentItem) ahead() int64 {
	if i.InFolder {
		return i.Size
	}
	return 0
}

// attached says that it is an attachment with a new content, whose bytes may have to
// go ahead.
func (i *unsentItem) attached() bool {
	return i.Page == "" && !i.deleted() && !i.Listed && i.Blob != i.FromBlob && strings.HasPrefix(i.Path, space.AssetsDir+"/")
}

// needsBytes says that the server is not known to have its bytes.
func (p *sending) needsBytes(i *unsentItem) bool {
	_, has := p.staged[i.Blob]
	return i.attached() && !has
}

// textSize is what of it counts for the limit on a change.
func (i *unsentItem) textSize() (n int64) {
	if !i.deleted() && !i.Listed && !i.InFolder {
		n = i.Size
	}
	if i.Change != "" {
		n += i.FromSize
	}
	return n
}

// joined puts things that belong together into one set.
type joined []int

func newJoined(n int) joined {
	j := make(joined, n)
	for i := range j {
		j[i] = i
	}
	return j
}

func (j joined) root(i int) int {
	for j[i] != i {
		j[i] = j[j[i]]
		i = j[i]
	}
	return i
}

func (j joined) join(a, b int) {
	if a, b = j.root(a), j.root(b); a != b {
		j[max(a, b)] = min(a, b)
	}
}

// part picks the paths of the next change, none when nothing more can go. ahead are
// those of its files whose bytes have to go first; then it is asked again. unsure
// are files of which it is not confirmed what the server has: they have to begin
// again first, and nothing goes before that.
func (p *sending) part(ctx context.Context) (paths []string, ahead []*unsentItem, unsure []filestore.Name, err error) {
	files, err := p.st.UnsentFiles(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	var items []*unsentItem
	for _, f := range files {
		// One that cannot be read stays. The others do not wait for it.
		if at := cmp.Or(f.Path, f.From); at != "" && f.Record == "" {
			items = append(items, &unsentItem{UnsentFile: f, at: at})
		}
	}
	if p.todo == nil {
		p.todo = map[string]bool{}
		for _, i := range items {
			p.todo[i.name()] = true
		}
	}
	for _, i := range items {
		p.reasonFor(i)
	}
	groups, err := p.together(ctx, items)
	if err != nil {
		return nil, nil, nil, err
	}
	p.holdGroups(items, groups)
	for _, i := range items {
		if i.reason == "" && p.todo[i.name()] && i.From != "" && i.Commit == "" && p.fetch {
			unsure = append(unsure, filestore.Name{Page: i.Page, Path: i.at})
		}
	}
	if len(unsure) > 0 {
		return nil, nil, unsure, nil
	}
	for _, i := range p.fit(items, groups) {
		paths = append(paths, i.at)
		if p.needsBytes(i) {
			ahead = append(ahead, i)
		}
	}
	slices.Sort(paths)
	return slices.Compact(paths), ahead, nil, nil
}

// reasonFor finds out what can be known without the server about whether it takes
// a file. A name that some systems cannot store is the server's to judge: it has
// folders of such names, and takes what is written in them.
func (p *sending) reasonFor(i *unsentItem) {
	hold := func(why string, limit int64) { i.reason, i.limit = why, limit }
	if why := neverSent(i.at); why != "" {
		hold(why, 0)
		return
	}
	earlier := p.refused
	if !p.byHand {
		earlier = slices.Concat(p.refused, p.r.Held)
	}
	for n, h := range earlier {
		if h.Path != i.at || h.Blob != i.Blob {
			continue
		}
		if n < len(p.refused) || h.Reason == HeldRefused || contentStays(h, p.r.Types) || h.Reason == HeldTooLarge && (h.Limit == p.r.MaxFile || h.Limit == maxPartText || h.Limit == 0) {
			hold(h.Reason, h.Limit)
			return
		}
	}
	if i.deleted() {
		return
	}
	if i.InFolder {
		if fi, err := os.Lstat(filepath.Join(p.sp.Root(), filepath.FromSlash(i.Path))); errors.Is(err, fs.ErrNotExist) || err == nil && fi.Size() != i.Size {
			hold(HeldMissing, 0) // only a broken disk loses it
			return
		}
	}
	if i.attached() && !takes(p.r.Types, i.Path) {
		hold(HeldType, 0)
		return
	}
	switch limit := p.r.MaxFile; {
	case i.Page == "" && space.IsPagePath(i.Path):
		hold(HeldPage, 0) // without an id, or with that of another one
	case limit > 0 && i.Size > limit && i.Blob != i.FromBlob && (i.From == "" || i.Size >= i.FromSize): // one that is over it may get smaller
		hold(HeldTooLarge, limit)
	}
}

// together finds what has to be in one part.
func (p *sending) together(ctx context.Context, items []*unsentItem) (joined, error) {
	g := newJoined(len(items))
	leaves, comes := map[string][]int{}, map[string][]int{} // by path
	source := map[string][]int{}                            // deletions of what is no page, by content
	files := false
	for n, i := range items {
		if i.From != "" {
			leaves[page.NameKey(i.From)] = append(leaves[page.NameKey(i.From)], n)
		}
		if i.Path != "" {
			comes[page.NameKey(i.Path)] = append(comes[page.NameKey(i.Path)], n)
		}
		if i.Page == "" && i.deleted() {
			source[i.FromBlob] = append(source[i.FromBlob], n)
		}
		files = files || i.Page == "" && !i.deleted() && path.Base(i.Path) != ".gitkeep"
	}
	for k, in := range comes {
		for _, n := range in {
			for _, o := range leaves[k] {
				g.join(n, o)
			}
			// A file where a folder was, or the other way round.
			for d := path.Dir(k); d != "."; d = path.Dir(d) {
				for _, o := range leaves[d] {
					g.join(n, o)
				}
			}
		}
	}
	for k, out := range leaves {
		for d := path.Dir(k); d != "."; d = path.Dir(d) {
			for _, n := range comes[d] {
				for _, o := range out {
					g.join(n, o)
				}
			}
		}
	}
	for n, i := range items {
		if !i.Listed {
			continue
		}
		if left := source[i.Blob]; i.Page == "" && i.From == "" && len(left) > 0 {
			g.join(n, left[0])
			source[i.Blob] = left[1:]
			continue
		}
		if i.reason == "" {
			i.reason = HeldMissing
		}
		if left := source[i.Blob]; len(left) > 0 {
			g.join(n, left[0]) // or the server would lose the one there is
		}
	}
	if files {
		return g, p.withFiles(ctx, items, g)
	}
	return g, nil
}

// withFiles joins pages with the files they show, which are few.
func (p *sending) withFiles(ctx context.Context, items []*unsentItem, g joined) error {
	at := map[string]int{}
	for n, i := range items {
		if i.Page == "" && !i.deleted() {
			at["path:"+index.RefKey(i.Path)] = n
		}
	}
	for part := range slices.Chunk(slices.Collect(func(yield func(int) bool) {
		for n, i := range items {
			if i.Page != "" && !i.deleted() && i.reason != HeldTooLarge && !yield(n) {
				return
			}
		}
	}), readAtOnce) {
		ids := make([]string, len(part))
		for n, i := range part {
			ids[n] = items[i].Blob
		}
		texts, err := p.st.ReadBlobsByID(ctx, ids)
		if err != nil {
			return err
		}
		for _, n := range part {
			doc := page.Parse(texts[items[n].Blob])
			for _, a := range index.AssetRefs(doc.Body, doc.Meta().Cover(), path.Dir(items[n].Path)) {
				if f, ok := at["path:"+index.RefKey(a)]; ok {
					g.join(n, f)
				}
			}
		}
	}
	return nil
}

// holdGroups holds what belongs to a held file, and notes all of them.
func (p *sending) holdGroups(items []*unsentItem, g joined) {
	bad := map[int]bool{}
	for n, i := range items {
		if i.reason != "" {
			bad[g.root(n)] = true
		}
	}
	p.held, p.looked = nil, true
	for n, i := range items {
		if i.reason == "" && bad[g.root(n)] {
			i.reason = HeldWith
		}
		if i.reason != "" {
			p.held = append(p.held, Held{Path: i.at, Reason: i.reason, Blob: i.Blob, Limit: i.limit})
		}
	}
}

// movedRoot is the folder a file moved with, as from where to where: its paths
// without what both end in. "" is for one that did not move with one.
func movedRoot(from, to string) string {
	a, b := strings.Split(from, "/"), strings.Split(to, "/")
	n := 0
	for n < min(len(a), len(b)) && a[len(a)-1-n] == b[len(b)-1-n] {
		n++
	}
	if from == "" || to == "" || from == to || n == 0 {
		return ""
	}
	return strings.Join(a[:len(a)-n], "/") + "\x00" + strings.Join(b[:len(b)-n], "/")
}

// fit takes as many of the groups as go in one change, in the order of their paths.
func (p *sending) fit(items []*unsentItem, g joined) (part []*unsentItem) {
	// A folder is one too, when it is not too large.
	folders := joined(slices.Clone(g))
	moved := map[string]int{}
	for n, i := range items {
		if m := movedRoot(i.From, i.Path); m != "" && i.reason == "" {
			if o, ok := moved[m]; ok {
				folders.join(n, o)
			} else {
				moved[m] = n
			}
		}
	}
	type size struct {
		files int
		text  int64
		ahead int64
		goes  bool
		bytes bool // of an attachment
	}
	measure := func(j joined) map[int]*size {
		of := map[int]*size{}
		for n, i := range items {
			if i.reason != "" {
				continue
			}
			s := of[j.root(n)]
			if s == nil {
				s = &size{goes: true}
				of[j.root(n)] = s
			}
			s.files++
			s.text += i.textSize()
			s.ahead += i.ahead()
			s.goes = s.goes && (p.full == nil || i.deleted()) && !(p.noFiles && p.needsBytes(i))
			s.bytes = s.bytes || i.attached()
		}
		return of
	}
	bySet, byFolder := measure(g), measure(folders)
	wanted := map[int]bool{} // groups with something to do
	for n, i := range items {
		if i.reason == "" && p.todo[i.name()] && bySet[g.root(n)].goes {
			wanted[g.root(n)] = true
		}
	}
	type set struct {
		size
		in []int
	}
	var sets []*set
	at := map[string]*set{}
	for n, i := range items {
		if i.reason != "" || !wanted[g.root(n)] {
			continue
		}
		k, s := fmt.Sprint("folder ", folders.root(n)), *byFolder[folders.root(n)]
		if s.files > p.files || s.text > p.text {
			k, s = fmt.Sprint("group ", g.root(n)), *bySet[g.root(n)]
		}
		if at[k] == nil {
			at[k] = &set{size: s}
			sets = append(sets, at[k])
		}
		at[k].in = append(at[k].in, n)
	}
	if p.probe && len(sets) > 1 {
		sets = []*set{slices.MinFunc(sets, func(a, b *set) int {
			return cmp.Or(cmp.Compare(a.text+a.ahead, b.text+b.ahead), cmp.Compare(a.files, b.files))
		})}
	}
	// Text does not wait for files, and large ones go in changes of their own, the
	// smallest first: what is staged has little room at the server until its change
	// comes, and one that does not get through holds back what comes after it.
	slices.SortStableFunc(sets, func(a, b *set) int {
		if a.bytes != b.bytes {
			if b.bytes {
				return -1
			}
			return 1
		}
		return cmp.Compare(a.ahead, b.ahead)
	})
	count, text, ahead := 0, int64(0), int64(0)
	take := func(n int) {
		part = append(part, items[n])
		count++
		text += items[n].textSize()
	}
	first := -1
	p.whole = true
	for _, s := range sets {
		if count > 0 && (count+s.files > p.files || text+s.text > p.text || s.bytes != sets[0].bytes || s.ahead > 0 && (ahead == 0 || ahead+s.ahead > maxAhead)) {
			break
		}
		ahead += s.ahead
		if (s.files > p.files || s.text > p.text) && (p.divide || s.files > p.s.partFiles || s.text > maxPartText) {
			// It is more than a change can have: in pieces, a page may get another name.
			// The new files go first, or a page would name one that is refused then.
			slices.SortStableFunc(s.in, func(a, b int) int {
				x, y := items[a].attached(), items[b].attached()
				switch {
				case x == y:
					return 0
				case x:
					return -1
				}
				return 1
			})
			for _, n := range s.in {
				if count > 0 && (count == p.files || text+items[n].textSize() > p.text) {
					break
				}
				take(n)
			}
			p.whole = false
			break
		}
		for _, n := range s.in {
			if first < 0 {
				first = g.root(n)
			}
			p.whole = p.whole && g.root(n) == first
			take(n)
		}
	}
	return part
}

// done notes that the files of a change are at the server. The next part may be
// larger again.
func (p *sending) done(c filestore.Change) {
	p.probe = false
	p.files, p.text = min(2*p.files, p.s.partFiles), min(2*p.text, maxPartText)
	for _, f := range c.Pages {
		p.freed = p.freed || p.full != nil
		delete(p.todo, nameOf(f.Page, cmp.Or(f.Path, f.From)))
		delete(p.staged, f.Blob) // the server has used them up
	}
}

// --- what is refused ------------------------------------------------------------

// made asks which commit of the server's holds a change, "" for none.
func (p *sending) made(ctx context.Context, change string) (commit string, err error) {
	at, err := p.st.Coming(ctx)
	if err != nil {
		return "", err
	}
	known := errors.New("that is all")
	_, err = p.up.Changes(ctx, p.r.Space, space.ChangesRequest{Since: at.Tip, NoText: true, Change: change}, func(st space.ChangesStart) error {
		commit = st.Change
		return known
	}, nil)
	if err != known {
		return "", fmt.Errorf("whether a change was made: %w", cmp.Or(err, errors.New("no answer")))
	}
	return commit, nil
}

// over ends a change without its answer: the server made commit of it, or never made
// it when that is "".
func (p *sending) over(ctx context.Context, c filestore.Change, commit string) error {
	if commit == "" {
		return p.settle(ctx, c.ID)
	}
	// The answer to it cannot be had: what the server has now says as much.
	if err := p.takeAll(ctx); err != nil {
		return err
	}
	if err := p.answered(ctx, c, filestore.Answer{Commit: commit, Old: true}); err != nil {
		return err
	}
	p.s.setSending(p.r.ID, false)
	p.done(c)
	return nil
}

// refusedWith deals with a change that the server does not take. nil means that the
// sending goes on.
func (p *sending) refusedWith(ctx context.Context, c filestore.Change, re *Refusal) error {
	switch re.Status {
	case http.StatusForbidden, http.StatusNotFound, http.StatusUpgradeRequired:
		return re // about the copy, not the change (Service.act)
	}
	if !p.fetch {
		return re
	}
	p.s.at("send:refused")
	commit, err := p.made(ctx, c.ID)
	if err != nil {
		return err
	}
	reused := re.Code == SaysConflict && re.Path == ""
	if commit != "" && reused {
		// The server has the change, and other files in it than there are here.
		return p.beginAgain(ctx, namesOf(c.Pages), c.ID, re)
	}
	if err := p.over(ctx, c, commit); err != nil || commit != "" {
		return err
	}
	switch {
	case re.Code == SaysBaseUnknown || reused:
		return p.beginAgain(ctx, namedIn(c.Pages, re.Files), "", re)
	case re.Status == http.StatusInsufficientStorage:
		if p.full != nil {
			return p.full // it takes no deletions either
		}
		p.full, p.said = fmt.Errorf("%w: %s", errQuota, re.Msg), true
		return nil
	}
	if re.Code == SaysStageExpired {
		return re // it is staged again with the next sync
	}
	if re.Path != "" {
		i := slices.IndexFunc(c.Pages, func(f filestore.OnItsWay) bool { return f.Path == re.Path })
		if i < 0 {
			i = slices.IndexFunc(c.Pages, func(f filestore.OnItsWay) bool { return f.From == re.Path })
		}
		if i >= 0 {
			return p.hold(ctx, re, c.Pages[i])
		}
	}
	switch re.Status {
	case http.StatusBadRequest, http.StatusConflict, http.StatusRequestEntityTooLarge, http.StatusUnsupportedMediaType, http.StatusUnprocessableEntity:
	default:
		return re // about something else than the files
	}
	if re.Code == saysFormUnknown {
		return re
	}
	if len(c.Pages) == 1 || p.whole && re.Status != http.StatusRequestEntityTooLarge {
		return p.hold(ctx, re, c.Pages...)
	}
	p.divide = p.divide || p.whole
	p.halve(c)
	return nil
}

// saysFormUnknown is the refusal of the form of every change.
const saysFormUnknown = "form_unknown"

func (p *sending) settle(ctx context.Context, change string) error {
	if err := p.sp.WhileStill(ctx, func() error { return p.st.Settled(context.WithoutCancel(ctx), change) }); err != nil {
		return err
	}
	p.s.setSending(p.r.ID, false)
	p.s.at("send:dropped")
	return nil
}

// halve makes the next parts half as large as this one was.
func (p *sending) halve(c filestore.Change) {
	text := int64(0)
	for _, f := range c.Pages {
		text += int64(len(f.Text) + len(f.BaseText))
	}
	p.files = max(1, len(c.Pages)/2)
	if text > 1 {
		p.text = min(p.text, max(1, text/2))
	}
}

// hold has files stay here because of a refusal.
func (p *sending) hold(ctx context.Context, re *Refusal, files ...filestore.OnItsWay) error {
	if re.Status == http.StatusRequestEntityTooLarge && re.Path != "" && re.Code != saysTooLargeBefore {
		p.refreshLimit(ctx) // then the others over it are found here
	}
	if re.Code == SaysType {
		p.s.refusedType(ctx, &p.r, re.Allowed) // then the others of such types are found here
	}
	for _, f := range files {
		h := Held{Path: cmp.Or(f.Path, f.From), Reason: HeldRefused, Blob: f.Blob}
		if re.Code == HeldMissing {
			h.Reason = HeldMissing
		}
		switch re.Code {
		case SaysType:
			h.Reason = HeldType
		case SaysContent:
			h.Reason = HeldContent
		}
		if re.Status == http.StatusRequestEntityTooLarge {
			h.Reason = HeldTooLarge
			switch {
			case re.Code == saysTooLargeBefore: // it does not say what it takes
			case re.Path == "":
				h.Limit = maxPartText
			default:
				h.Limit = p.r.MaxFile
			}
		}
		p.refused = append(p.refused, h)
	}
	p.s.log.Info("the server does not take a file of a copy; it stays here", "space", p.r.ID, "code", re.Code, "files", len(files))
	if p.learned++; p.learned > 1 {
		p.files = max(1, p.files/2)
		if n := len(p.todo); n > 0 {
			p.files = min(p.files, max(1, n/2))
		}
	}
	if p.learned >= maxHeld {
		// The rest is learned next time.
		if err := p.s.update(ctx, p.r.ID, func(r *row) { p.held = slices.Concat(p.held, p.refused); r.Held = p.held }, nil); err != nil {
			return err
		}
		return re
	}
	return nil
}

// damaged finds out what became of a change that was on its way and that cannot be
// read. Nothing of it is only there: the records have what is not sent.
func (p *sending) damaged(ctx context.Context, c filestore.Change) error {
	if !p.fetch {
		return errLostChange
	}
	commit, err := p.made(ctx, c.ID)
	if err != nil {
		return err
	}
	p.s.log.Warn("a change that was being sent cannot be read", "space", p.r.ID, "made", commit != "")
	if commit == "" {
		return p.settle(ctx, c.ID)
	}
	return p.beginAgain(ctx, namesOf(c.Pages), c.ID, errLostChange)
}

// namesOf are the names of files of a change, nil for none.
func namesOf(files []filestore.OnItsWay) (out []filestore.Name) {
	for _, f := range files {
		out = append(out, filestore.Name{Page: f.Page, Path: cmp.Or(f.Path, f.From)})
	}
	return out
}

// namedIn are those files of a change that a refusal names, and all when it names
// none of them. Of one that went as a move (changeOf) it is both ends.
func namedIn(files []filestore.OnItsWay, named []RefusedFile) []filestore.Name {
	var out []filestore.OnItsWay
	for _, n := range named {
		for _, f := range files {
			if f.Page != n.Page || f.Page == "" && cmp.Or(f.Path, f.From) != n.Path {
				continue
			}
			out = append(out, f)
			if f.Page != "" || f.Path == "" || f.Text != nil {
				continue
			}
			for _, o := range files {
				if o.Page == "" && o.Path == "" && o.Base == f.Blob {
					out = append(out, o)
				}
			}
		}
	}
	if len(out) == 0 {
		out = files
	}
	return namesOf(out)
}

// takeAll takes in what the server has now.
func (p *sending) takeAll(ctx context.Context) error {
	if p.s.low() {
		return ErrDiskFull
	}
	tip, err := p.s.take(ctx, ctx, p.r, p.up, p.st, func(ctx context.Context) error { return p.s.place(ctx, p.r, p.sp) })
	if err != nil {
		return err
	}
	return p.s.update(ctx, p.r.ID, func(r *row) { r.Shared, r.Looked = tip, tip }, nil)
}

// beginAgain has files begin from what the server has now, and ends change if that
// is not "". why is what is said when it does not help.
func (p *sending) beginAgain(ctx context.Context, files []filestore.Name, change string, why error) error {
	if p.refusals++; p.refusals > maxRefusals {
		return why
	}
	if err := p.takeAll(ctx); err != nil {
		return err
	}
	if err := p.sp.WhileStill(ctx, func() error { return p.st.Rebase(context.WithoutCancel(ctx), files, change) }); err != nil {
		return err
	}
	p.s.at("send:rebased")
	if change != "" {
		p.s.setSending(p.r.ID, false)
	}
	p.todo = nil // the texts that are new pages now go too
	// The files are made what that says.
	return p.s.place(ctx, p.r, p.sp)
}
