package copies

import "slices"

// What an answer of the server means for one copy: the whole of the tables in
// docs/design/milestones/server-spaces-offline.md, 3.6 and 5.2, in one
// function that touches nothing. It is the only place that decides that a copy
// is deleted.

// removal is what is to become of the files of a copy.
type removal int

const (
	keepCopy removal = iota
	// sendThenRelease: what is not sent is sent first; then as releaseCopy.
	sendThenRelease
	// releaseCopy: deleted when nothing in it is unsent, else kept, read-only.
	releaseCopy
	// removeCopy: deleted with whatever is in it. Someone asked for that and
	// was told what it means.
	removeCopy
)

// Why a copy is not in step with its server; kept with it and shown.
const (
	ReasonNoPermission = "no_permission" // the person may read only
	ReasonDisabled     = "space_disabled"
	ReasonOff          = "feature_off" // no copies in the space's organization
	ReasonGone         = "gone"        // no longer shared with the person
	ReasonSignedOut    = "signed_out"  // the credential ended
	ReasonRemoved      = "removed"     // removal asked for
	ReasonNames        = "names"       // files some systems cannot store
	ReasonSpace        = "disk_full"
	ReasonTooOld       = "client_too_old"
	ReasonRestored     = "no_common_history" // the local state is older than the copy
	ReasonFailed       = "failed"
)

// reach is whether another credential of the account still reaches a space.
type reach int

const (
	reachNone reach = iota
	reachUnknown
	reachYes
)

// situation is what is known of a copy when an answer comes.
type situation struct {
	Space string
	// Shared is the last commit both have.
	Shared string
	// Unsent: something here is not on the server, as far as is known without
	// opening the copy.
	Unsent bool
	// Other says whether another credential of the account reaches the space;
	// asked only where the answer would release the copy (needsOther).
	Other reach
	// ByHand: a person asked for this.
	ByHand bool
}

// verdict is what to do. The zero verdict is nothing at all.
type verdict struct {
	// Known is false for an answer that is not understood.
	Known bool
	// Fetch and Send are the halves of a sync.
	Fetch, Send bool
	// Current: the server is at the shared commit, so that there is nothing to
	// fetch before sending.
	Current bool
	// Access changes who may write here: the copy becomes writable or, with a
	// reason, read-only.
	Access access
	Reason string
	Remove removal
	// Confirm: the server is told once the copy is gone.
	Confirm bool
}

type access int

const (
	accessAsIs access = iota
	accessWrite
	accessRead
)

// decideHead is what a line of a heads answer means.
func decideHead(s situation, h Head) verdict {
	if h.Space != s.Space {
		return verdict{}
	}
	moved := h.Tip != "" && h.Tip != s.Shared
	switch h.State {
	case HeadOK:
		return verdict{Known: true, Access: accessWrite, Fetch: moved || s.Unsent || s.ByHand, Send: true, Current: h.Tip != "" && !moved}
	case HeadReadOnly:
		return verdict{Known: true, Access: accessRead, Reason: ReasonNoPermission, Fetch: moved || s.ByHand}
	case HeadOff:
		if s.Other == reachYes {
			return verdict{Known: true}
		}
		return verdict{Known: true, Send: true, Reason: ReasonOff, Remove: sendThenRelease}
	case HeadDisabled:
		return verdict{Known: true, Access: accessRead, Reason: ReasonDisabled}
	case HeadRestoring:
		return verdict{Known: true}
	case HeadGone:
		return released(s, ReasonGone)
	case HeadRemove:
		return verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}
	}
	return verdict{}
}

// released is a copy whose access is lost through one credential.
func released(s situation, reason string) verdict {
	switch s.Other {
	case reachYes:
		return verdict{Known: true} // reached the other way
	case reachUnknown:
		return verdict{Known: true, Access: accessRead, Reason: reason}
	}
	return verdict{Known: true, Access: accessRead, Reason: reason, Remove: releaseCopy}
}

// decideEnded is what the refusal of a credential means for a copy of the
// account. mine says that the copy is reached with that credential.
func decideEnded(s situation, e *Ended, mine bool) verdict {
	if slices.Contains(e.Remove, s.Space) && s.Space != "" {
		return verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}
	}
	if e.Copies == RemoveCopies {
		// Every copy of the account on this device.
		return verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}
	}
	if !mine {
		return verdict{}
	}
	switch e.Copies {
	case ReleaseCopies:
		return released(s, ReasonSignedOut)
	case KeepCopies:
		if s.Other == reachYes {
			return verdict{Known: true}
		}
		return verdict{Known: true, Access: accessRead, Reason: ReasonSignedOut}
	}
	// It does not say, or says something this version does not know.
	if s.Other == reachYes {
		return verdict{}
	}
	return verdict{Access: accessRead, Reason: ReasonSignedOut}
}
