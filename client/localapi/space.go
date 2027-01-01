package localapi

// Space is a space as the API lists it (docs/api.md, "Space").
type Space struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Role is the caller's role as a member; "" for an administrator who is not one.
	Role string `json:"role"`
	// RoleName is the name of Role when it is the id of a space role (absent for a built-in role).
	RoleName string `json:"roleName,omitempty"`
	// Permissions is what the caller may do in the space; clients show and hide
	// controls by these, never by the role's name.
	Permissions []string `json:"permissions"`
	// CanExport: the caller may download an export of the space (the layered
	// setting exports.members, see "Exports and downloads"). The web offers no
	// copy of a page when it is false, printing included.
	CanExport bool   `json:"canExport"`
	Personal  bool   `json:"personal"`
	Sync      string `json:"sync"`
	Inbox     string `json:"inbox"`
	// Icon is the space's icon: an emoji, the name of an icon, or an image's
	// address; null when it has none (see "A space's icon").
	Icon *SpaceIcon `json:"icon"`
	// Disabled: an administrator switched the space off; it is listed but cannot be opened.
	Disabled bool `json:"disabled"`
	// DirectRole is the caller's own role, "" when they reach the space only
	// through groups; ViaGroups is whether a group of theirs is a member.
	DirectRole     string `json:"directRole"`
	DirectRoleName string `json:"directRoleName,omitempty"`
	ViaGroups      bool   `json:"viaGroups"`
	// AttachmentTypes is what may be attached in the space, extensions or ["*"];
	// absent where there is no rule (see "Which types may be attached").
	AttachmentTypes []string `json:"attachmentTypes,omitempty"`
	// Path is the folder the space is kept in, on this machine. Only the engine
	// of several spaces says it, so the person can be told where files are.
	Path string `json:"path,omitempty"`
	// Managed says the engine made the folder (under its data directory), so
	// removing the space may also delete its files. Engine only.
	Managed bool `json:"managed,omitempty"`
	// Storage is what the space's copy on the server is and what the storage
	// policy asks of it (see "Server storage"); absent in single-user mode.
	Storage *SpaceStorage `json:"storage,omitempty"`
	// Pinned says the caller pinned the space; PinnedAt is when (RFC 3339, null
	// when not pinned), which is the order the pinned spaces are shown in.
	// VisitedAt is when the caller last opened it (null when not since this
	// was kept). All three are of the caller (see "Pinned and recent spaces").
	Pinned    bool    `json:"pinned"`
	PinnedAt  *string `json:"pinnedAt"`
	VisitedAt *string `json:"visitedAt"`
	// ViaOrganization: what the space gives everyone in its organization is part
	// of the caller's permissions. Added: the caller is no member and put the
	// open space in their list. OpenTo is what the organization has now,
	// null when the space is not open (see "Sharing: a space open to its
	// organization"). ViaLink: the link of the space is part of them (see "A whole
	// space by its link"). A local space has neither: false, false, false, null.
	ViaOrganization bool         `json:"viaOrganization"`
	ViaLink         bool         `json:"viaLink"`
	Added           bool         `json:"added"`
	OpenTo          *SpaceOpenTo `json:"openTo"`
	// StoreAfter is how many seconds a client waits at least between two stores of
	// a draft; only for who writes by the link.
	StoreAfter int `json:"storeAfter,omitempty"`
	// ReadOnly is null, or the byte or page quota that makes the space read
	// only for everyone who writes in it (see "Read-only over a quota"). The
	// engine of one local space has no quotas: always null.
	ReadOnly *ReadOnly `json:"readOnly"`
}

// SpaceOpenTo is who may open a space beside its members, "organization" or
// "signedIn" (also who has its link), and what they may do there: Access is
// "read" or "edit".
type SpaceOpenTo struct {
	Who    string `json:"who"`
	Access string `json:"access"`
}

// ReadOnly says which quota a space is read only over, and whose it is.
type ReadOnly struct {
	// Quota is "bytes" or "pages"; Scope is "person" (the first owner's own
	// limit) or "tenant" (the organization's total).
	Quota string `json:"quota"`
	Scope string `json:"scope"`
	Limit int64  `json:"limit"`
	Used  int64  `json:"used"`
}

// SpaceStorage is the storage block of a Space.
type SpaceStorage struct {
	Cache  string      `json:"cache"`
	Assets string      `json:"assets"`
	Remote *RemoteNote `json:"remote"`
	// AssetsRemote is Remote for the attachments.
	AssetsRemote *RemoteNote `json:"assetsRemote"`
	// AssetsRequired is what an attachment repository of the space has to be, "any" or a provider's id, whether the
	// space has one yet or not; left out while nothing is asked, and told like Bytes.
	AssetsRequired string `json:"assetsRequired,omitempty"`
	// Bytes is the space's measured size on the server, left out when it was
	// never measured; only a caller with manage is told it. The local engine leaves
	// it unset.
	Bytes *int64 `json:"bytes,omitempty"`
	// RemovedBytes is what attachments a cleanup removed still take on the server until
	// their 30 days end, in none of the sizes; left out when there are none. Told like
	// Bytes.
	RemovedBytes *int64 `json:"removedBytes,omitempty"`
	// ArchivedAt is when the space was archived (cache "archived" or "restoring").
	ArchivedAt *string `json:"archivedAt,omitempty"`
	// Restore is where a restore that runs for the space stands.
	Restore *RestoreNote `json:"restore,omitempty"`
}

// RestoreNote is where the restore of a space stands: its phase and the
// seconds it is estimated to need.
type RestoreNote struct {
	Phase string `json:"phase"`
	ETA   int    `json:"eta"`
}

// RemoteNote is a requirement a space does not meet yet.
type RemoteNote struct {
	Required string `json:"required"`
	Deadline string `json:"deadline"`
	Overdue  bool   `json:"overdue"`
	// Administrators are the people who can connect the space's organization to a
	// platform; only the answer to whoever made the space names them.
	Administrators []PersonRef `json:"administrators,omitempty"`
}

// PersonRef names a person.
type PersonRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
