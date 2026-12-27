package phone

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"

	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// What was copied from the pages of this device to an account (docs/api.md, "GET and
// PUT /api/handover/{account}"). It lies with the pages, so that signing out forgets
// nothing: a copy is never sent twice into one folder. The page of the account keeps it
// up to date; here it is only stored.

// Handover is the record of one account.
type Handover struct {
	Asked  bool                     `json:"asked"`
	Spaces map[string]HandoverSpace `json:"spaces"`
}

// HandoverSpace is the last attempt to copy a space, and where all of them went.
type HandoverSpace struct {
	State   string   `json:"state"`
	Folder  string   `json:"folder"`
	Pages   int      `json:"pages"`
	Copied  *int     `json:"copied,omitempty"`
	Skipped *int     `json:"skipped,omitempty"`
	At      string   `json:"at"`
	Used    []string `json:"used"`
}

var handoverStates = []string{"sending", "done", "partial"}

const (
	maxHandover = 256 << 10
	// handoverForm is the form of the file. A later one converts what is there.
	handoverForm = 1
)

type handoverFile struct {
	Form     int                 `json:"form"`
	Accounts map[string]Handover `json:"accounts"`
}

type handover struct {
	file string
	log  *slog.Logger
	fail func(http.ResponseWriter, error)
	mu   sync.Mutex
}

var accountID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// account is the {account} of a request, or answers it.
func (h *handover) account(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("account")
	if !accountID.MatchString(id) {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "That is no id of an account.")
		return "", false
	}
	return id, true
}

func (h *handover) get(w http.ResponseWriter, r *http.Request) {
	id, ok := h.account(w, r)
	if !ok {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	all, err := h.read()
	if err != nil {
		h.fail(w, err)
		return
	}
	doc := all.Accounts[id]
	if doc.Spaces == nil {
		doc.Spaces = map[string]HandoverSpace{}
	}
	localapi.WriteJSON(w, http.StatusOK, doc)
}

func (h *handover) put(w http.ResponseWriter, r *http.Request) {
	id, ok := h.account(w, r)
	if !ok {
		return
	}
	var in struct {
		Asked  *bool                    `json:"asked"`
		Spaces map[string]HandoverSpace `json:"spaces"`
	}
	if !localapi.ReadJSON(w, r, &in, false, maxHandover) {
		return
	}
	if in.Asked == nil || in.Spaces == nil {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Give asked and spaces.")
		return
	}
	for key, s := range in.Spaces {
		if !page.ValidID(key) {
			localapi.WriteError(w, http.StatusBadRequest, "invalid", "A key of spaces is no id of a space.")
			return
		}
		if !slices.Contains(handoverStates, s.State) {
			localapi.WriteError(w, http.StatusBadRequest, "invalid", "The state is sending, done or partial.")
			return
		}
		s.Used = localapi.NonNil(s.Used)
		in.Spaces[key] = s
	}
	doc := Handover{Asked: *in.Asked, Spaces: in.Spaces}
	h.mu.Lock()
	defer h.mu.Unlock()
	all, err := h.read()
	if err == nil {
		all.Accounts[id] = doc
		err = h.write(all)
	}
	if err != nil {
		h.fail(w, err)
		return
	}
	localapi.WriteJSON(w, http.StatusOK, doc)
}

// read reads the file. A damaged one is set aside, and is as none.
func (h *handover) read() (all handoverFile, err error) {
	none := handoverFile{Form: handoverForm, Accounts: map[string]Handover{}}
	data, err := osfile.ReadFile(h.file)
	if errors.Is(err, fs.ErrNotExist) {
		return none, nil
	} else if err != nil {
		return none, err
	}
	bad := json.Unmarshal(data, &all)
	switch {
	case bad == nil && all.Form > handoverForm:
		return none, fmt.Errorf("the record of what was copied has form %d, of a newer version", all.Form)
	case bad == nil && all.Form == handoverForm && all.Accounts != nil:
		return all, nil
	}
	to := ""
	for n := 1; ; n++ {
		to = fmt.Sprintf("%s.damaged-%d", h.file, n)
		if _, err := os.Lstat(to); errors.Is(err, fs.ErrNotExist) {
			break
		} else if err != nil {
			return none, err
		}
	}
	h.log.Error("the record of what was copied to an account was damaged and is set aside", "file", filepath.Base(to), "error", bad)
	return none, osfile.Rename(h.file, to)
}

func (h *handover) write(all handoverFile) error {
	data, err := json.Marshal(all)
	if err != nil {
		return err
	}
	tmp := h.file + ".new"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	err = errors.Join(err, f.Sync(), f.Close())
	if err == nil {
		err = osfile.Rename(tmp, h.file)
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return osfile.SyncDir(filepath.Dir(h.file))
}
