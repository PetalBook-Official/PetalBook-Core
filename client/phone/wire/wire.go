// Package wire is what the shell of every app and the engine of an account
// (petalbook.app/core/client/phone) say to each other, written down once: the
// options of an open, the words for errors, the answer to a request for a token,
// the state of the copies and the choices at a sign-out. The bindings of the
// phones and "petalbook-engine account" on a computer each add only how it
// crosses over.
package wire

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/phone"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/internal/convert"
)

// Options are the options of an open. Where the folder is, and so Dir, is the
// shell's own to say; a command may take it from a flag.
type Options struct {
	Dir    string `json:"dir"`
	Origin string `json:"origin"`
	Person string `json:"person"`
	Name   string `json:"name"`
	// Device is the name the server shows for this device.
	Device string `json:"device"`
	// Version is the app's, OS the system's name and version, and Engine
	// Core's: its release or commit.
	Version string `json:"version"`
	OS      string `json:"os"`
	Engine  string `json:"engine"`
	Bridge  int    `json:"bridge"`
	// CacheLimit, Writes and Metered are those of phone.Options.
	CacheLimit int64 `json:"cacheLimit"`
	Writes     bool  `json:"writes"`
	Metered    bool  `json:"metered"`
	// Temp is a folder for temporary files, where the system gives Go none that
	// it may write to (Android).
	Temp string `json:"temp"`
}

// Phone are the options of phone.Open. The caller adds its Host, Transport,
// Changed and Logger. platform is "android", "ios" or "desktop".
func (o Options) Phone(platform string) phone.Options {
	return phone.Options{Dir: o.Dir, Origin: o.Origin, Person: o.Person, Name: o.Name, Device: o.Device, CacheLimit: o.CacheLimit, Writes: o.Writes, Metered: o.Metered,
		Client: copies.Client{Platform: platform, Version: o.Version, OS: o.OS, Bridge: o.Bridge, Engine: o.Engine}}
}

// LocalOptions are the options of an open of the pages of the device without an
// account. Dir is the shell's own to say, and Temp is that of Options.
type LocalOptions struct {
	Dir  string `json:"dir"`
	Lang string `json:"lang"`
	Temp string `json:"temp"`
}

// Phone are the options of phone.OpenLocal. The caller adds its Logger.
func (o LocalOptions) Phone() phone.LocalOptions {
	return phone.LocalOptions{Dir: o.Dir, Lang: o.Lang}
}

// ErrCanceled: the shell ended the call.
var ErrCanceled = errors.New("the call was canceled")

// Words are all the words that FaultOf has.
var Words = []string{"not_now", "other_person", "open", "closed", "paused", "left", "unsent", "no_copy", "newer", "disk_full", "ended", "refused", "offline", "canceled", "failed"}

// Fault is an error as a shell gets it. Message is for a log, never for a
// person: it may name files and addresses.
type Fault struct {
	// Word is one of Words: what a shell goes by, and no error code of the API.
	Word    string `json:"code"`
	Message string `json:"message"`
	// Server is the server's own code, of "refused" and "ended".
	Server string `json:"server,omitempty"`
}

// FaultOf says which word err is. ctx is the call's.
func FaultOf(ctx context.Context, err error) Fault {
	f := Fault{Word: "failed", Message: err.Error()}
	var ended *copies.Ended
	var refused *copies.Refusal
	switch {
	// First: whatever delayed the deleting, the account is gone.
	case errors.Is(err, phone.ErrLeft):
		f.Word = "left"
	case errors.Is(err, phone.ErrNotNow):
		f.Word = "not_now"
	case errors.Is(err, phone.ErrOtherPerson):
		f.Word = "other_person"
	case errors.Is(err, phone.ErrOpen):
		f.Word = "open"
	case errors.Is(err, phone.ErrClosed), errors.Is(err, copies.ErrClosed):
		f.Word = "closed"
	case errors.Is(err, copies.ErrPaused):
		f.Word = "paused"
	case errors.Is(err, copies.ErrUnsent):
		f.Word = "unsent"
	case errors.Is(err, copies.ErrNoCopy):
		f.Word = "no_copy"
	// Before a full disk, which would pass: only an update of the app helps.
	case errors.Is(err, convert.ErrNewer):
		f.Word = "newer"
	case errors.Is(err, copies.ErrDiskFull), filestore.NoRoom(err):
		f.Word = "disk_full"
	case errors.As(err, &ended):
		f.Word, f.Server = "ended", ended.Code
	// Only what ended the call itself: a time that ran out below it is of the
	// network ("offline"), or of a wait of the engine's own ("failed").
	case ctx.Err() != nil, errors.Is(err, ErrCanceled):
		f.Word = "canceled"
	case errors.As(err, &refused):
		f.Word, f.Server = "refused", refused.Code
	case errors.As(err, new(*copies.Unavailable)):
		f.Word = "offline"
	case errors.Is(err, context.Canceled), errors.Is(err, io.ErrClosedPipe):
		f.Word = "closed" // the engine, or the body, under a call that goes on
	}
	return f
}

// TokenAnswer is what a shell says when it is asked for a token: the token, or
// NotNow (the sign-in cannot be read yet), or Ended (the server refused it for
// good, in these words). None of them is no token now.
type TokenAnswer struct {
	Token  string `json:"token,omitempty"`
	NotNow bool   `json:"notNow,omitempty"`
	Ended  *Ended `json:"ended,omitempty"`
}

// Ended is phone.Ended as it crosses over.
type Ended struct {
	Code    string   `json:"code"`
	Message string   `json:"message"`
	Copies  string   `json:"copies"`
	Remove  []string `json:"remove"`
}

// ParseTokenAnswer reads one. What cannot be read is no token now.
func ParseTokenAnswer(b []byte) TokenAnswer {
	var a TokenAnswer
	if json.Unmarshal(b, &a) != nil {
		return TokenAnswer{}
	}
	return a
}

// Result is what phone.Host.Token answers with.
func (a TokenAnswer) Result() (string, error) {
	switch {
	case a.Ended != nil:
		return "", &phone.Ended{Code: a.Ended.Code, Msg: a.Ended.Message, Copies: a.Ended.Copies, Remove: a.Ended.Remove}
	case a.NotNow:
		return "", phone.ErrNotNow
	case a.Token == "":
		return "", errors.New("the app has no token now")
	}
	return a.Token, nil
}

// State is what there is to say of the copies, in the form that the web app gets
// too, at GET /device/api/copies. A space has the id it has on the server.
type State = phone.Copies

// StateOf is the State of an engine.
func StateOf(e *phone.Engine) State { return e.State().View() }

var ways = map[string]copies.Leaving{"": copies.NotAsked, "send": copies.SendFirst, "export": copies.ExportFirst, "discard": copies.DiscardThem, "everything": copies.Everything}

// Leaving is what the person chose at a sign-out for what is not sent: "" (not
// asked), "send", "export", "discard", or "everything", which is "discard" from who was
// told that nothing can be shown (copies.Everything).
func Leaving(how string) (copies.Leaving, error) {
	way, ok := ways[how]
	if !ok {
		return 0, fmt.Errorf("%q says nothing about what is not sent", how)
	}
	return way, nil
}

// SignOut signs an open account out (phone.Engine.SignOut), with exportTo a new
// folder for "export". After phone.ErrLeft the account is gone too, and the engine
// is closed; after any other error nothing was deleted, and it goes on.
func SignOut(ctx context.Context, e *phone.Engine, how, exportTo string) error {
	way, err := Leaving(how)
	if err != nil {
		return err
	}
	return e.SignOut(ctx, way, exportTo)
}

// Forget is SignOut for an account that is not open (phone.Forget).
func Forget(ctx context.Context, dir, origin, person, how, exportTo string) error {
	way, err := Leaving(how)
	if err != nil {
		return err
	}
	return phone.Forget(ctx, dir, origin, person, way, exportTo)
}
