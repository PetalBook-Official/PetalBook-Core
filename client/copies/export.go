package copies

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// ErrNotEmpty: an export goes into a folder of its own.
var ErrNotEmpty = errors.New("the folder for the export is not empty")

// ExportUnsent writes what is only on this device to the folder dir, as
// Markdown at the paths it has in the space: the pages and files that differ
// from what the server is known to have, files no commit has, and drafts, each
// as a page of its own that is not public. The folder opens as a space. Nothing
// in the copy changes, and what is kept beside it does not count as told of: whether
// the person saved these files is not known here (ShowedAside). Files that were
// deleted here are not in it: there is nothing to write. Of a copy that is held
// because the server does not have the space it is everything, with the attachments
// that are on this device.
//
// Of a copy without Git there is besides: a page as it was sent, when the change
// has no answer and the page is another now; under Kept what was taken out of the
// space; and under Unreadable the files of what cannot be read, as they are.
//
// Without an error all of it is on the disk. After one nothing of it is left in
// dir, so that it can be tried again.
//
// Of a copy without Git that is still being made it is what one before it had not
// sent (nothingYet). The making stops for that, and goes on later.
func (s *Service) ExportUnsent(ctx context.Context, id, dir string) error {
	r, ok := s.row(id)
	if !ok || s.nothingYet(r) {
		return ErrNoCopy
	}
	if r.State == stateMaking {
		c, _ := s.get(id)
		if c == nil {
			return ErrNoCopy
		}
		if err := s.takeOver(ctx, c); err != nil {
			return err
		}
		defer c.unlock()
		if r, ok = s.row(id); !ok {
			return ErrNoCopy
		}
		s.readyToRead(ctx, r)
	}
	return s.exportUnsent(ctx, r, dir)
}

// readyToRead has the store of a copy that is still being made say what it has: no
// space opens it, and its database may be lost with the row. When that cannot be,
// for want of room say, it may be read all the same. The caller has the copy.
func (s *Service) readyToRead(ctx context.Context, r row) {
	if r.State != stateMaking || s.opt.Stores == nil {
		return
	}
	st, ok := s.opt.Stores(r.ID, s.root(r.ID), s.opt.Layout.StateDir(r.ID), false).(receiver)
	if !ok {
		return
	}
	if c, ok := st.(io.Closer); ok {
		defer c.Close()
	}
	err := st.Begin(ctx, nil)
	if err == nil {
		_, err = st.PutRight(ctx)
	}
	if err != nil {
		s.log.Warn("what a copy has that is still being made could not be put in order", "space", r.ID, "error", err)
	}
}

func (s *Service) exportUnsent(ctx context.Context, r row, dir string) (err error) {
	id := r.ID
	out, err := newExport(dir)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, out.end(err == nil)) }()
	write := func(rel string, fill func(w io.Writer) error) error {
		s.at("export file")
		return out.write(rel, fill)
	}
	var sp *space.Space
	if r.State == stateMaking {
		// Nobody has a space of it.
	} else if open, release, err := s.opt.Manager.AcquireQuiet(ctx, id); err == nil {
		defer release()
		sp = open
	} else if s.opt.Stores == nil {
		return err
	} else {
		// It cannot be opened, for want of room say. It can be read all the same.
		s.log.Warn("a copy is exported without its space being opened", "space", id, "error", err)
	}
	if s.opt.Stores != nil {
		err = s.exportRecords(ctx, r, sp, write)
	} else {
		err = s.exportChanges(ctx, r, sp, write)
	}
	if err != nil {
		return err
	}
	if a := s.accountOf(r); a != nil && r.Gone.last() {
		if err := exportCached(ctx, a.cache, r.Space, write); err != nil {
			return err
		}
	}
	return s.exportDrafts(ctx, id, sp, write)
}

// writeFunc writes one file of an export, at a path that is free or near it.
type writeFunc func(rel string, fill func(w io.Writer) error) error

func (w writeFunc) bytes(rel string, data []byte) error {
	return w(rel, func(to io.Writer) error { _, err := to.Write(data); return err })
}

// export is a folder that is being filled.
type export struct {
	dir  string
	out  *os.Root
	made []string        // the files
	dirs map[string]bool // and the folders they are in, but for dir
}

func newExport(dir string) (*export, error) {
	if list, err := os.ReadDir(dir); err == nil && len(list) > 0 {
		return nil, ErrNotEmpty
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	var above []string // the folders that get a new name in them
	for d := filepath.Clean(dir); d != filepath.Dir(d); d = filepath.Dir(d) {
		if _, err := os.Stat(d); err == nil {
			break
		}
		above = append(above, filepath.Dir(d))
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	for _, d := range above {
		if err := osfile.SyncDir(d); err != nil {
			return nil, err
		}
	}
	out, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &export{dir: dir, out: out, dirs: map[string]bool{}}, nil
}

func (e *export) write(rel string, fill func(w io.Writer) error) error {
	rel, err := freeName(e.out, rel)
	if err != nil {
		return err
	}
	if err := e.out.MkdirAll(filepath.FromSlash(path.Dir(rel)), 0o755); err != nil {
		return err
	}
	for d := path.Dir(rel); d != "." && !e.dirs[d]; d = path.Dir(d) {
		e.dirs[d] = true
	}
	f, err := e.out.OpenFile(filepath.FromSlash(rel), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	e.made = append(e.made, rel)
	err = fill(f)
	if err == nil {
		err = f.Sync()
	}
	return errors.Join(err, f.Close())
}

// end puts the names on the disk or, when it is not whole, takes away what was
// written, and nothing else.
func (e *export) end(whole bool) error {
	defer e.out.Close()
	if whole {
		for d := range e.dirs {
			if err := osfile.SyncDir(filepath.Join(e.dir, filepath.FromSlash(d))); err != nil {
				return err
			}
		}
		return osfile.SyncDir(e.dir)
	}
	for _, f := range e.made {
		e.out.Remove(filepath.FromSlash(f))
	}
	// A folder comes after the one it is in.
	for _, d := range slices.Backward(slices.Sorted(maps.Keys(e.dirs))) {
		e.out.Remove(filepath.FromSlash(d)) // not when somebody has put something there
	}
	return nil
}

// exportChanges writes what of a copy with Git the server does not have.
func (s *Service) exportChanges(ctx context.Context, r row, sp *space.Space, write writeFunc) error {
	id := r.ID
	// Loose files first, as they are on the disk; then a commit's version of
	// the same path gets another name, not the other way round.
	loose, err := sp.Loose(ctx)
	if err != nil {
		return err
	}
	in, err := os.OpenRoot(sp.Root())
	if err != nil {
		return err
	}
	defer in.Close()
	for i := 0; i < len(loose); i++ {
		rel := loose[i]
		if strings.HasSuffix(rel, "/") {
			// A repository inside the folder: all of its files.
			if err := fs.WalkDir(in.FS(), strings.TrimSuffix(rel, "/"), func(p string, d fs.DirEntry, err error) error {
				if err == nil && !d.IsDir() {
					loose = append(loose, p)
				}
				return err
			}); err != nil {
				return err
			}
			continue
		}
		fi, err := in.Lstat(filepath.FromSlash(rel))
		if err != nil || !fi.Mode().IsRegular() {
			continue // deleted, or a link: nothing of its own
		}
		f, err := in.Open(filepath.FromSlash(rel))
		if err != nil {
			return err
		}
		err = write(rel, func(w io.Writer) error { _, err := io.Copy(w, f); return err })
		f.Close()
		if err != nil {
			return err
		}
	}
	has := r.Shared
	if snd, err := getSend(ctx, s.opt.DB.Q(), id); err != nil {
		return err
	} else if snd != nil && snd.Accepted != "" {
		has = snd.Cut
	}
	var changes []space.TreeChange
	if !r.Gone.last() {
		_, changes, err = sp.ChangesSince(ctx, has)
	}
	if r.Gone.last() || errors.Is(err, space.ErrBaseUnknown) {
		changes, err = sp.AllFiles(ctx) // what the server has is not known: everything
	}
	if err != nil {
		return err
	}
	for _, c := range changes {
		if c.Deleted() || strings.HasPrefix(c.Path, ".petalbook/") {
			continue
		}
		if err := write(c.Path, func(w io.Writer) error { return sp.CopyBlob(ctx, c.NewID, w) }); err != nil {
			return err
		}
	}
	return nil
}

// records is a store without Git, as far as an export asks it.
type records interface {
	gitstore.Unsent
	UnsentFiles(ctx context.Context) ([]filestore.UnsentFile, error)
	Sent(ctx context.Context) ([]filestore.Change, error)
}

// The folders of an export for what has no place in the space.
const (
	exportKept       = "Kept"
	exportUnreadable = "Unreadable"
)

// exportRecords writes what of a copy without Git the server does not have. It
// only looks at the copy, and does without the open space (sp may be nil).
func (s *Service) exportRecords(ctx context.Context, r row, sp *space.Space, write writeFunc) error {
	st, done := s.store(r.ID)
	defer done()
	own, ok := st.(records)
	if !ok {
		return errNoReceiver
	}
	files, err := own.UnsentFiles(ctx)
	if err != nil {
		return err
	}
	pageOf := map[string]string{} // by path
	asFound := map[string]bool{}  // paths of pages whose record cannot be read
	var paths, damaged []string
	for _, f := range files {
		switch {
		case f.Record != "":
			damaged = append(damaged, f.Record)
			if sp != nil && f.Page != "" {
				// The page was left as it was found, and only the folder has it.
				if p, err := sp.Get(f.Page); err == nil {
					asFound[p.Path] = true
				}
			}
		case f.Path != "":
			paths, pageOf[f.Path] = append(paths, f.Path), f.Page
		}
	}
	if r.Gone.last() {
		if paths, err = own.TrackedFiles(ctx, "HEAD"); err != nil { // with those above
			return err
		}
	}
	for p := range asFound {
		if !slices.Contains(paths, p) {
			paths = append(paths, p)
		}
	}
	here := map[string]string{} // the content of a page now, by its id or path
	for _, p := range paths {
		if strings.HasPrefix(p, ".petalbook/") {
			continue
		}
		data, blob, err := own.ReadBlob(ctx, "HEAD", p)
		if errors.Is(err, gitstore.ErrMissing) && strings.HasPrefix(p, space.AssetsDir+"/") {
			// One that was added here may be a film: it is not read into memory.
			if f, ferr := osfile.Open(filepath.Join(s.root(r.ID), filepath.FromSlash(p))); ferr == nil {
				err := write(p, func(to io.Writer) error { _, err := io.Copy(to, f); return err })
				f.Close()
				if err != nil {
					return err
				}
				continue
			}
		}
		if asFound[p] || errors.Is(err, gitstore.ErrMissing) || errors.Is(err, gitstore.ErrNoSuchFile) {
			data, err = osfile.ReadFile(filepath.Join(s.root(r.ID), filepath.FromSlash(p)))
			blob = gitstore.BlobID(data)
		}
		if errors.Is(err, fs.ErrNotExist) {
			// An attachment that was never fetched, or a file that is lost.
			if !strings.HasPrefix(p, space.AssetsDir+"/") {
				s.log.Warn("a file of a copy is not here, and not in the export", "space", r.ID, "path", p)
			}
			continue
		} else if err != nil {
			return err
		}
		here[cmp.Or(pageOf[p], p)] = blob
		if err := write.bytes(p, data); err != nil {
			return err
		}
	}
	changes, err := own.Sent(ctx)
	if err != nil {
		return err
	}
	for _, c := range changes {
		if c.Damaged {
			damaged = append(damaged, c.ID+".")
			continue
		}
		for _, p := range c.Pages {
			if p.Text == nil || here[cmp.Or(p.Page, p.Path)] == gitstore.BlobID(p.Text) {
				continue
			}
			ext := path.Ext(p.Path)
			if err := write.bytes(strings.TrimSuffix(p.Path, ext)+" (sent)"+ext, s.another(p.Path, p.Text)); err != nil {
				return err
			}
		}
	}
	if len(damaged) > 0 {
		dir := s.opt.Beside(r.ID)[besideUnsent]
		list, err := os.ReadDir(dir)
		if err != nil {
			return err
		}
		for _, e := range list {
			// The files of a record or a change have its name, and more after it.
			if !e.Type().IsRegular() || !slices.ContainsFunc(damaged, func(name string) bool { return strings.HasPrefix(e.Name(), name) }) {
				continue
			}
			data, err := osfile.ReadFile(filepath.Join(dir, e.Name()))
			if err != nil {
				return err
			}
			if err := write.bytes(exportUnreadable+"/"+e.Name(), data); err != nil {
				return err
			}
		}
	}
	kept, err := s.keptFiles(r.ID)
	if err != nil {
		return err
	}
	for _, f := range kept {
		if !strings.EqualFold(path.Ext(f.path), ".md") { // it may be a film
			if err := write(exportKept+"/"+f.path, func(to io.Writer) error {
				from, err := osfile.Open(f.file)
				if err != nil {
					return err
				}
				defer from.Close()
				_, err = io.Copy(to, from)
				return err
			}); err != nil {
				return err
			}
			continue
		}
		data, err := osfile.ReadFile(f.file)
		if err != nil {
			return err
		}
		if err := write.bytes(exportKept+"/"+f.path, s.another(f.path, data)); err != nil {
			return err
		}
	}
	return nil
}

// What the folders of Options.Beside are, in their order: the Unsent and the Kept
// of filestore.Options.
const (
	besideUnsent = iota
	besideKept
)

// keptFile is a file that was taken out of a space and not deleted.
type keptFile struct {
	file, path string // the latter below the folder of these files
	size       int64
	changed    time.Time
}

// keptFiles are those of a copy, by path.
func (s *Service) keptFiles(id string) (out []keptFile, err error) {
	err = s.eachKept(id, func(f keptFile) error { out = append(out, f); return nil })
	return out, err
}

// anyKept says whether there may be one. It looks no further than the first.
func (s *Service) anyKept(id string) (found bool) {
	err := s.eachKept(id, func(keptFile) error { found = true; return filepath.SkipAll })
	return found || err != nil
}

func (s *Service) eachKept(id string, do func(keptFile) error) error {
	if s.opt.Beside == nil {
		return nil
	}
	dir := s.opt.Beside(id)[besideKept]
	return filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) && p == dir {
			return nil // nothing was ever kept
		} else if err != nil {
			return err
		} else if d.IsDir() {
			if strings.HasPrefix(d.Name(), goingDay) && filepath.Dir(p) == dir {
				return filepath.SkipDir
			}
			return nil
		}
		fi, err := d.Info()
		if err != nil || !fi.Mode().IsRegular() {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		return do(keptFile{file: p, path: filepath.ToSlash(rel), size: fi.Size(), changed: fi.ModTime()})
	})
}

// another is the text of a page as a page of its own, which may be beside the one
// it was made from and is not public by itself. What is no page stays as it is, and
// so does the text of one of a format this version does not know.
func (s *Service) another(p string, data []byte) []byte {
	if !strings.EqualFold(path.Ext(p), ".md") || !utf8.Valid(data) {
		return data
	}
	doc := page.Parse(data)
	if doc.Meta().Newer() {
		if out, err := page.WithMeta(data, s.anotherMeta(doc.Meta())); err == nil {
			return out
		}
		return data
	}
	if doc.SetMeta(s.anotherMeta(doc.Meta())) != nil {
		return data
	}
	return doc.Bytes()
}

func (s *Service) anotherMeta(m page.Meta) page.Meta {
	m = m.WithoutPublish()
	id := page.NewID(s.now())
	if i := m.Index("id"); i >= 0 {
		m[i].Value = id
		return m
	}
	return append(page.Meta{{Key: "id", Value: id}}, m...)
}

// exportCached writes the attachments of a space that are only in the cache.
func exportCached(ctx context.Context, c *cache, spaceID string, write writeFunc) error {
	for _, rel := range c.paths(spaceID) {
		f, _, ok := c.open(ctx, spaceID, rel)
		if !ok {
			continue // its file is lost; the rest is not
		}
		err := write(space.AssetsDir+"/"+rel, func(w io.Writer) error { _, err := io.Copy(w, f); return err })
		f.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) exportDrafts(ctx context.Context, id string, sp *space.Space, write writeFunc) error {
	after, user := "", ""
	for {
		drafts, err := userstate.SpaceDraftTexts(ctx, s.opt.DB.Q(), id, after, user, 100)
		if err != nil || len(drafts) == 0 {
			return err
		}
		for _, d := range drafts {
			after, user = d.PageID, d.UserID
			var m page.Meta
			if err := json.Unmarshal([]byte(d.Meta), &m); err != nil {
				m = page.Meta{}
			}
			rel := "Drafts/" + d.PageID + ".md"
			if sp != nil {
				if p, err := sp.Get(d.PageID); err == nil {
					rel = strings.TrimSuffix(p.Path, path.Ext(p.Path)) + " (draft).md"
				}
			}
			doc := page.Parse(nil)
			if err := doc.SetMeta(s.anotherMeta(m)); err != nil {
				return err
			}
			doc.SetBody(d.Body)
			if err := write.bytes(rel, doc.Bytes()); err != nil {
				return err
			}
		}
	}
}

// freeName is rel, or rel with a number when there is a file of that name.
func freeName(out *os.Root, rel string) (string, error) {
	ext := path.Ext(rel)
	stem := strings.TrimSuffix(rel, ext)
	for n := 1; ; n++ {
		name := page.NumberedStem(stem, n) + ext
		if _, err := out.Lstat(filepath.FromSlash(name)); errors.Is(err, os.ErrNotExist) {
			return name, nil
		} else if err != nil {
			return "", err // it would say so of every name
		}
	}
}
