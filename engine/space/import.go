package space

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/links"
)

// ImportAsset is a file an imported page refers to. Token stands for its
// address in the page's body.
type ImportAsset struct {
	// Token, when not empty, stands for the file's address in the page's body.
	Token string
	Name  string
	Data  []byte
	// Stored says Name is already the name a file is stored under (a copy of a
	// file of another space, see ImportCommitted): it is used as it is, where
	// otherwise AssetName makes one from it and the content.
	Stored bool
}

// ImportPage is a page to create from outside (see internal/importer).
type ImportPage struct {
	// ID, when it is a valid page id that no page of the space has, is kept
	// (a copy of a page of another space keeps the id its links name); else
	// the page gets a new one.
	ID string
	// WasID is the id the page had where it came from, when it does not keep
	// it (ID is empty): the page gets a new id, and the links of the other
	// pages of the import that name WasID are changed to the new id and to the
	// page's new path. Its files are not at that id here, so addresses of
	// files are left as written. An id that two items had names no page.
	WasID string
	// Folder is relative to the folder of the import.
	Folder string
	// Meta is the header the page came with, without an id; a `created` in it
	// is kept.
	Meta   page.Meta
	Body   string
	Assets []ImportAsset
}

// Import creates pages and their attachments in folder as one change: one
// commit, and in a space that follows a remote one push, or nothing at all.
// Nothing that exists is replaced. It returns how many pages and files it
// made.
func (s *Space) Import(by Author, folder string, items []ImportPage) (pages, files int, err error) {
	return s.importPages(by, folder, items, "")
}

// ImportCommitted is Import for a change that is a commit of its own with the
// message given, made before the call returns: what was waiting to be
// committed is committed first, by its own authors, so the commit holds the
// import alone. A space that follows a remote pushes it as one change. It is
// how a copy of pages of another space is put in place (the welcome pages): by
// is who the commit is credited to, and the pages keep their ids when the
// items say so (ImportPage.ID).
func (s *Space) ImportCommitted(by Author, folder string, items []ImportPage, message string) (pages, files int, err error) {
	if strings.TrimSpace(message) == "" {
		return 0, 0, invalidf("A commit needs a message.")
	}
	return s.importPages(by, folder, items, message)
}

func (s *Space) importPages(by Author, folder string, items []ImportPage, message string) (pages, files int, err error) {
	if err := checkRel(folder); err != nil {
		return 0, 0, err
	}
	// Everything that can be refused is refused before anything is made.
	exists := map[string]bool{}
	for _, it := range items {
		dir := path.Join(folder, it.Folder)
		if err := checkRel(dir); err != nil {
			return 0, 0, err
		}
		if !exists[dir] {
			// A folder that is already there is used whatever its name.
			if ok := s.src.DirExists(dir); !ok && dir != "" {
				if err := ValidNewFolder(dir); err != nil {
					return 0, 0, err
				}
			}
			exists[dir] = true
		}
		if err := checkBody(it.Body); err != nil {
			return 0, 0, err
		}
		for _, a := range it.Assets {
			if a.Stored && !validStoredName(a.Name) {
				return 0, 0, invalidf("The attachment name %q is not one a space stores.", a.Name)
			}
		}
	}
	type made struct{ pages, files int }
	m, err := mutate(s, by, func(tx *txn) (m made, err error) {
		if message != "" && !tx.remote {
			// What was pending is committed first: the commit of the import holds nothing else.
			if err := s.cm.FlushChange(); err != nil {
				return m, fmt.Errorf("could not commit what was waiting before the import: %w", err)
			}
		}
		// An import is all or nothing. A space that follows a remote has the
		// change taken back by mutate; a local one takes back here what it made
		// (the pages, and the files that were not there before), whatever ended
		// it, the commit included.
		var madePages, madeFiles []string
		defer func() {
			if err == nil || tx.remote {
				return
			}
			if uerr := s.unmakeImportLocked(tx, madePages, madeFiles); uerr != nil {
				err = fmt.Errorf("%w; and what the import made could not all be taken back: %v", err, uerr)
			}
			m = made{}
		}()
		ids, renamed, followed, err := s.importIDsLocked(items)
		if err != nil {
			return m, err
		}
		// What names a page whose id changed: its links are rewritten for both
		// kinds (renamed ones also have their files stored under the new id).
		linked := renamed
		if len(followed) > 0 {
			linked = make(map[string]string, len(renamed)+len(followed))
			for k, v := range renamed {
				linked[k] = v
			}
			for k, v := range followed {
				linked[k] = v
			}
		}
		// The stored name of a file depends on its content alone, so the
		// addresses can be written before the files are.
		names := make([][]string, len(items))
		for k, it := range items {
			names[k] = make([]string, len(it.Assets))
			for i, a := range it.Assets {
				names[k][i] = a.Name
				if !a.Stored {
					names[k][i] = AssetName(a.Name, a.Data)
				}
			}
		}
		// Attachments kept apart in a space without a remote are stored before the
		// first page is made (pushAssets), all at once. They are not taken back
		// when the import fails: no page names them, and the cleanup lists them.
		b := s.Assets()
		apart := b != nil && b.Direct() && !tx.remote
		if apart {
			if m.files, err = s.importAssetsLocked(tx, b, ids, names, items); err != nil {
				return m, err
			}
		}
		for k, it := range items {
			in := CreateInput{Folder: path.Join(folder, it.Folder), id: ids[k]}
			var meta page.Meta
			for _, f := range it.Meta {
				switch f.Key {
				case "id":
				case "created":
					in.created = strings.TrimSpace(page.Meta{f}.String("created"))
				case "cover":
					if v, ok := f.Value.(string); ok && len(renamed) > 0 {
						f.Value = renameAssetDirs(v, renamed)
					}
					meta = append(meta, f)
				default:
					meta = append(meta, f)
				}
			}
			body := it.Body
			if len(linked) > 0 {
				// A page of the import whose id was taken has a new one: the
				// addresses of its files and the links to it follow.
				body = renameIDs(body, path.Join(in.Folder, "page.md"), linked, renamed)
			}
			assets := it.Assets
			in.bodyFor = func(id string) string {
				out := body
				for i, a := range assets {
					if a.Token == "" {
						continue
					}
					out = strings.ReplaceAll(out, a.Token, "/"+path.Join(AssetsDir, id, names[k][i]))
				}
				return out
			}
			p, err := s.createLocked(tx, in, newMeta(meta))
			if err != nil {
				return m, err
			}
			madePages = append(madePages, p.ID)
			m.pages++
			left := it.Assets
			if apart {
				left = nil // stored already
			}
			for i, a := range left {
				stored, err := s.putAssetLocked(tx, p.ID, names[k][i], a.Data)
				if err != nil {
					return m, err
				}
				if stored.Created {
					madeFiles = append(madeFiles, stored.Rel)
					m.files++
				}
			}
			if err := s.stepped("import page made"); err != nil {
				return m, err
			}
		}
		if len(linked) > 0 {
			// The links now name the new ids; their paths are still those of
			// the files they came from, which the names (made unique, the
			// folder of the import) may have changed.
			newIDs := make([]string, 0, len(linked))
			for _, id := range linked {
				newIDs = append(newIDs, id)
			}
			if _, err := s.repairStale(tx, newIDs); err != nil {
				return m, err
			}
		}
		if message == "" || m.pages == 0 {
			return m, nil
		}
		if tx.remote {
			tx.message = messageOf(message)
			return m, nil
		}
		err = s.stepped("import committing")
		if err == nil {
			err = s.cm.FlushChangeAs(messageOf(message))
		}
		if err != nil {
			return m, fmt.Errorf("the pages could not be committed: %w", err)
		}
		return m, nil
	})
	return m.pages, m.files, err
}

// importAssetsLocked stores the files of an import under the ids its pages will
// have, in one call of the backend, and returns how many are new.
func (s *Space) importAssetsLocked(tx *txn, b AssetBackend, ids []string, names [][]string, items []ImportPage) (files int, err error) {
	for k, it := range items {
		for i, a := range it.Assets {
			if !s.assetsDirIsOurs() {
				return 0, invalidf("A folder whose name differs from %q only in case is in the way; attachments cannot be stored.", AssetsDir)
			}
			stored, err := s.putAssetRepo(tx, b, ids[k], names[k][i], a.Data)
			if err != nil {
				return 0, err
			}
			if stored.Created {
				files++
			}
		}
	}
	return files, s.pushAssets(s.ctx, tx)
}

// importIDsLocked gives each item the id its page will have: the one it names
// when that is a valid id no page of the space has and no item before it
// keeps, else a new one. renamed maps an id an item named to the new one it
// gets instead (its files go with it); followed does the same for the ids that
// items had where they came from (WasID) and that no item may keep: only the
// links follow. An id that two items had is in neither.
func (s *Space) importIDsLocked(items []ImportPage) (ids []string, renamed, followed map[string]string, err error) {
	now := s.now().UTC()
	ids = make([]string, len(items))
	taken := map[string]bool{}
	dup := map[string]bool{}
	for k, it := range items {
		if it.ID != "" && page.ValidID(it.ID) && !taken[it.ID] && !s.idx.HasID(it.ID) {
			ids[k] = it.ID
			taken[it.ID] = true
		}
	}
	for k, it := range items {
		if ids[k] != "" {
			continue
		}
		for i := 0; ids[k] == ""; i++ {
			if id := page.NewID(now); !taken[id] && !s.idx.HasID(id) {
				ids[k] = id
			} else if i >= maxNameTries {
				return nil, nil, nil, errors.New("could not find an unused page id")
			}
		}
		taken[ids[k]] = true
		if it.ID != "" && page.ValidID(it.ID) {
			if renamed == nil {
				renamed = map[string]string{}
			}
			if _, ok := renamed[it.ID]; !ok {
				renamed[it.ID] = ids[k]
			}
		} else if it.WasID != "" && page.ValidID(it.WasID) {
			if followed == nil {
				followed = map[string]string{}
			}
			if _, ok := followed[it.WasID]; ok {
				dup[it.WasID] = true
			}
			followed[it.WasID] = ids[k]
		}
	}
	for old := range dup {
		delete(followed, old)
	}
	// An id that one item kept and another (a duplicate) did not still names
	// the page that kept it.
	for _, m := range []map[string]string{renamed, followed} {
		for old := range m {
			if taken[old] {
				delete(m, old)
			}
		}
	}
	return ids, renamed, followed, nil
}

// renameIDs rewrites, in the body of a page at rel, what names a page whose id
// changed: the links whose title is an id of linked, and the addresses of
// files (assets/<id>/...) of the ids of renamed. One pass over the body.
func renameIDs(body, rel string, linked, renamed map[string]string) string {
	var edits []links.Edit
	for _, l := range links.Extract(rel, []byte(body)) {
		if to, ok := linked[l.ID]; ok && l.TitleStart >= 0 && l.TitleEnd <= len(body) {
			title := body[l.TitleStart:l.TitleEnd]
			edits = append(edits, links.Edit{Start: l.TitleStart, End: l.TitleEnd, Text: strings.Replace(title, l.ID, to, 1)})
		}
	}
	return renameAssetDirs(string(links.Apply([]byte(body), edits)), renamed)
}

// renameAssetDirs points addresses of files of a renamed page at its new id:
// assets/<id>/ for each id in renamed. One pass over s, whatever the size of
// renamed.
func renameAssetDirs(s string, renamed map[string]string) string {
	const marker = AssetsDir + "/"
	if len(renamed) == 0 || !strings.Contains(s, marker) {
		return s
	}
	var b strings.Builder
	at := 0
	for from := 0; ; {
		i := strings.Index(s[from:], marker)
		if i < 0 {
			break
		}
		start := from + i + len(marker)
		end := strings.IndexByte(s[start:], '/')
		if end < 0 {
			break
		}
		end += start
		if to, ok := renamed[s[start:end]]; ok {
			b.WriteString(s[at:start])
			b.WriteString(to)
			at = end
		}
		from = start
	}
	if at == 0 {
		return s
	}
	b.WriteString(s[at:])
	return b.String()
}

// unmakeImportLocked takes back, in a local space, what an import that failed
// made: its files, its pages, and the folders it made that are empty again.
// Removed in the same change, nothing of them is committed: a commit of the
// paths finds them as they were.
func (s *Space) unmakeImportLocked(tx *txn, pages, files []string) error {
	var errs []error
	for i := len(files) - 1; i >= 0; i-- {
		if err := s.removeFileIn(tx, files[i]); err != nil {
			errs = append(errs, err)
		}
	}
	for i := len(pages) - 1; i >= 0; i-- {
		if err := s.deleteLocked(tx, pages[i]); err != nil && !errors.Is(err, ErrNotFound) {
			errs = append(errs, err)
		}
	}
	var dirs []string
	for _, f := range files {
		dirs = append(dirs, path.Dir(f))
	}
	for _, id := range pages {
		dirs = append(dirs, path.Join(AssetsDir, id))
	}
	for _, d := range uniq(dirs) {
		os.Remove(filepath.Join(s.root, filepath.FromSlash(d))) // fails, rightly, when something is in it
	}
	for i := len(tx.created) - 1; i >= 0; i-- {
		os.Remove(filepath.Join(s.root, filepath.FromSlash(tx.created[i])))
	}
	if len(tx.created) > 0 {
		dirs := append([]string{}, tx.created...)
		for _, c := range tx.created {
			dirs = append(dirs, path.Dir(c))
		}
		if _, err := s.idx.Refresh(s.src, nil, visibleDirs(dirs)); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// validStoredName reports whether name can be the name of a file under
// assets/<page id>/: one segment, nothing a file system refuses, not hidden.
func validStoredName(name string) bool {
	if name == "" || len(name) > 255 || name[0] == '.' || !utf8.ValidString(name) || strings.TrimSpace(name) != name {
		return false
	}
	return !strings.ContainsAny(name, "/\\:*?\"<>|\x00") && !strings.ContainsFunc(name, unicode.IsControl)
}
