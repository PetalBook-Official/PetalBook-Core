package space

import (
	"fmt"
	"path"
	"strings"
	"unicode"
	"unicode/utf8"

	"petalbook.app/core/engine/page"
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
	m, err := mutate(s, by, func(tx *txn) (made, error) {
		var m made
		if message != "" && !tx.remote {
			// What was pending is committed first: the commit of the import holds nothing else.
			if err := s.cm.FlushChange(); err != nil {
				return m, fmt.Errorf("could not commit what was waiting before the import: %w", err)
			}
		}
		for _, it := range items {
			in := CreateInput{Folder: path.Join(folder, it.Folder)}
			if it.ID != "" && page.ValidID(it.ID) && !s.idx.HasID(it.ID) {
				in.id = it.ID
			}
			var meta page.Meta
			for _, f := range it.Meta {
				switch f.Key {
				case "id":
				case "created":
					in.created = strings.TrimSpace(page.Meta{f}.String("created"))
				default:
					meta = append(meta, f)
				}
			}
			// The stored name of a file depends on its content alone, so the
			// addresses can be written before the files are.
			names := make([]string, len(it.Assets))
			for i, a := range it.Assets {
				names[i] = a.Name
				if !a.Stored {
					names[i] = AssetName(a.Name, a.Data)
				}
			}
			body := it.Body
			assets := it.Assets
			in.bodyFor = func(id string) string {
				out := body
				for i, a := range assets {
					if a.Token == "" {
						continue
					}
					out = strings.ReplaceAll(out, a.Token, "/"+path.Join(AssetsDir, id, names[i]))
				}
				return out
			}
			p, err := s.createLocked(tx, in, newMeta(meta))
			if err != nil {
				return m, err
			}
			m.pages++
			for i, a := range it.Assets {
				stored, err := s.putAssetLocked(tx, p.ID, names[i], a.Data)
				if err != nil {
					return m, err
				}
				if stored.Created {
					m.files++
				}
			}
		}
		if message == "" || m.pages == 0 {
			return m, nil
		}
		if tx.remote {
			tx.message = messageOf(message)
			return m, nil
		}
		if err := s.cm.FlushChangeAs(messageOf(message)); err != nil {
			return m, fmt.Errorf("the pages were made but could not be committed yet: %w", err)
		}
		return m, nil
	})
	return m.pages, m.files, err
}

// validStoredName reports whether name can be the name of a file under
// assets/<page id>/: one segment, nothing a file system refuses, not hidden.
func validStoredName(name string) bool {
	if name == "" || len(name) > 255 || name[0] == '.' || !utf8.ValidString(name) || strings.TrimSpace(name) != name {
		return false
	}
	return !strings.ContainsAny(name, "/\\:*?\"<>|\x00") && !strings.ContainsFunc(name, unicode.IsControl)
}
