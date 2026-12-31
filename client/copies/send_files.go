package copies

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// One sync of a copy without Git:
//
//	repair   what a change or a taking in left half done is put right
//	settle   a change that was on its way goes again, exactly the same, and its
//	         answer is taken in
//	send     what is not sent is written down as one change, on the disk, and
//	         goes; its answer is taken in. The bytes of attachments go ahead of
//	         that, after all changes that have none (late_files.go)
//	take in  what the server has (take.go)
//
// The server merges page by page, so nothing is fetched before the sending. What
// is written meanwhile is left for the next sync, which it makes due.
//
// The store has all there is to remember. A stop before the answer is taken in
// leaves the change on its way: the server knows it by its id, makes it once, and
// answers as the first time. What is refused is dealt with in refused_files.go, and
// what the server has is taken in all the same.

// errLostChange: what a change that was on its way held cannot be read back.
var errLostChange = errors.New("a change that was being sent cannot be read; what was written stays here")

// syncFiles is sync for an open copy that Options.Stores keeps.
func (s *Service) syncFiles(ctx context.Context, r row, up Upstream, sp *space.Space, v verdict, byHand bool) error {
	st, ok := sp.Taker().(receiver)
	if !ok {
		return errNoReceiver
	}
	s.mu.Lock()
	if c := s.copies[r.ID]; c != nil {
		c.dirty = false // a change from here on sets it again
	}
	s.mu.Unlock()
	defer func() {
		if err := s.lookAside(context.WithoutCancel(ctx), r.ID, nil, v.Fetch); err != nil {
			s.log.Warn("what is kept beside a copy could not be looked through", "space", r.ID, "error", err)
		}
	}()
	var refused, late error
	if v.Send && s.opt.Writes {
		p := &sending{s: s, r: r, up: up, sp: sp, st: st, byHand: byHand, fetch: v.Fetch, files: s.partFiles, text: maxPartText, staged: map[string]string{}}
		refused = s.orFull(ctx, p.run(ctx))
		late = p.late
		s.filesTried(r.ID, late, p.noFiles)
		// Before anything is taken in: what the server keeps apart is in no list of
		// its, and would go from the folder.
		if err := p.toCache(ctx); err != nil && ctx.Err() == nil {
			s.log.Warn("an attachment that was sent is in the folder of its space still", "space", r.ID, "error", err)
		}
		r, _ = s.row(r.ID)
	}
	err := refused
	if !endsSync(ctx, refused) {
		err = cmp.Or(refused, s.takeInto(ctx, r, up, sp, st, v.Fetch, refused == nil && late == nil))
	}
	if err != nil && (refused != nil || !v.Send || !errors.Is(err, ErrDiskFull)) {
		// There may be something to send still.
		s.mu.Lock()
		if c := s.copies[r.ID]; c != nil {
			c.dirty = c.dirty || s.opt.Writes
		}
		s.mu.Unlock()
	}
	if err == nil && late != nil && byHand {
		return &lateFiles{late}
	}
	return err
}

// endsSync says whether nothing more can be asked after a sending that failed
// with err: the rest would meet the same.
func endsSync(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	var re *Refusal
	return ctx.Err() != nil || errors.As(err, new(*Unavailable)) || errors.As(err, new(*Ended)) || errors.As(err, &re) && (re.Status == 404 || re.Status == 426)
}

// deliver sends a change that is written down, and takes the answer in.
func (p *sending) deliver(ctx context.Context, c filestore.Change) error {
	if c.Damaged {
		return p.damaged(ctx, c)
	}
	what, sent := changeOf(c, p.sp.Root())
	if err := p.stage(ctx, what); err != nil {
		if re := refusalOf(err); re != nil && (re.Status == http.StatusRequestEntityTooLarge || re.Code == HeldMissing) {
			return p.refusedWith(ctx, c, re)
		}
		return p.withoutBytes(ctx, c, err)
	}
	p.s.at("send:staged")
	got, err := p.up.Apply(ctx, p.r.Space, what)
	if err != nil {
		if re := refusalOf(err); re != nil {
			return p.refusedWith(ctx, c, re)
		}
		return err
	}
	p.s.at("send:answered")
	a := filestore.Answer{Commit: got.Commit, Files: answerTo(c, sent, got.Files)}
	if err := p.answered(ctx, c, a); err != nil {
		return err
	}
	p.done(c)
	p.s.mu.Lock()
	if c := p.s.copies[p.r.ID]; c != nil {
		c.sending = false
		if len(got.Conflicts) > 0 {
			c.conflicts, c.conflictPages = len(got.Conflicts), got.Conflicts
		}
	}
	p.s.mu.Unlock()
	p.s.at("send:settled")
	return nil
}

// saysTooLargeBefore is the Code of a Refusal that is not the server's: something
// before it, a proxy, takes no request of that size.
const saysTooLargeBefore = "too_large_before_the_server"

// refusalOf is the refusal of a change that err is, nil for none. A proxy's is one
// too, or the same would be sent again for good. Whether the change was made it does
// not say, but that is asked of the server after any (refusedWith).
func refusalOf(err error) *Refusal {
	var re *Refusal
	var u *Unavailable
	if errors.As(err, &re) {
		return re
	} else if errors.As(err, &u) && u.TooLarge {
		return &Refusal{Status: http.StatusRequestEntityTooLarge, Code: saysTooLargeBefore, Msg: u.Err.Error()}
	}
	return nil
}

// stage sends ahead what is no text and did not go yet, as a change can only have its
// sum. A refusal names the file.
func (p *sending) stage(ctx context.Context, c Change) error {
	for i := range c.Files {
		f := &c.Files[i]
		if f.File != "" {
			sum, ok := p.staged[f.Blob]
			if !ok {
				var err error
				if sum, err = p.stageFile(ctx, f.Path, f.File, f.Blob); err != nil {
					return err
				}
			}
			f.SHA256 = sum
			continue
		}
		if f.Page != "" || f.Data == nil || utf8.Valid(f.Data) {
			continue
		}
		sum, err := p.stageData(ctx, f.Path, f.Data)
		if err != nil {
			return err
		}
		f.SHA256, f.Data = sum, nil
	}
	return nil
}

// stageData sends the bytes of the file at path ahead, if they did not go yet.
func (p *sending) stageData(ctx context.Context, path string, data []byte) (string, error) {
	h := sha256.Sum256(data)
	sum := hex.EncodeToString(h[:])
	if slices.Contains(slices.Collect(maps.Values(p.staged)), sum) {
		return sum, nil
	}
	return sum, named(p.up.Stage(ctx, sum, int64(len(data)), func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(data)), nil }), path)
}

// stageFile is stageData for a file that is not in memory.
func (p *sending) stageFile(ctx context.Context, path, file, blob string) (string, error) {
	sum, size, err := sumsOf(file, blob)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, errOtherContent) {
		return "", &Refusal{Status: http.StatusUnprocessableEntity, Code: HeldMissing, Msg: "the file is not on this device any more", Path: path}
	} else if err != nil {
		return "", err
	}
	return sum, named(p.up.Stage(ctx, sum, size, func() (io.ReadCloser, error) { return osfile.Open(file) }), path)
}

// named has a refusal say which file it is about.
func named(err error, path string) error {
	if re := refusalOf(err); re != nil {
		about := *re
		about.Path = path
		return &about
	}
	return err
}

// errOtherContent: a file does not hold what it is to hold.
var errOtherContent = errors.New("the file has another content than was noted")

// sumsOf is the SHA-256 and the size of a file whose content has the Git id blob.
func sumsOf(file, blob string) (sum string, size int64, err error) {
	f, err := osfile.Open(file)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return "", 0, err
	}
	h := sha256.New()
	id, err := gitstore.BlobIDFrom(io.TeeReader(f, h), fi.Size())
	if err == nil && id != blob {
		err = errOtherContent
	}
	return hex.EncodeToString(h.Sum(nil)), fi.Size(), err
}

// toCache takes the attachments that were added here, and that the server has now,
// from the folder of the space to where all others of the server are, which go when
// there is no more room. A stop leaves a file in both, and the next sync goes on.
func (p *sending) toCache(ctx context.Context) error {
	var there []gitstore.TreeEntry
	if err := p.sp.WhileStill(ctx, func() (err error) { there, err = p.st.Beside(ctx); return err }); err != nil {
		return err
	}
	a := p.s.accountOf(p.r)
	if a == nil {
		return nil
	}
	for _, e := range there {
		f, err := osfile.Open(filepath.Join(p.sp.Root(), filepath.FromSlash(e.Path)))
		if err == nil {
			err = func() error {
				defer f.Close()
				fi, err := f.Stat()
				if err != nil {
					return err
				}
				return a.cache.add(ctx, p.r.Space, strings.TrimPrefix(e.Path, space.AssetsDir+"/"), fi.Size(), f, nil)
			}()
		}
		if err != nil && !errors.Is(err, errTooLargeToKeep) && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		p.s.at("send:cached")
		if err := p.sp.WhileStill(ctx, func() error { return p.st.LetGo(context.WithoutCancel(ctx), e.Path) }); err != nil {
			return err
		}
	}
	if len(there) > 0 {
		return a.cache.evict(ctx, "")
	}
	return nil
}

// answered has the store take an answer in.
func (p *sending) answered(ctx context.Context, c filestore.Change, a filestore.Answer) error {
	at, err := p.st.Coming(ctx)
	if err != nil {
		return err
	}
	if at.Begun {
		// What an earlier run was placing goes first. It is on the disk already.
		if err := p.s.place(ctx, p.r, p.sp); err != nil {
			return err
		}
		if at, err = p.st.Coming(ctx); err != nil {
			return err
		}
	}
	if at.Tip != c.Tip && at.Tip != a.Commit {
		if a.Old, err = holds(ctx, p.up, p.r.Space, at.Tip, a.Commit); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return p.sp.WhileStill(ctx, func() error { return p.st.Answered(context.WithoutCancel(ctx), c.ID, a) })
}

// changeOf is what goes to the server of a change that is on its way: the same
// each time. A file that is only listed here has no content to send: where it was
// moved, the deletion of the one and the other that is new go as one file, which
// was moved. sent says which file of the change each page went with.
func changeOf(c filestore.Change, root string) (out Change, sent []int) {
	out = Change{ID: c.ID, Files: make([]ChangeFile, 0, len(c.Pages))}
	sent = make([]int, len(c.Pages))
	from := map[string][]int{} // deletions of what is no page, by content
	for i, p := range c.Pages {
		if p.Page == "" && p.Path == "" && p.Base != "" {
			from[p.Base] = append(from[p.Base], i)
		}
	}
	source, moved := map[int]int{}, map[int]bool{}
	for i, p := range c.Pages {
		if left := from[p.Blob]; p.Page == "" && p.Path != "" && p.From == "" && p.Text == nil && !p.InFolder && len(left) > 0 {
			source[i], moved[left[0]], from[p.Blob] = left[0], true, left[1:]
		}
	}
	for i, p := range c.Pages {
		if moved[i] {
			continue
		}
		sent[i] = len(out.Files)
		f := ChangeFile{Page: p.Page, Path: p.Path, Data: p.Text}
		if p.Path == "" {
			f.Path, f.Delete = p.From, true
		}
		if p.InFolder {
			f.File, f.Blob = filepath.Join(root, filepath.FromSlash(p.Path)), p.Blob
		}
		if j, ok := source[i]; ok {
			sent[j] = sent[i]
			p = c.Pages[j]
		}
		switch {
		case p.BaseChange != "":
			f.Base = &space.ApplyBase{Change: p.BaseChange, Commit: p.Commit, Path: p.From, Content: p.BaseText}
		case p.From != "":
			f.Base = &space.ApplyBase{Commit: p.Commit, Path: p.From, Blob: p.Base}
		}
		out.Files = append(out.Files, f)
	}
	return out, sent
}

// answerTo is the answer with a file for each page of the change.
func answerTo(c filestore.Change, sent []int, files []filestore.AnsweredFile) []filestore.AnsweredFile {
	n := 0
	for _, i := range sent {
		n = max(n, i+1)
	}
	if n == len(c.Pages) || n != len(files) {
		return files // the store says what is wrong with it
	}
	out := make([]filestore.AnsweredFile, len(c.Pages))
	for i, p := range c.Pages {
		if out[i] = files[sent[i]]; p.Path == "" && !out[i].Deleted && out[i].Path != p.From {
			out[i] = filestore.AnsweredFile{Deleted: true} // it is elsewhere now
		}
	}
	return out
}

// holds asks whether the commit tip has another one in its history. A server that
// went back to before tip does not know it, and then the other one is the newer.
func holds(ctx context.Context, up Upstream, spaceID, tip, commit string) (bool, error) {
	if tip == "" {
		return false, nil
	}
	in := false
	known := errors.New("that is all")
	_, err := up.Changes(ctx, spaceID, space.ChangesRequest{Since: tip, At: tip, Ask: []string{commit}}, func(st space.ChangesStart) error {
		in = slices.Contains(st.Asked, commit)
		return known
	}, nil)
	if err != known && !saysAtUnknown(err) {
		return false, fmt.Errorf("whether a change is in the copy already: %w", cmp.Or(err, errors.New("no answer")))
	}
	return in, nil
}

// unsentAtStart says what the last run left of a copy without Git, by the names
// of files alone. What cannot be found out may be something.
func (s *Service) unsentAtStart(id string) (unsent, onItsWay bool) {
	if !s.opt.Writes {
		return false, false
	}
	if space.Unfinished(s.opt.Layout.StateDir(id)) != "" {
		unsent = true // the space makes a change of it when it is opened
	}
	st, done := s.store(id)
	defer done()
	l, ok := st.(interface {
		Left() (unsent, onItsWay bool, err error)
	})
	if !ok {
		return unsent, false
	}
	u, w, err := l.Left()
	return unsent || u || err != nil, w
}
