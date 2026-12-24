package copies

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// ErrNotEmpty: an export goes into a folder of its own.
var ErrNotEmpty = errors.New("the folder for the export is not empty")

// ExportUnsent writes what is only on this device to the folder dir, as
// Markdown at the paths it has in the space: the pages and files that differ
// from what the server is known to have, files no commit has, and drafts, each
// as a page of its own that is not public. The folder opens as a space. Nothing
// in the copy changes. Files that were deleted here are not in it: there is
// nothing to write. Of a copy that is held because the server does not have the space it is
// everything, with the attachments that are on this device.
func (s *Service) ExportUnsent(ctx context.Context, id, dir string) error {
	r, ok := s.row(id)
	if !ok || r.State == stateMaking {
		return ErrNoCopy
	}
	if list, err := os.ReadDir(dir); err == nil && len(list) > 0 {
		return ErrNotEmpty
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
	if err != nil {
		return err
	}
	defer release()
	out, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer out.Close()
	write := func(rel string, fill func(w io.Writer) error) error {
		rel = freeName(out, rel)
		if err := out.MkdirAll(filepath.FromSlash(path.Dir(rel)), 0o755); err != nil {
			return err
		}
		f, err := out.OpenFile(filepath.FromSlash(rel), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err != nil {
			return err
		}
		err = fill(f)
		if err == nil {
			err = f.Sync()
		}
		return errors.Join(err, f.Close())
	}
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
	if a := s.accountOf(r); a != nil && r.Gone.last() {
		if err := exportCached(ctx, a.cache, r.Space, write); err != nil {
			return err
		}
	}
	return s.exportDrafts(ctx, id, sp, write)
}

// exportCached writes the attachments of a space that are only in the cache.
func exportCached(ctx context.Context, c *cache, spaceID string, write func(string, func(io.Writer) error) error) error {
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

func (s *Service) exportDrafts(ctx context.Context, id string, sp *space.Space, write func(string, func(io.Writer) error) error) error {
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
			// Another page than the one it is a draft of, which may be here too,
			// and not public by itself.
			m = m.WithoutPublish()
			nid := page.NewID(s.now())
			if i := m.Index("id"); i >= 0 {
				m[i].Value = nid
			} else {
				m = append(page.Meta{{Key: "id", Value: nid}}, m...)
			}
			rel := "Drafts/" + d.PageID + ".md"
			if p, err := sp.Get(d.PageID); err == nil {
				rel = strings.TrimSuffix(p.Path, path.Ext(p.Path)) + " (draft).md"
			}
			doc := page.Parse(nil)
			if err := doc.SetMeta(m); err != nil {
				return err
			}
			doc.SetBody(d.Body)
			if err := write(rel, func(w io.Writer) error { _, err := io.Copy(w, bytes.NewReader(doc.Bytes())); return err }); err != nil {
				return err
			}
		}
	}
}

// freeName is rel, or rel with a number when there is a file of that name.
func freeName(out *os.Root, rel string) string {
	ext := path.Ext(rel)
	stem := strings.TrimSuffix(rel, ext)
	for n := 1; ; n++ {
		name := page.NumberedStem(stem, n) + ext
		if _, err := out.Lstat(filepath.FromSlash(name)); errors.Is(err, os.ErrNotExist) {
			return name
		}
	}
}
