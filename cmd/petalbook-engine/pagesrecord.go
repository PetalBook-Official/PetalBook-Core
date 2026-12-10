package main

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"petalbook.app/core/client/localapi"
)

// pagesRecords keeps what the engine pushed to GitHub Pages in each space's own
// state folder, so that a restart still knows which files are its to replace or remove.
type pagesRecords struct{ dir func(id string) string }

func (r pagesRecords) file(id string) string { return filepath.Join(r.dir(id), "pages-record.json") }

func (r pagesRecords) Load(id string) (localapi.PagesRecord, error) {
	var rec localapi.PagesRecord
	b, err := os.ReadFile(r.file(id))
	if errors.Is(err, fs.ErrNotExist) {
		return rec, nil
	}
	if err != nil {
		return rec, err
	}
	return rec, json.Unmarshal(b, &rec)
}

func (r pagesRecords) Save(id string, rec localapi.PagesRecord) error {
	if err := os.MkdirAll(r.dir(id), 0o700); err != nil {
		return err
	}
	b, _ := json.Marshal(rec)
	tmp := r.file(id) + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, r.file(id))
}
