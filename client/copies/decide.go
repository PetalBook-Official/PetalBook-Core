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
	// ReasonUnshared: no longer shared with the person. ReasonGone: the server
	// does not know the space, and the copy may be the last one. Either copy is
	// held for a time (Status.KeptUntil), but for one that an organization took
	// back with the membership.
	ReasonUnshared  = "unshared"
	ReasonGone      = "gone"
	ReasonRestoring = "restoring"  // known again, and not to be had yet
	ReasonSignedOut = "signed_out" // the credential ended
	ReasonRemoved   = "removed"    // removal asked for
	ReasonNames     = "names"      // files some systems cannot store
	ReasonSpace     = "disk_full"
	// ReasonServerFull: the server has no room for what is to be sent.
	ReasonServerFull = "server_full"
	// ReasonWaitsForWifi: a first copy waits while the network is metered
	// (Service.Metered). It is no failure.
	ReasonWaitsForWifi = "waits_for_wifi"
	ReasonTooOld       = "client_too_old"
	ReasonMoving       = "moving"            // its files are half way between two versions
	ReasonRestored     = "no_common_history" // the local state is older than the copy
	ReasonFailed       = "failed"
	ReasonNotYet       = "not_yet" // a copy without Git, and Options.Writes is off
)

// reach is whether another credential of the account still reaches a space.
type reach int

const (
	reachNone reach = iota
	reachUnknown
	reachYes
	// reachRemoved: it does, or did, and says that the copy is to be removed.
	reachRemoved
	// reachGone: it does not, as the server does not know the space at all.
	reachGone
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
	// Gone: the copy is read-only because the server did not know the space.
	// Waited: the server has said what it says of the space for as long as a
	// copy is held (gone.go).
	Gone, Waited bool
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
		switch s.Other {
		case reachYes:
			return verdict{Known: true}
		case reachRemoved:
			return removalAsked
		}
		return verdict{Known: true, Send: true, Reason: ReasonOff, Remove: sendThenRelease}
	case HeadDisabled:
		return verdict{Known: true, Access: accessRead, Reason: ReasonDisabled}
	case HeadRestoring:
		if s.Gone {
			// It is there after all; what may be done with it is not known yet.
			return verdict{Known: true, Access: accessRead, Reason: ReasonRestoring}
		}
		return verdict{Known: true}
	case HeadUnshared:
		v := released(s, ReasonUnshared)
		if v.Remove == releaseCopy && isHeld(h) && !s.Waited {
			v.Remove = keepCopy
		}
		return v
	case HeadGone:
		v := released(s, ReasonGone)
		if v.Remove == releaseCopy && !s.Waited {
			v.Remove = keepCopy
		}
		return v
	case HeadRemove:
		return removalAsked
	}
	return verdict{}
}

// isHeld says whether a copy stays for a time after h, for reading. Only one word
// takes it at once: that the organization of the space ended the membership. A
// server that does not say how the access was lost, or says it in a word that is
// not known here, has not said that.
func isHeld(h Head) bool {
	return h.State == HeadGone || h.State == HeadUnshared && h.Reason != UnsharedMembership
}

// asksOthers says whether a state of one sign-in counts only when no other of
// the account reaches the space.
func asksOthers(state string) bool {
	return state == HeadGone || state == HeadUnshared || state == HeadOff
}

// removalAsked: the server asks for the copy to be removed, and to be told.
var removalAsked = verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}

// released is a copy whose access is lost through one credential.
func released(s situation, reason string) verdict {
	switch s.Other {
	case reachYes:
		return verdict{Known: true} // reached the other way
	case reachRemoved:
		return removalAsked
	case reachUnknown:
		return verdict{Known: true, Access: accessRead, Reason: reason}
	}
	return verdict{Known: true, Access: accessRead, Reason: reason, Remove: releaseCopy}
}

// decideEnded is what the refusal of a credential means for a copy of the
// account. mine says that the copy is reached with that credential.
func decideEnded(s situation, e *Ended, mine bool) verdict {
	if slices.Contains(e.Remove, s.Space) && s.Space != "" {
		return removalAsked
	}
	if e.Copies == RemoveCopies {
		// Every copy of the account on this device.
		return removalAsked
	}
	if !mine {
		return verdict{}
	}
	if s.Other == reachRemoved {
		return removalAsked
	}
	if s.Other == reachGone && e.Copies != ReleaseCopies {
		// The sign-in that goes on is told that the space is not known.
		return decideHead(s, Head{Space: s.Space, State: HeadGone})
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
