// Package copies keeps spaces of PetalBook servers on this device and in step
// with the server (docs/design/milestones/server-spaces-offline.md): the
// accounts, the first copy, the loop that fetches what changed and sends what
// was written here, and what becomes of a copy when access ends.
//
// Three rules hold everywhere:
//
//   - What a person typed is on the disk, in a commit or in a file, before
//     anything about it is sent, and stays until the server is known to have it.
//   - A copy is deleted only on a well-formed answer that says so (decide.go).
//     No failure, no silence, no clock and no missing row ever does. One that
//     may be the last of its space is held for a time first (gone.go).
//   - Whether a copy has something to send is told by comparing its files with
//     those of the last commit it shares with the server, never by counting
//     commits.
package copies

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/space"
)

// Upstream is a server as one credential of an account reaches it. Every error
// is a *Refusal (the server answered, and says why), an *Ended (the credential
// itself is refused for good), or an *Unavailable (there is no answer to act
// on).
type Upstream interface {
	// Session says who the credential belongs to.
	Session(ctx context.Context) (Session, error)
	// List are the spaces the credential may copy.
	List(ctx context.Context) ([]Info, error)
	Info(ctx context.Context, space string) (Info, error)
	// Register tells the server that this install keeps a copy.
	Register(ctx context.Context, space, install, device string) error
	Unregister(ctx context.Context, space, install string) error
	// Heads asks where the spaces are, at most MaxHeads of them.
	Heads(ctx context.Context, ask []Ask) ([]Head, error)
	// Fetch is where Git fetches a space from, with the credential's token as
	// the password.
	Fetch(space string) (url string)
	// Changes reads one answer about what changed in a space, for a copy without
	// Git. each is called for a file when its line and, if it has one, its whole
	// text are here; the text is each's to keep. The end is only given when the
	// last line came and its totals agree: with an error there is none, and what
	// each was given before still holds.
	Changes(ctx context.Context, space string, req space.ChangesRequest, start func(space.ChangesStart) error, each func(space.ChangedFile, []byte) error) (space.ChangesEnd, error)
	// Stage sends the bytes of a file that is not a page, before the apply that
	// names it, unless the server has them already.
	Stage(ctx context.Context, sha256 string, size int64, open func() (io.ReadCloser, error)) error
	Apply(ctx context.Context, space string, c Change) (Applied, error)
	// Files gives the attachments at paths (below assets/) to each, one at a
	// time. One the space does not have is not given.
	Files(ctx context.Context, space string, paths []string, each func(path string, size int64, r io.Reader) error) error
	// ConfirmRemoved tells the server that copies it asked to have removed are
	// gone; no spaces means all of the account's.
	ConfirmRemoved(ctx context.Context, install string, spaces []string) error
}

// The bounds of one request.
const (
	MaxHeads      = 100
	MaxFiles      = 100
	MaxFilesBytes = 32 << 20
)

// Session is who a credential belongs to.
type Session struct{ Person, Name string }

// Info is a space of the server as this person may have it.
type Info struct {
	Space, Name, Branch string
	Personal            bool
	// Role is for display; Write says whether the person may write.
	Role  string
	Write bool
	// Text, Attachments and History are the known sizes in bytes; Known is
	// false for a space that was never measured.
	Text, Attachments, History int64
	Known                      bool
	// Assets is where the attachments are: AssetsInSpace or anything else.
	Assets string
	// MaxFile is the server's limit on one file, 0 when it did not say.
	MaxFile int64
	// AttachmentTypes is what may be attached, extensions or ["*"]; nil when the
	// server did not say.
	AttachmentTypes []string
	State           string // as in Head
}

// RoomWithoutGit is about what a copy without Git takes on the device, but for
// the attachments that are looked at: the text twice, as files and in the store,
// and the index, which is as large again or twice that.
func (i Info) RoomWithoutGit() int64 { return 4 * i.Text }

// AssetsInSpace: the attachments are files of the space's repository, and come
// with it.
const AssetsInSpace = "space"

// Ask is one space of a Heads call, with how many files here are not sent.
type Ask struct {
	Space  string
	Unsent int
}

// Head is what the server says of a space. Tip is "" when it does not know,
// which is not a change. Reason says more of a State: of HeadUnshared, how the
// access was lost. It is "" when the server does not say, and one that is not
// known here counts as that.
// Rules is another word whenever the server's rules on a file are others, ""
// when it says nothing.
type Head struct{ Space, Tip, Role, State, Reason, Rules string }

// The reasons of HeadUnshared.
const (
	// UnsharedSpace: the person lost this space, and nothing else is said.
	UnsharedSpace = "space"
	// UnsharedMembership: the organization of the space ended the person's
	// membership. Only this is a removal by the organization.
	UnsharedMembership = "membership"
)

// The states of a Head.
const (
	HeadOK        = "ok"
	HeadReadOnly  = "readonly"
	HeadOff       = "off"
	HeadDisabled  = "disabled"
	HeadRestoring = "restoring"
	// HeadGone: the server does not know the space. HeadUnshared: it does, and
	// this person, who had a copy, may not have it any more.
	HeadGone     = "gone"
	HeadUnshared = "unshared"
	HeadRemove   = "remove"
)

// ApplyForm is the number of the form an apply is sent in. A later form gets
// another number, and a server goes on reading every form that was released.
const ApplyForm = 1

// Change is one apply.
type Change struct {
	ID    string
	Files []ChangeFile
}

// ChangeFile is one file of a Change, moved or not: the page with this id (""
// for a file that is not a page) is at Path with the text Data, or with the
// staged bytes that SHA256 names; with neither (Data nil) its content is what it
// was. Or it is gone. Base says what it was, nil for a new file.
type ChangeFile struct {
	Page, Path string
	Delete     bool
	Data       []byte
	SHA256     string
	// File, for a content that is not in Data, is the file on this device that has
	// it, and Blob its Git id. It is staged, and goes by its SHA256.
	File, Blob string
	Base       *space.ApplyBase
}

// Applied is the answer to an apply: the commit that holds the change, what each
// of its files is there, in the order they were sent, and what could not be
// combined.
type Applied struct {
	Commit    string
	Files     []filestore.AnsweredFile
	Conflicts []Conflict
	Written   int
}

// Refusal is an answer of the server that says no, in its own words: only a
// JSON body with a code is one.
type Refusal struct {
	Status    int
	Code, Msg string
	// Path is the file a refused apply is about, "" when it does not say.
	Path string
	// Allowed are, for SaysType, the types the space takes.
	Allowed []string
	// Files are, for SaysBaseUnknown, those that come from something the server does
	// not have.
	Files      []RefusedFile
	RetryAfter time.Duration
}

// RefusedFile is a file of a refused change, as the change named it.
type RefusedFile struct{ Page, Path string }

func (r *Refusal) Error() string {
	return fmt.Sprintf("the server refused: %s (%d %s)", r.Msg, r.Status, r.Code)
}

// What a Refusal says (its Code) that something is done about. These are the
// server's words, read here; the engine answers none of them.
const (
	SaysBaseUnknown   = "base_unknown"
	SaysConflict      = "conflict"
	SaysNoPermission  = "no_permission"
	SaysSpaceDisabled = "space_disabled"
	SaysFeatureOff    = "feature_off"
	SaysCopyRemoved   = "copy_removed"
	SaysRestoring     = "restoring"
	SaysStageExpired  = "blob_unknown"
	SaysTooOld        = "client_too_old"
	SaysAtUnknown     = "at_unknown"
)

// What an ended credential says is to become of the copies.
const (
	KeepCopies    = "keep"
	ReleaseCopies = "release"
	RemoveCopies  = "remove"
)

// Ended is the refusal of the credential itself, from the server or from the
// source of its tokens.
type Ended struct {
	// Copies is KeepCopies, ReleaseCopies or RemoveCopies; "", and whatever else
	// is not one of them, says nothing and never removes anything.
	Copies string
	// Remove are spaces whose copies are to be removed whatever Copies says.
	Remove []string
	Code   string
	Msg    string
	// Confirm, when set, is how a removal is confirmed; the server's
	// ConfirmRemoved otherwise.
	Confirm func(ctx context.Context) error
}

func (e *Ended) Error() string {
	return "the server no longer accepts this sign-in: " + e.Msg
}

// noSignIn is an account that has no credential to ask with: nothing is said of
// its copies.
func noSignIn() error {
	const why = "no_credential"
	return &Ended{Code: why, Msg: "the account has no sign-in"}
}

// Unavailable is no answer, or one that says nothing but to come later.
type Unavailable struct {
	// Offline: the server was not reached, or what answered is not it.
	Offline bool
	// TooLarge: what answered is not the server, and takes no request of that size.
	TooLarge bool
	// Status is what the server answered with, 0 when it is not known.
	Status     int
	RetryAfter time.Duration
	Err        error
}

func (u *Unavailable) Error() string { return "the server cannot be reached now: " + u.Err.Error() }
func (u *Unavailable) Unwrap() error { return u.Err }

func offline(err error) error { return &Unavailable{Offline: true, Err: err} }

// Credential is what an account is reached with. This package keeps tokens in
// files (tokenFile); the app's sign-in is another source.
type Credential interface {
	ID() string
	Kind() string
	// Token is the secret to send now. fresh asks for another than the one
	// that was refused, when there can be one. An *Ended error says the
	// credential is refused for good; any other is no token now.
	Token(ctx context.Context, fresh bool) (string, error)
}

// CredentialToken is the kind of a person's API token.
const CredentialToken = "token"

// CredentialApp is the kind of the app's own sign-in (Options.Credentials).
const CredentialApp = "app"

// unanswered: no connection gave an answer, or the server said 503.
func unanswered(err error) bool {
	var u *Unavailable
	return errors.As(err, &u) && (u.Offline || u.Status == 0 || u.Status == http.StatusServiceUnavailable)
}

func isOffline(err error) bool {
	var u *Unavailable
	return errors.As(err, &u) && u.Offline
}
