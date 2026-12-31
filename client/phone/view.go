package phone

// What the web app is told of the copies themselves, below /device/api/copies
// (docs/api.md, "Kept spaces on a device"). All else below /device/api is a route
// of a server, by the same address and with the same answer. A space has the id
// it has on the server, so nothing is translated.

// Copies answers GET /device/api/copies: the State, as JSON.
type Copies struct {
	Reason string `json:"reason,omitempty"`
	Copies []Copy `json:"copies"`
}

// Copy is a SpaceState.
type Copy struct {
	Space     string `json:"space"`
	Name      string `json:"name"`
	Personal  bool   `json:"personal"`
	State     string `json:"state"`
	Reason    string `json:"reason,omitempty"`
	Files     int    `json:"files"`
	Of        int    `json:"of"`
	Unsent    int    `json:"unsent"`
	Held      int    `json:"held"`
	Conflicts int    `json:"conflicts"`
	Aside     int    `json:"aside,omitempty"`
	Synced    int64  `json:"synced,omitempty"`
	KeptUntil int64  `json:"keptUntil,omitempty"`
	Next      int64  `json:"next,omitempty"`
}

// GET /device/api/copies/{space}/unsent is answered with a copies.Unsent.

// Settled answers POST /device/api/copies/{space}/settle. Only with Settled may
// the space be asked of the server again.
type Settled struct {
	Settled bool `json:"settled"`
	// Reason is why not: a reason of the copy, or one of the three below.
	Reason string `json:"reason,omitempty"`
	// Unsent is what is left, as in Copy.
	Unsent int `json:"unsent"`
}

// Reasons of Settled that are not those of a copy.
const (
	// ReasonOffline: the server was not reached.
	ReasonOffline = "offline"
	// ReasonHeld: the server does not take something, which stays here.
	ReasonHeld = "held"
	// ReasonUnsent: something is not sent still, written meanwhile for example.
	ReasonUnsent = "unsent"
)

// View is a State as the web app gets it.
func (s State) View() Copies {
	out := Copies{Reason: s.Reason, Copies: make([]Copy, 0, len(s.Spaces))}
	for _, c := range s.Spaces {
		out.Copies = append(out.Copies, Copy{Space: c.Space, Name: c.Name, Personal: c.Personal, State: c.State, Reason: c.Reason, Files: c.Files, Of: c.Of,
			Unsent: c.Unsent, Held: c.Held, Conflicts: c.Conflicts, Aside: c.Aside, Synced: c.Synced, KeptUntil: c.KeptUntil, Next: c.Next})
	}
	return out
}
