package localapi

import (
	"context"
	"errors"
	"net/http"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/export"
	"petalbook.app/core/engine/space"
)

// Call is a request after its host has decided it may proceed: who is asking
// and which space. A handler reads both from here and never decides either.
type Call struct {
	W http.ResponseWriter
	R *http.Request
	// UserID is the person asking; "" on a public route without a caller.
	UserID string
	// Tenant is the tenant the request acts in; "" in the engine, which has none.
	Tenant string
	// TenantOnly: the caller's session is for Tenant only, so the person's own
	// notifications (the personal home's) are not among those it has.
	TenantOnly bool
	// Space is the {space} of a space route, opened for the caller.
	Space *Opened
	// OwnDrafts: the caller is the person themselves, so the call may read
	// their drafts. A call reads drafts only when it says so: without it no
	// answer has a draft's text, title or name or says that there is one, and
	// the routes of a draft itself are refused. The host sets it for a
	// person's own request, never for a token or a grant, nor for an
	// administrator's view as a person.
	OwnDrafts bool
	// Host is the host's own value for the request (the server's call); the
	// handlers never read it, only the host's methods do.
	Host any
	// Deleted are the pages the handler deleted, for the host to read once it
	// returned, also from a change that failed part way.
	Deleted []string
}

// Opened is the space of a space route, as its host opened it for the caller.
type Opened struct {
	Space *space.Space
	// ID, Name and Inbox are the space's; Tenant is the tenant it is in.
	ID, Name, Inbox, Tenant string
	// CanManage: the caller holds the manage permission in the space (what a
	// type change asks). ViaAdmin: the caller reached the space as an
	// administrator, not as its member (favorites are a member's). IndexOnly:
	// the space was opened for its index alone (an evicted space, not restored).
	CanManage, ViaAdmin, IndexOnly bool
}

// ErrNoPersonalSpace is what Host.Personal answers for a person with no
// personal space of their own to open.
var ErrNoPersonalSpace = errors.New("no personal space")

// ErrPersonalAway is what Host.Personal answers when the personal space is
// switched off or has no files here right now.
var ErrPersonalAway = errors.New("the personal space is not available right now")

// ReadKind is what a handler tells its host a caller opened (Host.Opened).
type ReadKind int

const (
	// ViewBodies: a listing that reads the text of its pages.
	ViewBodies ReadKind = iota + 1
	// ViewPage and ViewFile come before the thing is looked for: an
	// administrator's view of it is noted whether or not it is there.
	ViewPage
	ViewFile
	// ReadPage, ReadFile and DownloadFile come once the thing is found: a
	// page is read; a file is shown in place, or sent as a download.
	ReadPage
	ReadFile
	DownloadFile
)

// Read is what a caller opened: a page by its id, a file by its path.
type Read struct {
	Kind    ReadKind
	Subject string
}

// Host is what the handlers ask of the program that runs them: the server
// (accounts and single-user mode) or the engine (local.go). Every method is
// given the call and nothing else of the handler, and none runs inside a
// transaction of State, so a host reads its settings outside every one.
type Host interface {
	// Author is who a change by the caller is credited to in the space's
	// history. Called only when something is written: the server notes a
	// person's first write.
	Author(c *Call) space.Author
	// AttachmentTypes is what may be attached in the caller's space (see
	// engine/filetypes), nil for no rule, which the engine has but for a copy of
	// a server's space. name is the file that is asked about, "" for many.
	AttachmentTypes(c *Call, name string) []string
	// FileLimit is the largest file a write by the caller may create.
	FileLimit(c *Call) int64
	// Room says whether the caller's space may grow by extra bytes: an error
	// when a quota would be crossed, nil when there is room.
	Room(c *Call, extra int64) error
	// Account is the account an author address in a commit names, when it is
	// one that exists: for whose changes a merge brought in. The engine has no
	// accounts.
	Account(c *Call, email string) (id string, ok bool)
	// Opened notes that the caller opened or downloaded something, for the
	// audit of reads and of views: nothing in the engine, which has no audit.
	Opened(c *Call, what Read)
	// PageAccess is what a page of the caller's space lets them do that their role
	// there does not, nil for nothing (always in the engine).
	PageAccess(c *Call, id string) (*PageAccess, error)
	// DailyOwn says whether the caller's space may have a daily source of its
	// own (what GET …/daily/settings reports as in effect).
	DailyOwn(c *Call) (bool, error)
	// AutoCleanup is the space layer's own values of the automatic cleanup of
	// attachments (nil: it follows) and what the layers above it say.
	AutoCleanup(c *Call) (space.AutoCleanupSetting, space.AutoCleanupRule, error)
	// SetAutoCleanup stores a change of the space layer, after checking it
	// against the layers above (the host's own refusals for a lock or a
	// restriction). Called only after the caller was found to manage the space.
	SetAutoCleanup(c *Call, ch space.AutoCleanupChange) error
	// Daily is the administrators' part of the daily text, read before the
	// space's own source is.
	Daily(c *Call) (Daily, error)
	// ExportAllowed says whether the caller may download an export of the
	// space (the host's own error when not: 403 export_forbidden) and what may
	// be streamed to them; the engine allows everything, without limits.
	ExportAllowed(c *Call) (export.Limits, error)
	// ExportSlot reserves the caller's place among the exports being made, before
	// anything is read for one: among the downloads being streamed, or, with
	// plan, among the plans being worked out (a larger number of short calls).
	// ok is false when there is none (429). release is called when the stream or
	// the plan ends.
	ExportSlot(c *Call, plan bool) (release func(), ok bool)
	// Exported notes a download that began, whatever its outcome, for the audit:
	// nothing in the engine, which has none.
	Exported(c *Call, ev ExportEvent)
	// Problems are what is wrong in the spaces the caller writes in, at most as
	// many as a list may hold, and how many more spaces have problems than are
	// listed (the notification center shows them as derived items). They are
	// those of the tenant the request acts in, so the name of a space of one
	// organization is never listed in another.
	Problems(c *Call) (list []space.Problems, more int, err error)
	// Announcements are the site's announcements that apply to the caller,
	// worked out without a query of the host's: it is asked at every poll of
	// the badge. The engine has none.
	Announcements(c *Call) (Announcements, error)
	// Personal opens the caller's own space, where their preferences are
	// kept, and says who a write there is credited to. release is called when
	// the space is no longer needed. The errors are ErrNoPersonalSpace for a
	// person with none and ErrPersonalAway for one that cannot be opened now
	// (the host's own errors otherwise). It is called with no call, for the
	// preferences are committed in the background, minutes after a request.
	//
	// by is asked only when something is written: who the person is can
	// take a query of the host's, and reading the preferences must not fail,
	// or wait, on a query it has no use for.
	Personal(ctx context.Context, userID string) (sp *space.Space, by func(context.Context) (space.Author, error), release func(), err error)
	// PermanentPrefsError says whether err, from Personal or from a write of
	// the preferences, is one a write can never get past as it is (a space
	// that must follow a remote and is read only past its deadline): the
	// write is dropped, not tried again.
	PermanentPrefsError(err error) bool
	// Session is the body of GET /api/session: who is asking, as the host
	// knows them.
	Session(c *Call) (any, error)
	// Spaces are the caller's spaces, as GET /api/meta and GET /api/spaces
	// list them.
	Spaces(c *Call) ([]Space, error)
	// Fail answers err when it is one of the host's own error types, and
	// reports whether it did; the handlers answer the rest (Fail).
	Fail(w http.ResponseWriter, err error) bool
}

// State is where a person's own state is kept (drafts, favorites, folder
// moves, the marks of notifications): the server's state database, or the
// engine's own file.
type State interface {
	// Q runs queries outside a transaction.
	Q() userstate.Q
	// Tx runs fn in one transaction, committed when it returns nil. lockUser,
	// when not "", is the person whose state fn reads and then changes: the
	// host keeps two such transactions of one person from interleaving. fn is
	// given the transaction alone, never the call or the host, so nothing it
	// does can read a setting while the transaction is open.
	Tx(ctx context.Context, lockUser string, fn func(q userstate.Q) error) error
}
