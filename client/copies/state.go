package copies

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"petalbook.app/core/client/userstate"
)

// The rows of the engine's file that this package owns (client/localstate,
// copiesSchema). All of them are in memory from the start, so nothing is read
// while the service runs; a change goes to the file first.
//
// The file has one connection: nothing here runs Git, opens a file or asks a
// server while a transaction is open.

// DB is the engine's file.
type DB interface {
	Q() userstate.Q
	Tx(ctx context.Context, lockUser string, fn func(q userstate.Q) error) error
}

// Account is a person of a server whose spaces are kept here.
type Account struct {
	ID, Origin, Person, Name string
	// PersonalChosen: the person has said whether their own space is kept on
	// this device (ChoosePersonal), and is not asked again.
	PersonalChosen bool
}

type credRow struct {
	Account, ID, Kind string
	Ended             bool
	EndedCopies       string
	// Pending: the copies of the account are still to be taken up with it.
	Pending bool
}

// The states of a copy in the file.
const (
	stateMaking   = "making" // no space here yet
	stateOK       = "ok"
	stateReadOnly = "readonly"
)

// move is a move of a copy's files that was begun: Join was about to go from
// From to To, taking in Tip on the base Base. Settle says that Base is the cut
// of the saved change, which is done with once the copy is at To.
type move struct {
	Base   string `json:"base"`
	Tip    string `json:"tip"`
	From   string `json:"from"`
	To     string `json:"to"`
	Settle bool   `json:"settle,omitempty"`
}

// Held is a file that is not sent, and why.
type Held struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
	// Blob is the content that is held: another is tried again.
	Blob string `json:"blob,omitempty"`
	// Limit is, for HeldTooLarge, the limit it is over.
	Limit int64 `json:"limit,omitempty"`
}

// row is a copy as the file has it.
type row struct {
	ID, Account, Space, Credential string
	Name                           string
	Personal                       bool
	Role, Branch, Assets           string
	MaxFile                        int64
	// Types is what may be attached (types.go), and Rules the word of heads
	// for MaxFile and Types as they were read.
	Types           []string
	Rules           string
	State, Reason   string
	Shared, Looked  string
	Unsent          int
	Held            []Held
	Move            *move
	Removing        string
	Confirm         bool // with Removing: the server is told after
	Synced, Created time.Time
	Gone            goneCount
	Aside           aside // kept.go
}

// sendFile is one file of a saved change. Its content is the blob Blob of the
// cut.
type sendFile struct {
	Path     string `json:"path"`
	ID       string `json:"id,omitempty"`
	Was      string `json:"was,omitempty"` // the page that was at the path
	BaseBlob string `json:"base,omitempty"`
	Blob     string `json:"blob,omitempty"`
	SHA256   string `json:"sha256,omitempty"`
	Size     int64  `json:"size,omitempty"`
	Delete   bool   `json:"delete,omitempty"`
}

// sendRow is the change of a copy that is on its way.
type sendRow struct {
	Change, Base, Cut string
	Files             []sendFile
	Accepted          string
}

func loadAccounts(ctx context.Context, q userstate.Q) (accounts []Account, creds []credRow, err error) {
	rows, err := q.Query(ctx, `SELECT id, origin, person, name, personal_done FROM accounts`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var a Account
		if err := rows.Scan(&a.ID, &a.Origin, &a.Person, &a.Name, &a.PersonalChosen); err != nil {
			return nil, nil, err
		}
		accounts = append(accounts, a)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	rows.Close()
	cr, err := q.Query(ctx, `SELECT account, id, kind, state, ended_copies, pending FROM account_credentials ORDER BY created, id`)
	if err != nil {
		return nil, nil, err
	}
	defer cr.Close()
	for cr.Next() {
		var c credRow
		var state string
		if err := cr.Scan(&c.Account, &c.ID, &c.Kind, &state, &c.EndedCopies, &c.Pending); err != nil {
			return nil, nil, err
		}
		c.Ended = state != "ok"
		creds = append(creds, c)
	}
	return accounts, creds, cr.Err()
}

// putSignIn notes a credential that is good and may be a new sign-in: new, or in
// the place of the one there was.
func putSignIn(ctx context.Context, q userstate.Q, c credRow, now int64) error {
	_, err := q.Exec(ctx, `INSERT INTO account_credentials(account, id, kind, pending, created) VALUES (?, ?, ?, 1, ?)
ON CONFLICT (account, id) DO UPDATE SET state = 'ok', ended_copies = '', pending = 1`, c.Account, c.ID, c.Kind, now)
	return err
}

const copyCols = `id, account, space, credential, name, personal, role, branch, assets, max_file, state, reason, shared, looked, unsent, held, move, removing, confirm, synced, created, gone_seen, gone_for, gone_lost, aside, types, rules`

func loadCopies(ctx context.Context, q userstate.Q) ([]row, error) {
	rows, err := q.Query(ctx, `SELECT `+copyCols+` FROM copies`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []row
	for rows.Next() {
		var c row
		var held, mv, beside, types string
		var synced, goneSeen sql.NullInt64
		var created, goneFor int64
		if err := rows.Scan(&c.ID, &c.Account, &c.Space, &c.Credential, &c.Name, &c.Personal, &c.Role, &c.Branch, &c.Assets, &c.MaxFile, &c.State, &c.Reason,
			&c.Shared, &c.Looked, &c.Unsent, &held, &mv, &c.Removing, &c.Confirm, &synced, &created, &goneSeen, &goneFor, &c.Gone.Lost, &beside, &types, &c.Rules); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(held), &c.Held); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(beside), &c.Aside); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(types), &c.Types); err != nil {
			return nil, err
		}
		if mv != "" {
			c.Move = new(move)
			if err := json.Unmarshal([]byte(mv), c.Move); err != nil {
				return nil, err
			}
		}
		if synced.Valid {
			c.Synced = time.UnixMilli(synced.Int64).UTC()
		}
		c.Created = time.UnixMilli(created).UTC()
		if goneSeen.Valid {
			c.Gone.Seen, c.Gone.For = time.UnixMilli(goneSeen.Int64).UTC(), time.Duration(goneFor)*time.Millisecond
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// putCopy writes a row whole.
func putCopy(ctx context.Context, q userstate.Q, c row) error {
	held := []byte("[]")
	if len(c.Held) > 0 {
		var err error
		if held, err = json.Marshal(c.Held); err != nil {
			return err
		}
	}
	beside, err := json.Marshal(c.Aside)
	if err != nil {
		return err
	}
	mv := ""
	if c.Move != nil {
		b, err := json.Marshal(c.Move)
		if err != nil {
			return err
		}
		mv = string(b)
	}
	var synced, goneSeen any
	if c.Gone.held() {
		goneSeen = c.Gone.Seen.UnixMilli()
	}
	if !c.Synced.IsZero() {
		synced = c.Synced.UnixMilli()
	}
	types, err := json.Marshal(c.Types)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, `INSERT INTO copies(`+copyCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET credential = excluded.credential, name = excluded.name, personal = excluded.personal, role = excluded.role, branch = excluded.branch,
  assets = excluded.assets, max_file = excluded.max_file, state = excluded.state, reason = excluded.reason, shared = excluded.shared, looked = excluded.looked,
  unsent = excluded.unsent, held = excluded.held, move = excluded.move, removing = excluded.removing, confirm = excluded.confirm, synced = excluded.synced,
  gone_seen = excluded.gone_seen, gone_for = excluded.gone_for, gone_lost = excluded.gone_lost, aside = excluded.aside,
  types = excluded.types, rules = excluded.rules`,
		c.ID, c.Account, c.Space, c.Credential, c.Name, c.Personal, c.Role, c.Branch, c.Assets, c.MaxFile, c.State, c.Reason, c.Shared, c.Looked, c.Unsent,
		string(held), mv, c.Removing, c.Confirm, synced, c.Created.UnixMilli(), goneSeen, c.Gone.For.Milliseconds(), c.Gone.Lost, string(beside), string(types), c.Rules)
	return err
}

// getSend is the saved change of a copy, nil when there is none.
func getSend(ctx context.Context, q userstate.Q, id string) (*sendRow, error) {
	var s sendRow
	var files string
	err := q.QueryRow(ctx, `SELECT change_id, base, cut, files, accepted FROM copy_sends WHERE copy = ?`, id).Scan(&s.Change, &s.Base, &s.Cut, &files, &s.Accepted)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(files), &s.Files); err != nil {
		return nil, err
	}
	return &s, nil
}

func putSend(ctx context.Context, q userstate.Q, id string, s *sendRow, now time.Time) error {
	files, err := json.Marshal(s.Files)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, `INSERT INTO copy_sends(copy, change_id, base, cut, files, accepted, created) VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (copy) DO UPDATE SET change_id = excluded.change_id, base = excluded.base, cut = excluded.cut, files = excluded.files, accepted = excluded.accepted, created = excluded.created`,
		id, s.Change, s.Base, s.Cut, string(files), s.Accepted, now.UnixMilli())
	return err
}

func dropSend(ctx context.Context, q userstate.Q, id string) error {
	_, err := q.Exec(ctx, `DELETE FROM copy_sends WHERE copy = ?`, id)
	return err
}

// confirms are the removals of an account the server has not been told of.
func confirms(ctx context.Context, q userstate.Q, account string) ([]string, error) {
	rows, err := q.Query(ctx, `SELECT space FROM copy_confirms WHERE account = ? ORDER BY space`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func putConfirm(ctx context.Context, q userstate.Q, account, space string, now time.Time) error {
	_, err := q.Exec(ctx, `INSERT INTO copy_confirms(account, space, created) VALUES (?, ?, ?) ON CONFLICT (account, space) DO NOTHING`, account, space, now.UnixMilli())
	return err
}

func dropConfirm(ctx context.Context, q userstate.Q, account, space string) error {
	_, err := q.Exec(ctx, `DELETE FROM copy_confirms WHERE account = ? AND space = ?`, account, space)
	return err
}
