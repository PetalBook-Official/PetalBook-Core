package phone

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"time"

	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/convert"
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
	Todos  *HandoverTodos           `json:"todos,omitempty"`  // nil: none was ever sent
	Chosen *HandoverChoice          `json:"chosen,omitempty"` // nil: nothing is open
}

// HandoverChoice is what a person chose to copy, as far as it has not come to an end.
type HandoverChoice struct {
	Spaces []string `json:"spaces"`
	Todos  bool     `json:"todos"`
	// Stopped: the server refused it, so it does not go on by itself.
	Stopped bool `json:"stopped,omitempty"`
}

// HandoverTodos is what became of the to-dos. State is "sending" or "done".
type HandoverTodos struct {
	State  string `json:"state"`
	At     string `json:"at"`
	Copied *int   `json:"copied,omitempty"`
	// Pages are the to-dos on pages that were copied: the id here, and the one the
	// account gave.
	Pages map[string]string `json:"pages,omitempty"`
}

// HandoverSpace is the last attempt to copy a space, and where all of them went.
type HandoverSpace struct {
	State   string   `json:"state"`
	Folder  string   `json:"folder"`
	Request string   `json:"request,omitempty"` // the id of the import, while it is "sending"
	Pages   int      `json:"pages"`
	Copied  *int     `json:"copied,omitempty"`
	Skipped *int     `json:"skipped,omitempty"`
	At      string   `json:"at"`
	Used    []string `json:"used"`
}

// UnsavedText is a page with text that is still a draft: neither an export nor a copy to
// an account has it.
type UnsavedText struct {
	Space string `json:"space"`
	Page  string `json:"page"`
	Title string `json:"title"` // of the draft; "" when it has none
}

// maxUnsaved is the most of them that are named.
const maxUnsaved = 200

var handoverStates = []string{"sending", "done", "partial"}

const (
	maxHandover = 256 << 10
	// maxHandovers is the most that the file has, of all accounts.
	maxHandovers = 1 << 20
	// handoverForm is the form of the file. A later one converts what is there.
	handoverForm = 1
)

type handoverFile struct {
	Form     int                      `json:"form"`
	Accounts map[string]*handoverKept `json:"accounts"`
}

// handoverKept is the record of an account in the file.
type handoverKept struct {
	Handover
	Put time.Time `json:"put"` // when it was noted last
}

type handover struct {
	file string
	log  *slog.Logger
	fail func(http.ResponseWriter, error)
	// unsaved are the texts that Pause could not write to their pages.
	unsaved func(context.Context) ([]UnsavedText, error)
	mu      sync.Mutex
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
	var doc Handover
	if kept := all.Accounts[id]; kept != nil {
		doc = kept.Handover
	}
	if doc.Spaces == nil {
		doc.Spaces = map[string]HandoverSpace{}
	}
	texts, err := h.unsaved(r.Context())
	if err != nil {
		h.fail(w, err)
		return
	}
	localapi.WriteJSON(w, http.StatusOK, struct {
		Handover
		Unsaved []UnsavedText `json:"unsaved,omitempty"`
	}{doc, texts})
}

func (h *handover) put(w http.ResponseWriter, r *http.Request) {
	id, ok := h.account(w, r)
	if !ok {
		return
	}
	var in struct {
		Asked  *bool                    `json:"asked"`
		Spaces map[string]HandoverSpace `json:"spaces"`
		Todos  *HandoverTodos           `json:"todos"`
		Chosen *HandoverChoice          `json:"chosen"`
	}
	if !localapi.ReadJSON(w, r, &in, false, maxHandover) {
		return
	}
	if in.Asked == nil || in.Spaces == nil {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Give asked and spaces.")
		return
	}
	if in.Todos != nil && in.Todos.State != "sending" && in.Todos.State != "done" {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "The state of the to-dos is sending or done.")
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
	if in.Chosen != nil {
		in.Chosen.Spaces = localapi.NonNil(in.Chosen.Spaces)
		if slices.ContainsFunc(in.Chosen.Spaces, func(id string) bool { return !page.ValidID(id) }) {
			localapi.WriteError(w, http.StatusBadRequest, "invalid", "An id in chosen is no id of a space.")
			return
		}
	}
	doc := Handover{Asked: *in.Asked, Spaces: in.Spaces, Todos: in.Todos, Chosen: in.Chosen}
	h.mu.Lock()
	defer h.mu.Unlock()
	all, err := h.read()
	if err == nil {
		all.Accounts[id] = &handoverKept{doc, time.Now()}
		err = h.write(all, id)
	}
	if errors.Is(err, errHandovers) {
		localapi.WriteError(w, http.StatusRequestEntityTooLarge, "invalid", "There is no room for more records of what was copied.")
		return
	}
	if err != nil {
		h.fail(w, err)
		return
	}
	localapi.WriteJSON(w, http.StatusOK, doc)
}

// read reads the file. A damaged one is set aside, and is as none.
func (h *handover) read() (all handoverFile, err error) {
	none := handoverFile{Form: handoverForm, Accounts: map[string]*handoverKept{}}
	data, err := osfile.ReadFile(h.file)
	if errors.Is(err, fs.ErrNotExist) {
		return none, nil
	} else if err != nil {
		return none, err
	}
	// The form alone first: the rest of another form may not be read into this one.
	var is struct{ Form int }
	if json.Unmarshal(data, &is) == nil && is.Form > handoverForm {
		return none, fmt.Errorf("the record of what was copied has form %d: %w", is.Form, convert.ErrNewer)
	}
	bad := json.Unmarshal(data, &all)
	switch {
	case bad == nil && all.Form == handoverForm && all.Accounts != nil && !slices.Contains(slices.Collect(maps.Values(all.Accounts)), nil):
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

var errHandovers = errors.New("the records of all accounts are too large together")

// fit is the file with all. When that is too large, the finished entries of other
// accounts than id go, of the one that was noted longest ago first. What is not
// finished stays, or a copy could be sent twice: then it is errHandovers.
func (h *handover) fit(all handoverFile, id string) ([]byte, error) {
	others := slices.SortedFunc(maps.Keys(all.Accounts), func(a, b string) int {
		return all.Accounts[a].Put.Compare(all.Accounts[b].Put)
	})
	for {
		data, err := json.Marshal(all)
		if err != nil || len(data) <= maxHandovers {
			return data, err
		}
		if len(others) == 0 {
			return nil, errHandovers
		}
		if others[0] != id {
			maps.DeleteFunc(all.Accounts[others[0]].Spaces, func(_ string, s HandoverSpace) bool { return s.State == "done" })
		}
		others = others[1:]
	}
}

// write writes the file, after a change to the record of account id.
func (h *handover) write(all handoverFile, id string) error {
	data, err := h.fit(all, id)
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
