// Shapes of docs/api.md.

// What a caller may do in a space (docs/api.md, "Space"). The app shows or hides
// controls by these and never by the name of a role.
export type Permission = 'read' | 'write' | 'members' | 'manage'
// The caller's role in a space. Empty for an administrator who is not a member.
export type SpaceRole = 'owner' | 'editor' | 'viewer'
// What a member or a group of a space holds, as the server stores and names it: a built-in role's name (SpaceRole), or the
// id of a space role of the space's organization ("" where the permissions are held by no role exactly). The permissions
// say what it gives, whatever the name; the name of a custom one is read from the role list (GET /api/spaces/{space}/roles).
export type RoleRef = string

// A space's icon (docs/api.md, "A space's icon"): one emoji, the name of a Lucide icon, or an image at an address that
// changes with it. A Lucide icon may carry one of the eight colors of an icon (absent: the color of the text).
export type SpaceIcon = { emoji: string } | { icon: string; color?: IconColor } | { url: string }

export interface SpaceInfo {
  id: string
  name: string
  // null (or absent, from a server that does not say) when the space has none: the app draws nothing.
  icon?: SpaceIcon | null
  // For showing ("Owner", "Viewer"); never for deciding what is allowed. The id of a space role of the organization
  // when a custom role holds exactly the permissions.
  role: RoleRef
  // The name of that space role; absent for a built-in role.
  roleName?: string
  // What the caller may do here.
  permissions: Permission[]
  // Whether the caller may download an export of the space (the setting exports.members, docs/api.md, "Exports and
  // downloads"). Absent from a server that does not say: taken as allowed (it answers 404 to the routes it lacks).
  canExport?: boolean
  // True while an administrator has switched the space off: it stays in the
  // list, but nothing in it can be opened.
  disabled?: boolean
  // Made together with the account.
  personal: boolean
  // `local` (the repository lives on the server only) or the state of the
  // remote it follows. A server that does not say is taken to be local.
  sync?: SyncState
  // The folder quick notes go to: a folder path, never empty. Only a name; the
  // folder exists once a page has been made in it.
  inbox: string
  // The folder the space is kept in on this computer. Only an engine that serves several spaces says it.
  path?: string
  // The engine made the folder, in its own data folder, so removing the space may also delete its files. Only an
  // engine that serves several spaces says it, and only when true.
  managed?: boolean
  // On a space an administrator is not a member of: the audited view this session has open, null when there is none.
  view?: AdminViewState | null
  // From 3.2 `role` and `permissions` are the effective ones (the person's own
  // role and their groups' together). The person's own role, "" when they reach
  // the space only through groups, and whether a group of theirs is a member.
  directRole?: RoleRef
  directRoleName?: string
  viaGroups?: boolean
  // What the space's copy on the server is and what the storage policy asks of
  // it (docs/api.md, "Server storage"). Absent in single-user mode.
  storage?: SpaceStorage
  // The caller's own view of the space (docs/api.md, "Pinned and recent spaces"): pinned, when (RFC 3339, the order the
  // pinned spaces are shown in), and when it was last opened (null: not since this was kept). Absent from a server that
  // does not say.
  pinned?: boolean
  pinnedAt?: string | null
  visitedAt?: string | null
  // How the space is open to its organization (docs/api.md, "Sharing: a space open to its organization"): the
  // organization's access is part of what the caller may do; the caller is no member and put it in their list; and what
  // the organization has now (null: not open). Absent from a server that does not say: not open.
  // What may be attached: extensions or ["*"]; absent where there is no rule (docs/api.md, "Which types may be
  // attached").
  attachmentTypes?: string[]
  viaOrganization?: boolean
  added?: boolean
  openTo?: OpenTo
  // The link of the space is part of what the caller may do (docs/api.md, "A whole space by its link"); absent from a
  // server that does not say: no. `storeAfter` is for who writes by it only: how many seconds to wait at least between
  // two stores of a draft.
  viaLink?: boolean
  storeAfter?: number
  // Set while a byte or page quota the space counts toward is over: everyone who writes in it is refused (docs/api.md,
  // "Read-only over a quota"). null (or absent, from a server that does not say) when it is not.
  readOnly?: SpaceReadOnly | null
}

// --- sharing (docs/api.md, "Sharing: a space open to its organization") -------------------------------------------------

// Who may open a space beside the people with a role in it, and what they may do there: '' with `members` (nobody
// else), 'read' or 'edit' with every other. The last two steps are for people who have the link; 'anyone' is a page's only.
export type GeneralWho = 'members' | 'organization' | 'signedIn' | 'anyone'
export type GeneralLevel = '' | 'read' | 'edit'
export interface GeneralAccess {
  who: GeneralWho
  access: GeneralLevel
}
// One step of `who` that the settings leave, with what may be given at it.
export interface GeneralChoice {
  who: GeneralWho
  access: GeneralLevel[]
}
// The general access in effect; null while the space is for its members only.
export type OpenTo = GeneralAccess | null
// What limits the choices: the setting, whose value or rule it is, and that layer's note ('' for none).
export interface SharingReason {
  key: string
  by: 'site' | 'tenant'
  mode: 'lock' | 'tighten' | 'restrict'
  note: string
}
// GET and PUT /api/spaces/{space}/sharing.
export interface SpaceSharing {
  // null for a personal space, which cannot be open, and for any space of the personal home: it has no step
  // `organization`.
  organization: { id: string; name: string } | null
  // The choice stored for the space, and what counts now.
  general: GeneralAccess
  inEffect: GeneralAccess
  // The choices the settings leave, narrowest first; only `inEffect` while the access is forced.
  choices: GeneralChoice[]
  reason: SharingReason | null
  // The link of the whole space ("A whole space by its link"), and whether an administrator took the space's publishing
  // down: no link opens until it is lifted. Absent from a server that has no such links.
  link?: SharingLink | null
  takenDown?: boolean
  canChange: boolean
  // May choose and leave `signedIn`, and use the routes of the link.
  canLink?: boolean
  // An administrator who is not a member: only what is narrower than `general` can be saved.
  narrowOnly: boolean
}

// --- sharing one page (docs/api.md, "Sharing one page, and links") ----------------------------------------------------

// GET and PUT /api/spaces/{space}/pages/{id}/sharing, and what the routes of its link answer.
export type PageLevel = 'read' | 'edit'
export interface PagePerson {
  id: string
  username: string
  name: string
  // The address the page's people know them by; absent when there is none.
  email?: string
  access: PageLevel
  // '' while the settings let the name open nothing, or the person cannot sign in.
  inEffect: PageLevel | ''
  outside: boolean
}
export interface PageInvite {
  id: string
  email: string
  access: PageLevel
  state: 'waiting' | 'ended'
  expires: string
  // When the mail can be sent again; null: not any more.
  resend: string | null
}
// What can be given to a person of the organization, and to everybody else ([]: nobody else can be added).
export interface PageAdding {
  access: PageLevel[]
  outside: PageLevel[]
  mail: boolean
  registration: boolean
  max: number
}
export interface FoundPerson {
  id: string
  username: string
  name: string
  // '' when the caller is told none.
  email: string
  outside: boolean
}
export type PersonToAdd = { id: string } | { username: string } | { email: string }
export interface PageSharing {
  // null for a page of a personal space and of the personal home: it has no step `organization`.
  organization: { id: string; name: string } | null
  // The choice stored for the page, and what counts now.
  general: GeneralAccess
  inEffect: GeneralAccess
  choices: GeneralChoice[]
  reason: SharingReason | null
  // An administrator took the space's publishing down: no link opens until it is lifted.
  takenDown: boolean
  link: SharingLink | null
  // The space's public site, a switch of the step `anyone`; `url` and `slug` while the page is on it.
  // `withheld`: the words that keep the public version from being served, [] for none; `on` stays true.
  site: { offered: boolean; on: boolean; url: string; slug: string; withheld: string[] }
  // The people added by name, the last one first. `outside`: not in the space's organization.
  people: PagePerson[]
  // The addresses that wait, the last one first; none for who may not change the people.
  invited: PageInvite[]
  adding: PageAdding
  // Who has the page through its space.
  space: { members: number; general: GeneralAccess }
  // `people`: may choose `members` and `organization`. `link`: may choose and leave the link steps, and use the link's
  // own routes.
  can: { people: boolean; link: boolean }
  // An administrator who is not a member: only what is narrower than `general` can be saved.
  narrowOnly: boolean
}
export interface SharingLink {
  // With the key after the `#`; '' for who may not change the link.
  url: string
  ends: string | null
  // How many people with an account opened the page by it (at most 1,000).
  opened: number
}
// The body of the PUT. `site` left out leaves the site as it is; `slug` only with `site: true`.
export interface PageSharingChange extends GeneralAccess {
  site?: boolean
  slug?: string
}
// GET …/sharing/opened: who opened the page by its link, and who is blocked, newest first.
export interface PageOpener {
  id: string
  username: string
  name: string
  at: string
  blocked: boolean
}
export interface PageOpeners {
  people: PageOpener[]
  next: string
}
// POST /api/links/{link}/open. `guest`: read without an account, by a pass the browser keeps. A whole space has `page` ''.
export interface OpenedLink {
  kind: 'page' | 'space'
  space: string
  page: string
  access: PageLevel
  guest: boolean
}
// GET /api/shared/{space}/{id}: a page for a reader who has only that page. `body` names nothing of the space: a link to
// a page is `hidden:{code}`, with the page's id as its title when it is in `openLinks`; files are under `files/`.
export interface SharedPage {
  id: string
  // null for everybody who does not stand in the space's organization.
  space: { id: string; name: string } | null
  title: string
  body: string
  cover: string
  updated: string
  rev: string
  access: PageLevel
  guest: boolean
  openLinks: string[]
  // Whether the reader may take a copy of the page: the rule of its space (exports.members), as for one who reads the
  // space and does not manage it. Absent from a server that does not say: taken as not allowed.
  canExport?: boolean
  // Why somebody who may edit only reads: the text cannot be given whole, or a quota takes nothing of theirs.
  readOnly?: 'text' | 'quota'
  // With `edit`: whether the title too, how many seconds to wait at least between two stores of the draft, the largest
  // file in bytes they may write here (not the one of `/api/meta`), and the caller's own draft (or how the last one was
  // written).
  editTitle?: boolean
  storeAfter?: number
  maxUpload?: number
  attachmentTypes?: string[]
  draft?: SharedDraft
  committed?: CommittedDraft
  // In the answer to a save, as in `Page`.
  textRev?: string
  merged?: true
  // As in `Page`; `access` is then `read`.
  newerFormat?: boolean
  // For somebody without an account, where such people may change the page: `full` while it takes nothing of theirs.
  guestEdit?: 'on' | 'full'
}
// A draft of a shared page: `PageDraft` with the title in place of the header.
export type SharedDraft = Omit<PageDraft, 'meta'> & { title: string }
export type SharedDraftInput = Omit<DraftInput, 'meta'> & { title?: string }
// All that a person is told of a page an address of theirs was invited to.
export interface PageInvitation {
  by: string
  // The inviter's account, '' when it is gone; absent from a server that does not say.
  byId?: string
  email: string
  access: PageLevel
}
export interface SharedInvited {
  invited: PageInvitation
}
export interface SharedPageState {
  rev: string
  access: PageLevel
  // Seconds until the next question.
  pollAfter: number
  // As in `SharedPage`.
  canExport?: boolean
  // How many people without an account change the page now; absent for none.
  guests?: number
}
// What people without an account typed and could not be written into the page (docs/api.md, "Editing without signing
// in"), for those who can edit it.
export interface HeldGuestText {
  id: string
  version: string
  at: string
  until: string
  why: 'conflict' | 'access' | 'content'
  baseRev: string
  body: string
  // The text they started from; absent when it is not known any more.
  base?: string
}
export type GuestsPaused = '' | 'held' | 'size' | 'space' | 'site' | 'quota'
export interface PageGuests {
  mark: { before: string; since: string; last: string } | null
  paused: GuestsPaused
  waiting: number
  held: HeldGuestText[]
}
// A page of a space with some of them, or where guests wrote as much as they may.
export interface GuestTextsOfPage {
  page: string
  count: number
  bytes: number
  oldest?: string
  paused?: 'held' | 'size'
}
// A space with some of them, for the site's administrators: how much, never what.
export interface GuestTextsOfSpace {
  space: string
  count: number
  bytes: number
  oldest: string
  paused?: 'space' | 'held'
}
// What both answer to a person who can read the space: the page's address in the app.
export interface SharedRedirect {
  redirect: string
}
// GET /api/shared: the pages and spaces the person opened by a link and can read now. A space has `page` '' and its name
// as `title`.
export interface SharedItem {
  kind: 'page' | 'space'
  space: string
  page: string
  title: string
  at: string
  access: PageLevel
  // Who added them by name; '' for a page they opened by its link.
  by: string
  // Of a space that has one; an older server does not say it.
  icon?: SpaceIcon
}
export interface SharedList {
  items: SharedItem[]
  next: string
  // On the first page only: the invitations that wait for an address the person holds, without a title.
  invited?: (PageInvitation & { space: string; page: string; at: string })[]
}

// One space of GET /api/spaces/open; `access` is the caller's own, `listed` says it is in their list already.
export interface OpenSpace {
  id: string
  name: string
  icon: SpaceIcon | null
  access: 'read' | 'edit'
  listed: boolean
}
export interface OpenSpaceList {
  spaces: OpenSpace[]
  next: string
}

// The quota a space is read only over, and whose it is: the first owner's own limit (person) or the organization's
// total (tenant).
export interface SpaceReadOnly {
  quota: 'bytes' | 'pages'
  scope: 'person' | 'tenant'
  limit: number
  used: number
}

// What a space's copy on the server is.
export type CacheState = 'local' | 'full' | 'partial' | 'evicted' | 'archived' | 'restoring'
// A requirement of the storage policy that the space does not meet yet: any
// remote, or one through the provider of that id (2.7b's connections).
export interface RemoteNotice {
  required: string
  deadline: string
  overdue: boolean
}
// Where the attachments of a space are (docs/api.md, "Attachments on the server's disk"): files of its repository, an
// attachment repository, the site's bucket, or files on the server's disk. A server may come to say another word, which
// means that they are kept apart (lib/attachmentPlace).
export type StorageAssets = 'space' | 'repository' | 'bucket' | 'disk'
// What a request that connects or moves a space says once the person has agreed that its attachments on the server stay
// there; without it, such a space is refused (409 attachments_stay).
export type AttachmentsChoice = 'stay'
// What GET /api/admin/storage/attachments answers: the files on the server's disk.
export interface AttachmentStoreStatus {
  state: 'ok' | 'unavailable'
  files: number
  bytes: number
  // Removed by a cleanup, in their 30 days.
  removedFiles: number
  removedBytes: number
  owed: number
  owedError: string
  holdUntil: string | null
  missing: number
  missingFiles: { space: string; path: string }[]
}
// What a last day is asked of: the notes, the attachments, or both (docs/api.md, "Attachments on their own").
export type MissingPart = 'notes' | 'assets'
export interface SpaceStorage {
  cache: CacheState
  assets: StorageAssets
  // null unless the policy asks something of this space that it does not have yet.
  remote: RemoteNotice | null
  // The same for the attachments: null when they are asked nothing or meet it. A server before them says nothing.
  assetsRemote?: RemoteNotice | null
  // What an attachment repository of the space has to be, `any` or a provider's id, also while it has none or meets it;
  // absent while nothing is asked.
  assetsRequired?: string
  // The space's measured size on the server. Only a caller with `manage` is told it, and not while the space was never
  // measured.
  bytes?: number | null
  // What the attachments a cleanup removed still take until their 30 days end, in none of the sizes. Told like `bytes`,
  // and absent when there are none.
  removedBytes?: number
  // While the space is archived or restoring: when it was archived, and how far a restore that runs for it stands.
  archivedAt?: string | null
  restore?: RestoreNote
}
// Where the restore of a space stands: its phase and the seconds it is estimated to need.
export interface RestoreNote {
  phase: string
  eta: number
}
export interface MetaResponse {
  // The build's version: told to site administrators only (and in single-user mode); absent for everyone else.
  version?: string
  // The number of the interface between an app and a server, 1 now; and the lowest version of each kind of app that the
  // site talks to, where there is one (docs/api.md, "An app that is too old").
  api?: number
  clients?: Partial<Record<'desktop' | 'ios' | 'android', { min: string }>>
  // The largest file, in bytes, the server accepts as an upload.
  maxUpload: number
  // The largest body, in bytes, the server accepts for an import.
  maxImport: number
  // The address people reach the server at, without a trailing slash (on an organization's host: that host's). Absent
  // from the engine and from a server without one. What is given to another person is made by lib/publicAddress.
  publicUrl?: string
  // Somebody without an account may change a page somewhere on the site, or what was typed that way is still there
  // (docs/api.md, "Editing without signing in").
  guests?: true
  spaces: SpaceInfo[]
}

// Something an import left out. `code`: why, as a word; `reason` says it in English and is not for the interface. `limit`:
// how large it may be, in bytes, where it was too large. `page`: the page in the zip whose link to it stays as written.
export interface ImportSkipped {
  path: string
  reason: string
  code?: string
  limit?: number
  page?: string
}

// What an import did (docs/api.md, "Import"). `skipped` is at most 200 entries;
// `skippedMore` counts the ones beyond that and is absent when there are none.
export interface ImportReport {
  pages: number
  files: number
  skipped: ImportSkipped[]
  skippedMore?: number
  // How many files were left out for their type, by extension ("" for none).
  refusedTypes?: Record<string, number>
}

// The answer to storing a file for a page: `path` is what goes into the page.
export interface UploadedAsset {
  path: string
  name: string
  size: number
}

export interface PageSummary {
  id: string
  path: string
  folder: string
  title?: string
  subtitle?: string
  // Where the text comes from: a list like the tags (a person, a book, a film).
  source: string[]
  label: string
  untitled: boolean
  tags?: string[]
  type?: string
  // The type the page has: its header's, else its folder's (see "Page types").
  effectiveType?: string
  created?: string
  updated: string
  excerpt?: string
  // The page's own icon (a Lucide name or an emoji) and color, from its header.
  icon?: string
  color?: string
  // The page's cover image as a path from the root of the space ("/assets/…"), to fetch with `fileUrl`. Absent when
  // it has none, or when its header names an external address: a listing never loads another host.
  cover?: string
  // Only with `props: true` in the listing (the table view): the header's keys
  // that are not built in, as plain values, and the rev a change of them needs.
  props?: Record<string, unknown>
  rev?: string
  // With `props`: the keys whose value there is not the whole of what the header
  // holds (cut text, a list that lost elements, an object). Absent when none. A
  // cell must not write such a copy back.
  partialProps?: string[]
  // Only with `body: true` in the listing (continuous reading): the Markdown.
  body?: string
  // True when the page is pinned in the folder it is in (see "Folder pins").
  pinned?: boolean
  // Where anyone can read the page (docs/api.md, "Public pages"); null when it is not public.
  public?: PublicRef | null
}

// The public address of a public page.
export interface PublicRef {
  url: string
}

// The page header as the server serves it. Fields the app does not know about
// are sent back exactly as received; the server decides the key order.
export type PageMeta = Record<string, unknown>

// What the 404 of a shared page that is gone carries for the person who was editing it.
export interface SharedGoneDraft {
  version: string
  baseRev: string
  // "" unless they could change the title.
  title: string
  body: string
  updated: string
  stale: true
}
// The caller's draft of a page (docs/api.md, "Drafts"). `stale` means the file
// moved on since `baseRev`, so the draft cannot be committed as it is.
export interface PageDraft {
  // Opaque; new each time the draft is stored. What `prev` and commit's
  // `version` refer to, since `updated` only has one-second resolution.
  version: string
  baseRev: string
  meta: PageMeta
  body: string
  updated: string
  stale: boolean
  // `meta` and `body` are the draft's merged with what others saved since its base; `baseRev` is the file's rev
  // (docs/api.md, "Merging on save"), and `textRev` is what that text stands for.
  merged?: true
  textRev?: string
}

// Someone whose changes a merge brought into the text (docs/api.md, "Who made the merged changes").
export interface MergedPerson {
  name: string
  at: string
}

// With `merged`: whose changes came in. Each key is left out when there is nothing for it.
export interface MergeAttribution {
  // The others, each once, newest first, at most 5; `mergedMore` counts the rest.
  mergedBy?: MergedPerson[]
  mergedMore?: number
  // The person's own changes made elsewhere are among them.
  mergedSelf?: true
  mergedAt?: string
}

export interface CommittedDraft extends MergeAttribution {
  version: string
  rev: string
  textRev: string
  // The file has what others saved since the draft's base as well.
  merged?: true
}

export interface Page extends MergeAttribution {
  id: string
  path: string
  folder: string
  rev: string
  // Only the answer to a save or a commit carries it: the rev the text that was sent stands for, before the
  // server rewrote links in it (the save was based on a rev before a page it links to moved). Equal to `rev`
  // when nothing was rewritten. Text typed while the save was out is based on it, not on `rev` (docs/api.md,
  // "Typing during a save").
  textRev?: string
  // In the same answers: the file has what others saved since `baseRev` as well (docs/api.md, "Merging on save").
  merged?: true
  updated: string
  meta: PageMeta
  // The header exactly as the file has it (the text between the `---` lines),
  // for showing the file as written. What a save writes is `meta` alone.
  header?: string
  body: string
  // Only `GET .../pages/{id}` carries it, and only when the caller has one.
  draft?: PageDraft
  // The server applied the caller's draft to the file on its own (the idle commit): the version of that draft, the
  // rev that gave the file (`rev` is another one when others saved since), and the rev the draft's text stands for (see
  // `textRev`). Set
  // by `GET .../pages/{id}` with no draft, and on the `current` of a draft 409 with `draft: null`; never with a draft.
  committed?: CommittedDraft
  // The type the page has: its header's `type`, else its folder's, else "".
  effectiveType?: string
  // Who made the newest commit that changed the page, and when (RFC 3339): the author's name as Git has it, never the
  // address. Absent when no commit of the page is known, such as a page not committed yet.
  lastEditor?: { name: string; at: string }
  // The keys of `meta` that a listing holds only in part (the summary's list, judged by the server from
  // the file); absent when none. A cell must not write such a key back.
  partialProps?: string[]
  // Only `GET .../pages/{id}` carries it: the page lets a person edit it who only reads the space (docs/api.md, "Editing
  // in the space").
  pageAccess?: { access: 'edit'; editTitle: boolean }
  // Only `GET .../pages/{id}` carries it, and only when true: the page is pinned in the folder it is in.
  pinned?: boolean
  // Where anyone can read the page, null when it is not public (see "Public pages").
  public?: PublicRef | null
  // Only when true: a newer version made the page, and the server changes nothing in it (lib/pageFormat).
  newerFormat?: boolean
}

export interface DraftReceipt {
  version: string
  baseRev: string
  updated: string
  stale: boolean
}

export type SortKey = 'updated' | 'created' | 'title' | '-updated' | '-created' | '-title'
// The order people dragged (docs/api.md, "Manual order"): with `view`, the id of the view whose `order` it follows.
export type ManualSort = 'manual'
// Sorting by a property of the header: `prop:status`, `-prop:status`.
export type PropSort = `prop:${string}` | `-prop:${string}`

// One condition of a table's filter (docs/api.md, "Filtering by properties").
export type FilterOp = 'in' | 'range' | 'empty' | 'notEmpty' | 'contains'
export interface PropFilter {
  key: string
  // `notIn` is the server's too (has a value and none of the given ones); the table's own form never makes it,
  // a board's "other values" column and a saved view do.
  op: FilterOp | 'notIn'
  values?: (string | number | boolean | null)[]
}

export interface ListParams {
  folder?: string
  recursive?: boolean
  tag?: string[]
  q?: string
  // With `q`: `title` searches titles only.
  in?: 'title'
  // Days (`2026-11-01`, UTC), both ends included. `updated*` is when the file
  // was last written; `created*` is the header's own date.
  updatedFrom?: string
  updatedTo?: string
  createdFrom?: string
  createdTo?: string
  sort?: SortKey | PropSort | ManualSort
  // With `sort: 'manual'` (and only then): the view of the folder or tag listed whose order is followed.
  view?: string
  // Conditions on properties; all must hold.
  filter?: PropFilter[]
  // Put `props` and `rev` in the summaries (the table view does).
  props?: boolean
  // Put the Markdown `body` in the summaries; the limit is then at most 20.
  body?: boolean
  limit?: number
  cursor?: string
  // `first`: the folder's pinned pages come ahead of the rows, on the first page (`pinned` and `pinsRev`).
  // For the listing of one folder only, with no search, tag, filter, dates, subfolders or body. The pinned summaries
  // carry no `props` or `rev`.
  pins?: 'first'
}
// One space's best matches of a search over every space (`GET /api/search`): at most 5, by relevance.
export interface SearchGroup {
  space: { id: string; name: string; icon: SpaceIcon | null }
  items: PageSummary[]
  // Pages that only the person's own draft matches, at most 5 (see PageList). `items` may then be empty.
  drafts?: PageSummary[]
  // The space has more matches: its own search lists them.
  more: boolean
}
// `GET /api/search`: results by space (relevance is only comparable inside one space). `searched` of `total` spaces
// are done, counting the earlier requests of the cursor; `next` goes on with the rest ('' when none is left).
export interface SearchAll {
  groups: SearchGroup[]
  searched: number
  total: number
  next: string
  skipped: { archived: number; disabled: number }
}

export interface PageList {
  // With `pins: 'first'` the rows leave the pinned pages out (on every page).
  items: PageSummary[]
  next: string
  // With `q`, on the first page: the pages that only the person's own draft matches, not their file. They are not in
  // `items`, and are named and quoted by the draft.
  drafts?: PageSummary[]
  // With `pins: 'first'`, on the first page: the pinned pages in order, and the rev a reorder is based on.
  pinned?: PageSummary[]
  pinsRev?: string
}

// The pages pinned in a folder, in order, and the rev a reorder is based on.
export interface FolderPins {
  folder: string
  pins: string[]
  rev: string
}

// A page that links to this one (`GET …/pages/{id}/backlinks`).
export interface Backlink {
  id: string
  path: string
  title: string
  untitled: boolean
  // The paragraph the link is in, as plain text; "" when the file no longer has the link.
  excerpt: string
}
export interface BacklinkList {
  items: Backlink[]
  next: string
  total: number
}
// One link of a page, in the order of the text (`GET …/pages/{id}/links`).
export interface PageLink {
  text: string
  // The file the link names, from the root of the space.
  path: string
  id?: string
  anchor?: string
  broken: boolean
  // The target is there but has no heading of the anchor (the link opens the page at its top).
  anchorBroken?: boolean
  target?: { id: string; path: string; title: string; untitled: boolean }
}
export interface PageLinkList {
  items: PageLink[]
}
// One heading of a page, in the order of the text (`GET …/pages/{id}/headings`): `anchor` is what a link's `#` names.
export interface PageHeading {
  level: number
  text: string
  anchor: string
}
export interface PageHeadingList {
  items: PageHeading[]
}

export interface CreatePageInput {
  folder?: string
  meta?: PageMeta
  body?: string
  // The template to start from: left out for the folder's (or the quick-note) default, "" for none.
  template?: string
  // The browser's offset in minutes east of UTC, for {{date}}, {{time}} and {{datetime}} (UTC when left out).
  tz?: number
}
export interface SavePageInput {
  baseRev: string
  meta: PageMeta
  body: string
}
// Storing a draft says which version it replaces ("" when none is known).
export interface DraftInput extends SavePageInput {
  prev: string
  // Which edits the text contains (editor/editMark.ts); the version of the stored draft ends in it, after a dot.
  mark?: string
  // The person was shown the file at `baseRev` beside this text and chose the text.
  chosen?: true
}

// --- page types (docs/api.md, "Page types") ----------------------------------------

export type FieldKind =
  'text' | 'longtext' | 'select' | 'multiselect' | 'date' | 'number' | 'checkbox' | 'url' | 'other'
export interface TypeField {
  key: string
  // "" when the file gives none: show the key.
  title: string
  kind: FieldKind
  // For select and multiselect.
  options?: string[]
  // The field's schema as the file has it.
  schema?: unknown
}
export interface PageType {
  // The file name; what a header's `type` says. Never changes.
  name: string
  // "" when the file gives none: show the name.
  title: string
  // The Git blob id of the type's file: a change or a delete is made from it (`baseRev`).
  rev: string
  fields: TypeField[]
  // The default icon and color of the pages of the type (`x-icon`, `x-color` of its file).
  icon?: string
  color?: string
  // Set when the file cannot be used; the fields are then empty.
  error?: string
}
// A template page of .petalbook/templates (docs/api.md, "Templates"). The list leaves `body` out.
export interface PageTemplate {
  // The file name without .md; the template's id.
  name: string
  path: string
  rev: string
  meta: PageMeta
  body?: string
}
export interface TemplateDefaults {
  folders: Record<string, string>
  quickNote: string
}
export interface TemplatesResponse {
  templates: PageTemplate[]
  defaults: TemplateDefaults
}
export interface PutTemplateInput {
  // "" makes the template; otherwise the rev it was read at.
  baseRev: string
  meta: PageMeta
  body: string
}
// What the check page lists (docs/api.md, "Checks"), in this order.
export type ProblemKind =
  | 'no_id'
  | 'duplicate_id'
  | 'bad_header'
  | 'type_mismatch'
  | 'not_in_type'
  | 'broken_link'
  | 'broken_anchor'
  | 'missing_asset'
  | 'duplicate_title'
  | 'unreferenced_attachment'
  | 'icon_invalid'
export type ProblemFix = 'add_id' | 'remove_fields'
export interface Problem {
  kind: ProblemKind
  path: string
  // The page, when the file is one.
  id?: string
  message: string
  // The current rev of the file the problem is in: the baseRev of POST .../checks/fix
  // (a file without an id has no page to read it from).
  rev: string
  // bad_header: {line}; duplicate_id and duplicate_title: {paths}; type_mismatch and
  // not_in_type: {fields}; broken_link: {target, line}; broken_anchor: {target}; missing_asset: {target}; unreferenced_attachment: {path, bytes,
  // since}; icon_invalid: none (its path is the image of the space's icon).
  detail?: Record<string, unknown>
  fix: ProblemFix | null
}
export interface ChecksParams {
  kind?: ProblemKind
  cursor?: string
}
export interface ChecksResponse {
  // Every kind, listed or not.
  counts: Record<ProblemKind, number>
  items: Problem[]
  next: string
}
// Attachments no page refers to (docs/api.md, "Attachments no page refers to"): removed by hand after a look, and put
// back for 30 days.
export interface CleanupAttachmentsInput {
  // Up to 1000 paths, or `all` (the files the checks list now, up to 1000: `more` says there are others).
  paths?: string[]
  all?: boolean
  dryRun?: boolean
}
export type KeptReason = 'referenced' | 'missing' | 'recent' | 'invalid'
export interface AttachmentFile {
  path: string
  bytes: number
}
export interface CleanupAttachmentsResult {
  removed: AttachmentFile[]
  kept: { path: string; reason: KeptReason }[]
  // The commit that removed them; null for a dry run, or when nothing was removed.
  commit: string | null
  more?: boolean
}
export interface RemovedAttachment {
  path: string
  bytes: number
  removedAt: string
  removedBy: string
  // null where no commit was made: the files are on the server's disk or in the bucket.
  commit: string | null
}
// The automatic cleanup of those files (docs/api.md, "Automatic cleanup"): the space's own values (null follows the
// layers above) and what is in force. A layer above may lock a value (409 setting_locked) or cap the days.
export interface AutoCleanup {
  enabled: boolean | null
  days: number | null
  effective: { enabled: boolean; days: number }
  // The layer that decides each: space, tenant, site or default.
  enabledBy: 'space' | 'tenant' | 'site' | 'default'
  daysBy: 'space' | 'tenant' | 'site' | 'default'
  enabledLocked: boolean
  // A layer above restricts the switch to off: the space may turn it off, not on (409 setting_restricted).
  enabledOnlyOff: boolean
  daysLocked: boolean
  daysMin: number
  daysMax: number
}
// A write: a key that is there is set, null follows the layers above again.
export interface AutoCleanupInput {
  enabled?: boolean | null
  days?: number | null
}
// Public pages (docs/api.md, "Public pages"). The section of a space's space.yml.
// The GitHub Pages target of a space: a repository that is not the space's own remote.
export interface GithubPagesTarget {
  // "owner/name".
  repository: string
  branch: string
  // Whose credential reaches it: the GitHub App's installation, or the person's own connection.
  via: 'app' | 'user'
  // A custom domain, null for none.
  domain: string | null
}
export interface PublishSection {
  site: boolean
  githubPages: GithubPagesTarget | null
  slug: string
  title: string
  // The page shown at the space's address, null for the list of its public pages.
  home: string | null
  // Header fields shown on a public page besides its title, body and date.
  fields: string[]
  showFolders: boolean
  index: boolean
  theme: 'default'
}
export interface PublishedPage {
  id: string
  title: string
  slug: string
  url: string
}
// GET and PUT .../publishing.
export interface Publishing {
  publish: PublishSection
  // The targets the settings above the space allow.
  targets: { site: boolean; githubPages: boolean }
  // The space's pages are served now.
  serving: boolean
  // The address of the space's pages, "" until it has a slug.
  url: string
  // An administrator took publishing down: until they lift it nothing is served.
  // `by` is who took them down: only the site's administrators lift what the site did (409 site_decision).
  takenDown: { at: string; reason: string; by: HandledBy } | null
  // How many public pages could not be stored (too large) and are not served.
  notPublished: number
  // The public pages that are not served because the filter refuses their latest version, at most 100, and how many
  // there are. They are not in `pages`.
  withheld: WithheldPage[]
  withheldCount: number
  // The words of a public title that is not shown (the slug stands for it), [] otherwise.
  titleWithheld: string[]
  pages: PublishedPage[]
  // The `after` of the next 200 pages, "" for none.
  next: string
  // null for a space with no GitHub Pages target.
  githubPages: GithubPagesState | null
}
// GET .../publishing/name?name=: whether the space may be public under that name, as a save would say.
export type PublishNameCheck = { available: true } | { available: false; reason: 'invalid' | 'taken' | 'refused' }
export interface WithheldPage {
  id: string
  title: string
  words: string[]
}
// The state of the GitHub Pages target (GET .../publishing, POST .../publishing/github-pages/publish).
export interface GithubPagesState {
  repository: string
  branch: string
  // A push is due or a retry waits ("waiting"), one is under way ("pushing"), or none is ("idle").
  state: 'idle' | 'waiting' | 'pushing'
  lastPush: { at: string; commit: string; files: number; bytes: number } | null
  lastError: {
    at: string
    code: string
    message: string
    // When the failures began, and how many tries there were; `next` is when the next one is due.
    since: string
    attempts: number
    next: string | null
  } | null
  // GitHub's own Pages setting as the last push saw it: on, off (it could not be turned on), unknown, or "" before a push.
  pages: { state: 'on' | 'off' | 'unknown' | ''; url: string; branch: string }
  // What the last push left out: `taken` (the branch has a file there that is not the server's), `changed` (the server
  // wrote it and someone changed it since), `too_large`, `missing` and `unavailable` (attachments: gone for good, and not
  // to be read at the moment). `id` and `title` name the page it is the page of, else "".
  notPublished: {
    path: string
    reason: 'taken' | 'changed' | 'too_large' | 'missing' | 'unavailable'
    id: string
    title: string
  }[]
}
export interface PublishPageResult {
  publish: boolean
  slug: string
  url: string
}
export interface FixCheckInput {
  kind: 'no_id' | 'not_in_type'
  path: string
  // The rev of the file as it was listed.
  baseRev: string
}
export interface FolderBinding {
  folder: string
  type: string
}
export interface TypesResponse {
  types: PageType[]
  bindings: FolderBinding[]
  // What the server did about a settings file it could not use (docs/api.md, "Settings files that cannot be used").
  // Only for those who manage the space; absent for anyone else, and when there is nothing to tell.
  settingsNotices?: SettingsNotice[]
}
// A version of a settings file: a commit, or (without one) a change in the folder that is in no commit yet.
export interface SettingsVersion {
  commit?: string
  time: string
}
export interface SettingsNotice {
  // The settings file or type file, as a path in the space.
  file: string
  // One entry of it (`Tang`, `Tang: views`), or "not a folder" for a link or a file where a folder belongs.
  entry?: string
  // The file in the space is still the one that cannot be used; false once it was put right.
  unreadable: boolean
  since?: SettingsVersion
  restoredFrom?: SettingsVersion
  // Where the file as it was is kept.
  copy?: string
  repairedAt?: string
  // The entries that could not be read even one by one ("*": none of it).
  lost?: string[]
}
// What `PUT .../types/{name}` takes: the whole of what the type is to be.
export interface TypeInput {
  // The `rev` of the type this is made from; "" or absent to make one.
  baseRev?: string
  title: string
  fields: { key: string; title?: string; kind?: FieldKind; options?: string[] }[]
}
export interface PatchPropsInput {
  baseRev: string
  set?: Record<string, unknown>
  unset?: string[]
}

// --- saved views (docs/api.md, "Saved views") -------------------------------------------

export type ViewLayout = 'list' | 'cards' | 'table' | 'board' | 'read' | 'calendar' | 'timeline'
// One saved view. The server always answers with every key; keys it does not know come back as they were
// sent (the app keeps `cardFields` there: the fields a board's card shows).
export interface SavedView {
  id: string
  name: string
  layout: ViewLayout
  // "" is the listing's default order.
  sort: string
  // The field a board is grouped by.
  group: string
  // The field a calendar places a page by (a property that holds a date, or `created`; "" is `created`), and the
  // fields a timeline draws a page from and to. Kept whatever the layout.
  date: string
  start: string
  end: string
  filter: PropFilter[]
  // The keys of the columns a table hides.
  hidden: string[]
  // The page ids in the order people dragged them (sort `manual`), at most 1000.
  order?: string[]
  [extra: string]: unknown
}
export interface ViewList {
  views: SavedView[]
  rev: string
}
// A view belongs to a folder ("" is the root) or to a tag.
export type ViewScope = { folder: string } | { tag: string }
export interface PutViewsInput {
  baseRev: string
  // New views have no `id`; the server makes one.
  views: (Omit<SavedView, 'id'> & { id?: string })[]
}

// The answer of `GET .../pages/groups`: how many pages hold each value of a property, for a board's headers.
export interface GroupsResponse {
  groups: { value: string; count: number }[]
  empty: number
  truncated: boolean
}
export interface GroupsParams {
  key: string
  folder?: string
  recursive?: boolean
  tag?: string[]
  filter?: PropFilter[]
}

export interface TreeResponse {
  // `updated`: the newest page in the folder or below it; absent when there is none.
  folders: { path: string; pages: number; updated?: string }[]
}
// The ten names the server accepts for a tag's color; how each looks is the
// client's business (src/lib/tagColors.ts).
export type TagColorName = 'gray' | 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'rose'
// A name, or a custom `#rrggbb` (the server stores it in lower case).
export type TagColor = TagColorName | `#${string}`
// The eight colors of an icon (the server keeps only the name).
export type IconColor = 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'purple' | 'pink'
// The icon and color of a folder, kept in space.yml.
export interface FolderStyle {
  folder: string
  icon?: string
  color?: IconColor
}
// What renaming a field of a type did (docs/api.md): the type now, how many pages were rewritten, and the pages of
// the type left as they were: `has_key` when one already has a value under the new key, `unreadable` when its header
// cannot be read (such a file has no id), `newer_format` for a page that a newer version made.
export interface FieldRename {
  type: PageType
  pages: number
  skipped: { id?: string; path: string; reason: 'has_key' | 'unreadable' | 'newer_format' }[]
}

export interface Appearance {
  folders: FolderStyle[]
  // The sources the space offers; null when it chose none (the client's defaults apply).
  sourcePresets: string[] | null
  iconColors: IconColor[]
}
export interface SourceCount {
  source: string
  pages: number
}

export interface TagInfo {
  tag: string
  pages: number
  // Absent when the tag has none.
  color?: TagColor
  // When the newest page that has the tag was changed (RFC 3339).
  updated?: string
}

// What renaming or merging a tag did (docs/api.md, "POST /api/spaces/{space}/tags/rename").
export interface TagRenameResult {
  from: string
  to: string
  merged: boolean
  pages: number
  // Pages that have the tag and were not rewritten: their header cannot be read.
  skipped: { id?: string; path: string; reason: string }[]
  color?: TagColor
  views: number
}

export interface TagDeleteResult {
  tag: string
  pages: number
  skipped: { id?: string; path: string; reason: string }[]
}

export interface TagsResponse {
  tags: TagInfo[]
}

// --- history (docs/api.md, "History") -------------------------------------------

export type VersionChange = 'add' | 'edit' | 'move' | 'delete'
// One commit that changed the page's file, newest first in a listing.
export interface HistoryItem {
  commit: string
  time: string
  author: string
  path: string
  // Absent for the version in which the page was deleted.
  rev?: string
  change: VersionChange
  // How the change was made, when it did not come from the web app.
  // `link`: by somebody without an account, by the page's link.
  via?: 'mcp' | 'token' | 'offline' | 'link'
}
export interface HistoryList {
  items: HistoryItem[]
  next: string
}
// The page as it was in one version.
export interface PageVersion {
  commit: string
  time: string
  author: string
  path: string
  rev?: string
  meta: PageMeta
  body: string
}

// --- remote repository (docs/api.md, "Remote repository") -------------------------

export type RemoteState = 'ok' | 'offline' | 'rewritten' | 'error'
export type SyncState = 'local' | RemoteState

export type RemoteCredential =
  | { type: 'ssh'; publicKey: string; fingerprint: string }
  | { type: 'token'; username: string }
  // A provider's connection (docs/api.md, "Connections"): no secret is stored for the space or returned.
  | { type: 'connection'; provider: string; via: 'app'; installationId: number; account: string; repoId: number }
  // The repository was made at the organization's storage target: it belongs to the organization's own installation,
  // and the space stays at it.
  | {
      type: 'connection'
      provider: string
      // `site`: the site's storage organization; `tenant`: the organization's own storage target.
      via: 'tenant' | 'site'
      target: string
      installationId: number
      account: string
      repoId: number
    }
  | {
      type: 'connection'
      provider: string
      via: 'user'
      user: { id: string; username: string }
      login: string
      account?: string
      repoId: number
    }

export type PollReason =
  | 'no_public_url'
  | 'no_permission'
  | 'app_not_installed'
  | 'plain_git'
  | 'app_push_off'
  | 'hook_unconfirmed'
  | 'hook_silent'
export type RemoteUpdates =
  | { mode: 'push'; via: 'app' | 'hook'; lastDelivery?: string }
  // A reason this client does not know is shown as the plain "polls" line.
  | { mode: 'poll'; reason: PollReason | (string & {}); lastDelivery?: string }

export interface Remote {
  url: string
  branch: string
  // The provider the remote goes through (`git` for a plain address).
  provider: string
  credential: RemoteCredential
  state: RemoteState
  // Absent before the first time the server saw the remote.
  lastSync?: string
  // In words fit to show; empty when all is well.
  error: string
  // What `error` state needs, for choosing what to offer: `auth`, `hostkey`, `clone`, `rescued` or a
  // connection code (see ConnectionErrorCode). A code this client does not know is treated like `auth`.
  errorCode: string
  // SSH only: the host key trusted on first connection.
  hostKey?: string
  // Set when `state` is `rewritten`.
  rewritten: { lastGood: string; remote: string } | null
  // How the space learns of changes made on the remote (docs/api.md, "Push notifications"). Left out by a server that
  // does not say.
  updates?: RemoteUpdates
  // The engine of several local spaces only (docs/api.md, "Your own repository"): how many pages and files the last
  // sync that had conflicts kept in two versions, and what the last sync that moved something did.
  conflicts?: number
  result?: SyncResult
}

// What a sync of the engine did (docs/api.md, "Your own repository").
export type SyncResultState = 'equal' | 'pushed' | 'pulled' | 'merged'
export interface SyncConflict {
  kind: 'body' | 'header' | 'path' | 'name'
  // The page's id and where it is; the conflict copy (another page) is where the other side's version was saved.
  id: string
  path: string
  field?: string
  copyId?: string
  copyPath?: string
}
export interface SyncResult {
  state: SyncResultState
  at: string
  pushed: number
  pulled: number
  changed: number
  // How many pages and files were changed on both sides and kept in both versions.
  conflictPages: number
  conflicts: SyncConflict[]
  // Files that are not pages, each with the path of its copy.
  files: { path: string; copyPath: string }[]
}

// How far moving the attachments of a space into its attachment repository has come.
export type AssetMoveState = 'copying' | 'switching' | 'done' | 'failed'
// `in` moves them into the attachment repository, `back` out of it to the server's disk (from the bucket: into the space),
// `across` from the attachment repository to another one.
export type AssetMoveDirection = 'in' | 'back' | 'across'
export interface AssetMove {
  direction: AssetMoveDirection
  state: AssetMoveState
  files: number
  filesDone: number
  bytes: number
  bytesDone: number
  error: string
  // Why it failed, and the attachment it failed for when it was one.
  code?: ErrorCode
  attachment?: { path: string; bytes: number }
  // It could not go on, and is tried again by itself at `notBefore`.
  waiting?: boolean
  notBefore?: string
}
// The attachment repository of a space: a Remote, and the move.
export interface AssetsRemote extends Remote {
  move: AssetMove | null
}
// What `PUT .../remote/assets` takes: a Remote's body, or a repository to make or find on a provider. With another
// repository the attachments move there; 409 attachments_unreachable when the old one is gone or refuses the
// credential (`replaced: true` in the body when another repository is at its address), and `startAgain` then takes the
// new one with every file the server has a copy of (409 conflict while the old one can be read; 503 while it cannot be
// reached).
export type ConnectAssetsInput =
  | ConnectRemoteInput
  | {
      sync: {
        provider: string
        owner: string
        name: string
        private?: boolean
        description?: string
        create?: boolean
        via?: ConnectionVia
      }
      startAgain?: boolean
    }

// The attachments the server has no copy of, after a repository that could not be read was replaced
// (`GET .../assets/missing`). Uploading one again under its name puts it back.
export interface MissingAttachment {
  path: string
  // null when it is not known.
  bytes: number | null
}
export interface MissingAttachmentList {
  items: MissingAttachment[]
  next: string
}

export interface RemoteKey {
  publicKey: string
  fingerprint: string
}

export interface ConnectRemoteInput {
  attachments?: AttachmentsChoice
  url: string
  branch?: string
  // The old repository is gone: begin again in this one with the current version, losing the earlier ones. Sent only
  // after the person was told so.
  startAgain?: boolean
  // A token left out while the space already has one keeps it.
  credential:
    | { type: 'ssh' }
    | { type: 'token'; username?: string; token?: string }
    | { type: 'connection'; provider: string; via: ConnectionVia }
}

// --- connections (docs/api.md, "Connections") ----------------------------------------------

export type ConnectionVia = 'app' | 'user'
export type ConnectionErrorCode =
  | 'connection_expired'
  | 'connection_missing'
  | 'installation_gone'
  | 'access_lost'
  | 'provider_not_configured'
  | 'app_missing_permission'

export interface Connection {
  login: string
  accountId: string
  state: 'ok' | 'expired'
  connected: string
  // Absent when the platform does not expire tokens.
  refreshExpires?: string
  // How many spaces sync through this connection.
  spaces: number
  // The host said the account is an administrator of the host (Gitea, Forgejo): the token carries those rights.
  admin?: boolean
}

export interface ProviderCapabilities {
  createRepo: boolean
  installations: boolean
  connectAccount: boolean
  storageTarget: boolean
  partialSync: 'yes' | 'no' | 'unknown'
}

// A platform the server syncs spaces with, and the caller's connection to it.
// A host the site takes repositories on (`*`: any). `partialSync` is told only when the host is known not to send
// contents on demand.
export interface RemoteHost {
  host: string
  partialSync?: 'no'
}

export interface Provider {
  id: string
  type: string
  host: string
  name: string
  // 'site', or the tenant that owns a provider of its own.
  owner: 'site' | { tenant: string }
  capabilities: ProviderCapabilities
  configured: boolean
  app: { name: string; slug: string; htmlUrl: string; installUrl: string } | null
  // Whether people can connect their account.
  userAuthorization: boolean
  connection: Connection | null
  // Empty repositories that failed attempts to make a space left on the platform, newest first.
  leftovers: ConnectionLeftover[]
}

// A reminder: the repository was made and kept; `spaceName` is what the space was to be called.
// One entry of GET /api/admin/providers: a sign-in provider (with `repo` when it also holds repositories), or a provider
// that only holds repositories, with its repository side flat.
export interface AdminProviderItem {
  id: string
  kind: string
  name: string
  signin: boolean
  repos: boolean
  // A provider that only holds repositories.
  type?: string
  host?: string
  configured?: boolean
  partialSync?: 'yes' | 'no' | 'unknown'
  connections?: number
  spaces?: number
  // The repository side of a sign-in provider.
  repo?: {
    host: string
    configured: boolean
    partialSync: 'yes' | 'no' | 'unknown'
    connections: number
    spaces: number
  }
}

// What the administrators' list says of each repository provider (docs/api.md, "Providers").
export interface AdminProviderRow {
  id: string
  type: string
  name: string
  host: string
  configured: boolean
  partialSync: 'yes' | 'no' | 'unknown'
  connections: number
  spaces: number
}

// A host set up with an OAuth application (GitLab, Gitea, Forgejo, Codeberg); the secret is never returned.
export interface AdminForge {
  id: string
  type: string
  host: string
  name: string
  owner: 'site' | { tenant: string }
  configured: boolean
  clientId: string
  hasSecret: boolean
  // Where the host sends people back to: to be set as the application's redirect URI there ('' without a public address).
  callbackUrl: string
  // What the application is asked for (none for a host whose tokens are as wide as the person).
  scopes: string[]
  userAuthorization: boolean
  version: string
  checked?: string
  partialSync: 'yes' | 'no' | 'unknown'
  connections: number
  spaces: number
  updated: string
}

export interface CreateAdminForgeInput {
  id: string
  type: string
  host: string
  name?: string
  clientId: string
  clientSecret: string
}

export interface PatchAdminForgeInput {
  name?: string
  clientId?: string
  clientSecret?: string
}

export interface ConnectionLeftover {
  repoId: number
  fullName: string
  htmlUrl: string
  spaceName: string
  created: string
}

export interface ConnectionOwner {
  login: string
  type: 'User' | 'Organization'
  // Whose token creates the repository: the caller's own, or the installation's.
  via: ConnectionVia
  installationId: number | null
  // The caller's own account, where the App is not installed: no repository can be made there until it is.
  needsInstall: boolean
}

export interface ConnectionRepo {
  id: number
  fullName: string
  private: boolean
  defaultBranch: string
  htmlUrl: string
  canPush: boolean
}

export interface CursorPage<T> {
  items: T[]
  // Opaque; empty after the last page.
  next: string
}

// A new space stored on a provider (`POST /api/spaces`, `storage.sync`).
export interface NewSync {
  provider: string
  owner: string
  name: string
  private?: boolean
  description?: string
  // False connects the space to the one that exists already.
  create?: boolean
  // Also make an attachment repository, on the same owner and with the same credential (docs/api.md,
  // "Server storage"): `true` names it `<name>-assets`. Left out, the administrator's default applies.
  // `'bucket'` asks for the site's bucket instead, when the settings allow it.
  assets?: boolean | { name: string } | 'bucket'
}

export interface CreateSpaceInput {
  name: string
  inbox?: string
  sync?: NewSync
  // Where the space is stored (`storage.mode`); left out, the default in effect (or "own" for a space with a remote).
  mode?: 'server' | 'own' | 'tenant' | 'site'
  // Who may open it beside its members; left out: the organization's default.
  general?: GeneralAccess
}

// The settings of the server's one GitHub App as an administrator sees them: never a secret.
export interface AdminGitHubWho {
  // The provider's id (its slug in every path), what it is called, and the web address of its GitHub.
  id: string
  label: string
  baseUrl: string
  // `site`, or `organization` for an organization's own provider, whose tenant is ownerTenant.
  scope: 'site' | 'organization'
  ownerTenant?: string
}

export type AdminGitHub = AdminGitHubWho &
  (
    | {
        configured: false
        callbackUrl: string
        signinCallbackUrl?: string
        webhookUrl?: string
        provider?: AuthProvider
      }
    | AdminGitHubSet
  )

export interface AdminGitHubSet {
  configured: true
  // Where GitHub sends people who sign in with the App's client: the App's callback URLs list it too.
  signinCallbackUrl?: string
  // The sign-in side of the same provider (turned on there, by `enabled`).
  provider?: AuthProvider
  appId: string
  clientId: string
  slug: string
  name: string
  owner: string
  htmlUrl: string
  installUrl: string
  privateKey: { set: boolean; fingerprint: string }
  clientSecret: { set: boolean }
  // The secret GitHub signs the App's webhook deliveries with: without it an organization cannot connect its
  // installation. webhookUrl is where GitHub sends them ("" without the server's public address).
  webhookSecret: { set: boolean }
  webhookUrl: string
  callbackUrl: string
  permissions: Record<string, string>
  // Of administration, contents and metadata: what the App lacks. A warning only.
  missing: string[]
  userAuthorization: boolean
  checked: string
  spaces: number
  authorizations: number
  // Installations that lack a permission, from the last check.
  gaps: GitHubGap[]
  // Whether the App can be installed on any account (a person can only install it on their own account when it can); null: not known.
  anyAccount: boolean | null
  // The events the App subscribes to (read from GitHub when saved and once a day); pushEvents is false when
  // `push` is not one: spaces then check on a timer instead of at each push.
  events?: string[]
  pushEvents?: boolean
}

export interface GitHubGap {
  installationId: number
  account: string
  missing: string[]
}

// What the administrator's browser posts to GitHub to make the App (docs/api.md, "POST /api/admin/connections/{provider}/manifest").
export interface GitHubManifestStart {
  url: string
  manifest: Record<string, unknown>
}

// An installation of the site's GitHub App on a GitHub account, connected to its one owner on this server: a person
// (their own account) or an organization (docs/api.md, "The GitHub provider", "Installations"). Each one's spaces sync
// only through what is their own.
export interface GitHubInstallation {
  // The GitHub provider the installation is of.
  provider: string
  id: number
  account: string
  accountType: 'User' | 'Organization'
  owner: { kind: 'person' | 'organization'; id: string }
  // The user who connected it (for an organization, one of its administrators; the installation is the tenant's).
  claimedBy: string
  connected: string
  spaces: number
  // The installation's settings on GitHub: its repositories are chosen there, and it is uninstalled there.
  manageUrl: string
}
// An organization's claim of an installation that waits for GitHub's signed event to say who installed it (error
// ""), or that failed when it came (not_installer, installation_taken), until it expires (10 minutes).
export interface GitHubPendingClaim {
  provider: string
  id: number
  account: string
  claimedBy: string
  started: string
  expires: string
  error: string
}
// The owner's installations, and their claims still waiting for GitHub.
export interface GitHubInstallationList {
  items: GitHubInstallation[]
  pending: GitHubPendingClaim[]
}
// The spaces that sync through an installation (at most 200 by name), and how many there are in all.
export interface GitHubInstallationSpaces {
  items: { id: string; name: string }[]
  total: number
}
// Whose installations a list is: the person's own, or the organization's of the console.
export type GitHubInstallationsOf = 'mine' | 'org'

// An organization's storage target (docs/api.md, "The tenant's storage target"): the GitHub organization `owner`,
// reached through the organization's own installation of the site's App. `reason` says why a broken target is
// (suspended, not_installed, host_not_allowed, missing_permission:<name>); `warnings` come with a change or a check.
export type StorageTargetState = 'checking' | 'ok' | 'broken'
export interface StorageTarget {
  id: string
  kind: 'github'
  app: 'site' | 'tenant'
  installation: number
  owner: string
  accountId: string
  prefix: string
  state: StorageTargetState
  reason: string
  checkedAt: string | null
  // The spaces whose repository was made at it.
  spaces: number
  inUse: boolean
  updatedBy: string
  updated: string
  warnings?: string[]
  // Repositories made here for a space that was not made, and kept: a failed creation deletes only an empty
  // repository it made itself, and lists the rest.
  leftovers: { fullName: string; role: 'content' | 'assets'; created: string }[]
}
// The target in use (none: null) and the old ones that spaces are still on.
export interface StorageTargets {
  target: StorageTarget | null
  old: StorageTarget[]
}
export interface StorageTargetInput {
  kind: 'github'
  installation: number
  prefix: string
}
// The site's storage organization (docs/api.md, "The site's storage organization"): the same target without a prefix or
// leftovers, and the old ones that spaces (the recycle bin's among them) are still on.
export type SiteStorageTarget = Omit<StorageTarget, 'prefix' | 'leftovers'>
export interface SiteStorageTargets {
  target: SiteStorageTarget | null
  old: SiteStorageTarget[]
  toDelete: SiteStorageToDelete[]
}
// A repository that nobody needs any more and the server may not delete: a site administrator deletes it at the host.
export interface SiteStorageToDelete {
  target: string
  repository: string
  repositoryId: number
  url: string
  role: 'content' | 'assets'
  space: string
  why: 'purged' | 'moved_out'
  since: string
  // Null while it was not emptied; `reason` says why then ('' for not tried yet).
  emptiedAt: string | null
  reason: string
  nextLook: string
}
export interface SiteStorageTargetInput {
  kind: 'github'
  installation: number
}
// The site's bucket for attachments (docs/api.md, "Attachments in an S3-compatible bucket"). The keys are never answered:
// `keySet` says there are some. `state` is what the last check found; `spaces` and `bytes` what the spaces keep there.
export interface SiteBucket {
  endpoint: string
  region: string
  bucket: string
  prefix: string
  pathStyle: boolean
  keySet: boolean
  state: 'ok' | 'failing'
  reason: string
  checkedAt: string | null
  spaces: number
  bytes: number
}
// What PUT takes. The keys go together, and are left out to keep the ones in use.
export interface SiteBucketInput {
  endpoint: string
  region: string
  bucket: string
  prefix: string
  pathStyle: boolean
  accessKey?: string
  secretKey?: string
}
// Where a move of a space's attachments goes.
export type AssetsPlace = 'repository' | 'bucket'
// What the job of kind `storage.rebuild` made again from the organization's repositories: `wanted` is the tenant the
// repository names when the space went to another (it is gone, or the administrator is not in it), `known` how many repositories belonged to spaces
// the server already had.
export interface SiteRebuildResult {
  made: {
    space: string
    name: string
    tenant: string
    wanted?: string
    repository: string
    assetsRepository?: string
  }[]
  known: number
}

// Making a GitHub provider (docs/api.md, "Identity additions", "GitHub"): its address, and optionally its App.
export interface CreateGitHubProviderInput extends PutAdminGitHubInput {
  id: string
  name?: string
  baseUrl: string
}

// What an organization's list of GitHub providers says of one of the site's (read only), or of its own (as an administrator sees it).
export interface OrgGitHubSiteProvider {
  id: string
  label: string
  baseUrl: string
  host: string
  scope: 'site'
  configured: boolean
  installUrl: string
}
export interface OrgGitHubProviders {
  providers: (OrgGitHubSiteProvider | (AdminGitHub & { host: string }))[]
  // Whether the organization may add its own now (features.ownGithub).
  own: boolean
}

// Connecting GitHub with a code (the device flow): what the person is shown, and where a poll stands.
export interface DeviceStart {
  userCode: string
  verificationUri: string
  interval: number
  expiresIn: number
}
// 202 while GitHub waits for the person (the code `device_flow_pending`, with the seconds to leave before the
// next poll); 200 once they approved and the connection is made.
export type DevicePoll =
  | { error: 'device_flow_pending'; message: string; interval: number }
  | { connected: true; connection: Connection | null }

export interface PutAdminGitHubInput {
  appId?: string
  privateKey?: string
  // "" removes the client id and the secret.
  clientId?: string
  clientSecret?: string
  webhookSecret?: string
}

// A refusal of the daily-text endpoints says why with a stable code in `error`, next to `message`, and the
// thing it is about: header_reenter / header_missing (header), not_json, too_large, path_error /
// path_reveals_secret (field: text|source|author|link), link_uses_header, skip_too_large, bad_language (a language
// tag that is not one), api_not_found (an interface of the default that is not set up), builtin (what a built-in
// interface fixes; field).
export interface ReasonCode {
  code: string
  header?: string
  field?: string
}

export type ErrorCode =
  | 'attachments_stay'
  | 'attachments_too_large'
  | 'attachments_not_allowed'
  | 'attachments_unreachable'
  | 'ip_places_off'
  | 'ip_details_off'
  | 'ip_not_public'
  | 'ip_details_token'
  | 'ip_details_limit'
  | 'ip_details_unreachable'
  | 'ip_places_key_required'
  | 'ip_places_secret_again'
  | 'temporarily_unavailable'
  | 'tag_changed'
  | 'views_full'
  | 'content_refused'
  | 'words_full'
  | 'pin_limit'
  | 'page_people_limit'
  | 'share_reference'
  | 'captcha_required'
  | 'guest_content'
  | 'guest_limit'
  | 'public_guest_edit'
  | 'remote_guest_edit'
  | 'link_limit'
  | 'link_pages_limit'
  | 'list_limit'
  | 'no_organization'
  | 'too_large'
  | 'template_not_found'
  | 'template_limit'
  | 'template_too_large'
  | 'file_too_large'
  | 'file_type_not_allowed'
  | 'file_content_mismatch'
  | 'drop_file_too_large'
  | 'drop_quota_exceeded'
  | 'drop_full'
  | 'todo_changed'
  | 'todos_full'
  | 'site_decision'
  | 'inbox_unavailable'
  | 'image_too_large'
  | 'image_type'
  | 'image_invalid'
  | 'heir_required'
  | 'confirm_mismatch'
  | 'username_change_limit'
  | 'username_reserved'
  | 'deletion_blocked'
  | 'owner_required'
  | 'viewer_cannot_own'
  | 'owns_spaces'
  | 'confirm_stale'
  | 'announcement_state'
  | 'announcement_problems'
  | 'exports_full'
  | 'export_forbidden'
  | 'export_limit'
  | 'account_export_limit'
  | 'export_pending'
  | 'insufficient_storage'
  | 'export_too_large'
  | 'feature_off'
  | 'token_limit'
  | 'quota_exceeded'
  | 'tenant_limit'
  | 'tenant_not_empty'
  | 'plan_in_use'
  | 'invalid_role'
  | 'role_exists'
  | 'role_in_use'
  | 'role_limit'
  | 'takeover_required'
  | 'target_taken'
  | 'target_unreachable'
  | 'plan_limit'
  | 'default_tenant'
  | 'default_follows_site'
  | 'setting_locked'
  | 'app_not_allowed'
  | 'setting_restricted'
  | 'setting_above_max'
  | 'mail_not_configured'
  | 'needs_mail'
  | 'welcome_space_unknown'
  | 'welcome_too_large'
  | 'needs_tenancy'
  | 'slug_taken'
  | 'publishing_off'
  | 'publish_too_large'
  | 'slug_reserved'
  | 'org_limit'
  | 'mail_insecure'
  | 'mail_host_not_public'
  | 'mail_from_required'
  | 'mail_needs_public_url'
  | 'registration_closed'
  | 'invite_required'
  | 'people_limit'
  | 'password_reset_off'
  | 'email_domain_not_allowed'
  | 'email_domain_not_verified'
  | 'sso_default_tenant'
  | 'site_admin_explicit'
  | 'email_limit'
  | 'primary_email'
  | 'terms_required'
  | 'approval_pending'
  | 'email_verified'
  | 'email_unverified'
  | 'email_taken'
  | 'email_not_ascii'
  | 'sso_only_with_registration'
  | 'sso_provider_required'
  | 'sso_required'
  | 'bad_language'
  | 'bucket_check_failed'
  | 'api_not_found'
  | 'builtin'
  | 'header_reenter'
  | 'header_missing'
  | 'not_json'
  | 'too_large'
  | 'path_error'
  | 'path_reveals_secret'
  | 'link_uses_header'
  | 'skip_too_large'
  | 'not_found'
  | 'invalid'
  | 'conflict'
  | 'exists'
  | 'in_use'
  | 'external_path'
  // The person's own repository (docs/api.md, "Your own repository"): what a sync can run into.
  | 'sync_unrelated'
  | 'sync_auth'
  | 'sync_hostkey'
  | 'sync_dirty'
  | 'sync_busy'
  | 'sync_case'
  | 'sync_moved'
  | 'sync_nobranch'
  | 'sync_failed'
  | 'unauthenticated'
  | 'forbidden'
  // A view as a person (docs/api.md, "Viewing as a person"): a route it does not reach, and a view that is over.
  | 'view_as_read_only'
  | 'view_as_ended'
  | 'no_permission'
  | 'space_disabled'
  | 'user_not_found'
  | 'user_disabled'
  | 'last_owner'
  | 'personal_space'
  | 'busy'
  | 'move_cooldown'
  | 'no_connect'
  | 'no_move'
  | 'credential_needed'
  | 'remote_unavailable'
  | 'stalled'
  | 'remote_refused'
  | 'connection_refused'
  | 'connection_not_allowed'
  | 'both_have_content'
  | 'attachments_differ'
  | 'attachment_missing'
  | 'attachment_too_large'
  | 'may_follow_either'
  | 'saved_here_only'
  | 'remote_changed'
  | 'space_changed'
  | 'space_gone'
  | 'remote_required'
  | 'history_incomplete'
  | 'partial_unsupported'
  | 'no_storage_target'
  | 'no_site_storage'
  | 'account_in_use'
  | 'different_account'
  | 'device_flow_pending'
  | 'device_flow_expired'
  | 'not_cached'
  // A space that is asked of the device (docs/api.md, "Kept spaces on a device"): only the server does this.
  | 'online_only'
  // Of the engine in an app: a newer version of the app made what is asked for (503).
  | 'newer'
  // Of the engine in an app: its device has no room left (507).
  | 'device_full'
  // The same, for a file: those that wait to be sent take all the room for attachments (507).
  | 'device_files_full'
  | 'restoring'
  | 'archive_needs_remote'
  | 'space_full'
  | 'provider_not_configured'
  | 'not_connected'
  | 'owner_not_allowed'
  | 'name_taken'
  | 'provider_refused'
  | 'repo_not_in_installation'
  | 'installation_taken'
  | 'not_installer'
  | 'push_failed'
  | 'key_invalid'
  | 'app_rejected'
  | 'client_rejected'
  | 'client_too_old'
  | 'page_format_newer'
  | 'provider_in_use'
  | 'provider_host_mismatch'
  | 'rotation_in_progress'
  | 'rotation_too_early'
  | 'no_rotation'
  | 'secret_unreadable'
  | 'saml_logout_refused'
  | 'app_missing_permission'
  | 'app_not_installed'
  | 'public_url_needed'
  | 'rate_limited'
  | 'captcha_failed'
  | 'captcha_needed'
  | 'captcha_not_configured'
  | 'captcha_site_key_required'
  | 'captcha_secret_required'
  | 'local_login_refused'
  | 'last_emergency_account'
  | 'emergency_required'
  | 'emergency_not_ready'
  | 'emergency_limit'
  | 'emergency_scope'
  | 'not_emergency_account'
  | 'emergency_not_needed'
  | 'emergency_password_required'
  | 'passkey_required'
  | 'account_disabled'
  | 'passkey_failed'
  | 'reverify_required'
  | 'reverify_failed'
  | 'email_code_failed'
  | 'email_code_off'
  | 'signup_expired'
  | 'signin_expired'
  | 'signin_unfinished'
  | 'signin_failed'
  | 'app_session_scope'
  | 'join_waiting'
  | 'app_refused'
  | 'device_limit'
  | 'copy_removed'
  | 'no_password'
  | 'no_verified_email'
  | 'too_many_passkeys'
  | 'passkey_unavailable'
  | 'last_method'
  | 'already_linked'
  | 'github_app_client'
  | 'domain_required'
  // The email domains (3.6 d2).
  | 'domain_public'
  | 'domain_suffix'
  | 'domain_exists'
  | 'domain_limit'
  | 'domain_claimed'
  | 'domain_code_expired'
  | 'domain_verified'
  | 'domain_managed'
  // An organization's own addresses (5.14).
  | 'host_taken'
  | 'host_exists'
  | 'host_limit'
  | 'host_code_expired'
  | 'host_not_verified'
  | 'passkey_app_host'
  // Joining by email domain at sign-up (3.6 d5).
  | 'join_pending'
  | 'join_decided'
  | 'join_limit'
  // An account that exists joining an organization (3.7).
  | 'already_member'
  | 'last_admin'
  | 'already_invited'
  | 'blocked_person'
  | 'blocks_full'
  | 'invites_full'
  | 'address_cannot_own'
  | 'invite_new_account'
  | 'invite_other_address'
  | 'sign_in_required'
  | 'invite_code_required'
  | 'account_in_recycle_bin'
  | 'address_needs_invite'
  | 'join_not_allowed'
  | 'join_address_changed'
  | 'join_person_gone'
  | 'session_scoped'
  | 'tenant_disabled'
  | 'tenant_sso_required'
  | 'session_expired_for_tenant'
  | 'no_passkey'
  | 'passkey_not_presentable'
  | 'confirm_required'
  | 'provider_in_use'
  | 'group_not_found'
  | 'group_synced'
  | 'group_source_conflict'
  | 'scim_token_limit'
  | 'group_not_synced'
  | 'group_admin_viewer'
  | 'group_admin_inactive'
  | 'group_restricted'
  | 'group_limit'
  | 'group_in_use'
  | 'member_via_group'
  | 'unavailable'
  | 'internal'
  | 'network'
  // The write was made before; its answer is not given again.
  | 'already_done'
  // No answer in the time given (the request was called off; what it did on the server is not known).
  | 'timeout'
  | 'unknown'

// --- accounts -----------------------------------------------------------------

export type Role = 'admin' | 'member' | 'viewer'

// A person's picture (docs/api.md, "A person's avatar"): an uploaded one, or the default made of initials and one of
// twelve colors chosen by the id.
export type Avatar = { url: string } | { initials: string; colour: number }
export interface User {
  id: string
  username: string
  name: string
  // Absent in single-user mode.
  avatar?: Avatar
  email: string
  emailVerified: boolean
  // The account's language, a registry tag, or '' when it is not known yet (docs/api.md, "The account's language").
  lang?: string
  role: Role
  disabled: boolean
  // Whether this person must sign in with a passkey.
  passkeyRequired: boolean
  // An administrator of the whole server (3.3); false for one of a tenant. Absent in single-user mode.
  siteAdmin?: boolean
  // The personal home: always the default tenant (3.7); absent in single-user mode, which has none.
  tenant?: TenantRef
  // The session user only: the organizations the person is in (memberships), and the tenant the request acts in, which
  // the permissions are held in: the one it names (X-PetalBook-Tenant), else the session's last choice, else the
  // organization they administer, else the first they are in, else the home.
  tenants?: UserTenant[]
  current?: string
  // The person's own limits (null follows the tenant); only the administrators' list and PATCH answer have it.
  quota?: OwnQuota
  created: string
  // The users list only: how many passkeys and single sign-on identities the person has.
  passkeys?: number
  sso?: number
  // The users list only: when the person was last active (absent: never).
  lastActive?: string
  // A site administrator's lists only: when the account is deleted, while that is scheduled (docs/api.md, "Deleting your
  // own account"), and why when the person did not ask for it: Apple ended their only way in.
  deletionDue?: string
  deletionCause?: 'apple'
  // The storage policy does not ask the spaces this user owns for a remote (absent when false).
  remoteExempt?: boolean
  // One person's page only (GET /api/users/{id}): their addresses, as GET /api/account shows them.
  emails?: AccountEmail[]
}

// One row of the list of sign-in methods. `lastUsed` is null for never; `removable` is whether removing it would
// still leave a way that works (the password is never removed, only changed).
export interface AccountMethod {
  type: 'password' | 'identity' | 'passkey'
  id?: string
  added: string
  lastUsed: string | null
  removable: boolean
  // Identity: the provider's display name and slug, and the label of the identity there.
  provider?: string
  providerSlug?: string
  kind?: string
  class?: string
  label?: string
  // Passkey.
  name?: string
  synced?: boolean
}

// Why a session ended without the person signing out (docs/api.md, "Why a session ended").
export type EndedReason = 'expired' | 'signed_out_elsewhere' | 'password_changed' | 'disabled'
export const ENDED_REASONS: readonly EndedReason[] = ['expired', 'signed_out_elsewhere', 'password_changed', 'disabled']

// A permission key (docs/api.md, "Permission keys"): what a route outside spaces needs. The type is generated from the
// server's registry, so a renamed or removed key fails the typecheck.
import type { Content } from '../i18n/languages.ts'
import type { PermissionKey } from './generated/permissionKeys.ts'
export type { PermissionKey }

// One key of the registry (GET /api/admin/permissions).
export interface PermissionInfo {
  name: PermissionKey
  scope: 'site' | 'tenant' | 'group' | 'space'
  // The tenant feature (a features.* setting) the key needs ("" for none).
  feature: string
  description: string
}

// The signed-in user as GET /api/session has them: with the keys they hold in their own tenant. Absent on a user the
// app put into the session itself (after signing in) until the session is read again.
export interface SessionUser extends User {
  permissions?: PermissionKey[]
  // The account's role caps it to reading the spaces of its organization (a viewer); absent otherwise.
  readOnly?: boolean
  // The one organization a session made by its single sign-on by the domain rule is for: the session lists it alone,
  // shows no address, and is refused (session_scoped) everything of the account beyond it. Absent otherwise.
  scoped?: string
  // Present while a space of the person's own has a last day by which it must be in a repository of theirs; `required`
  // is `any` or a provider's id. GET /api/session alone says it, not the sign-in answers.
  storageDue?: { required: string }
}

// What every JSON sign-in answers: GET /api/session's `user` (with the keys the person holds) and `hold`.
export interface SignInAnswer {
  user: SessionUser
  hold: 'passkey' | 'password' | null
  // Present (true) only for the sign-in of an account a site administrator disabled, which gets a restricted session.
  restricted?: boolean
}

export interface SessionInfo {
  mode: 'single' | 'accounts'
  user: SessionUser | null
  // True while there is no user at all: the app shows the first-run page.
  setup: boolean
  // Why the session of this browser's cookie ended, when that is why nobody is signed in (absent otherwise).
  endedReason?: EndedReason
  // `passkey`: the signed-in person must register a passkey before anything else.
  hold?: 'passkey' | 'password' | null
  // `app`: the page's session in an app, made from the app's credential. `signin`: a sign-in in an app that is not
  // finished yet, which reaches only what that needs. Absent in a browser.
  client?: 'app' | 'signin'
  // Present (true) while the session is a restricted one: the account was disabled by the site's administrator, and the
  // session reaches only its own account data and signing out (every other request answers 403 `account_disabled`).
  restricted?: boolean
  // The default language in effect for the caller (a registry tag): the site's when signed out. Kept in the browser
  // (pb.lang.default) for the next load, when it has no choice and its own languages are none of ours.
  defaultLanguage?: string
  // Absent in single-user mode.
  methods?: { password: boolean }
  // The API token the request was made with; the app's own requests have none.
  token?: { id: string; name: string; access: TokenAccess; spaces: string[] } | null
  // In a tab that views the app as a person: the view (`user` is then the person, with no permissions).
  viewAs?: ViewAsInfo
  // Only an engine that serves several spaces from a data folder says it (a desktop's `serve --data`, a phone's local
  // place): the person manages their own spaces here (docs/api.md, "Several spaces (--data)"). `folders`: a space can
  // be an existing folder, and has a path worth showing. `sync`: a space can follow a repository. `todos`: the engine
  // has to-dos (a phone's). Absent is no.
  local?: { multiSpace: boolean; folders?: boolean; sync?: boolean; todos?: boolean }
  // Present only when the page is served on an organization's own host (docs/api.md, "An organization's own address"):
  // the organization, and `app`, the host name[:port] of the app itself, where the personal home and the organizations
  // without a host of their own are.
  host?: SessionHost
}
export interface SessionHost {
  tenant: string
  slug: string
  name: string
  app: string
}

// A view as a person (docs/api.md, "Viewing as a person"): who is looking, until when, and how many of the person's
// spaces it leaves out (personal ones, and those outside the administrator's organization).
export interface ViewAsInfo {
  id: string
  viewer: { name: string }
  until: string
  hidden: number
}

// Administrators' views of people (docs/api.md, "Administrators' views of people"). What starting a view answers: it
// started (200), or it waits for the person's answer (202, which grants nothing yet).
export type ViewAsStarted = { id: string; until: string }
export type ViewAsWaiting = { id: string; state: 'waiting'; startsAt: string }
export type ViewAsStart = ViewAsStarted | ViewAsWaiting
export type ViewAsState = 'none' | 'approval' | 'waiting' | 'started' | 'declined' | 'denied' | 'expired'
// The state of the caller's session's request about one person: what the dialog polls.
export interface ViewAsStatus {
  state: ViewAsState
  // The view's, once started (with `until`) or while it waits for the person (with `startsAt`).
  id?: string
  until?: string
  startsAt?: string
  // The approval's, while it waits for a second administrator.
  approval?: string
}
export type ApprovalKind = 'view_as' | 'export'
export type ApprovalState = 'pending' | 'approved' | 'denied' | 'expired' | 'used'
interface Named {
  id: string
  name: string
}
// What an export would hold, as the approver is shown it: the spaces and recycled spaces by name, and the history.
export interface ApprovalExport {
  spaces: Named[]
  items: Named[]
  history: boolean
}
// A request that waits for a second administrator, as the one who may decide it is shown it.
export interface ApprovalRequest {
  id: string
  kind: ApprovalKind
  tenant: Named
  requester: Named
  subject: Named
  reason: string
  created: string
  expires: string
  // An export's only.
  export?: ApprovalExport
}
export interface ApprovalDetail extends ApprovalRequest {
  state: ApprovalState
  decidedBy?: Named
}
// The views waiting for the person's own answer (`GET /api/me/view-requests`).
export interface ViewRequest {
  id: string
  by: { name: string }
  reason: string
  created: string
  startsAt: string
}

// An API token (docs/api.md, "API tokens"). The secret is never in one of these.
export type TokenAccess = 'read' | 'write'
export type TokenState = 'active' | 'expired' | 'revoked'
export interface ApiTokenSpace {
  id: string
  // "" for a space that is gone or that the owner has left.
  name: string
}
// What third-party apps, or API tokens, may do at a layer, strictest first (docs/api.md, "Third-party apps and tokens").
export type AccessLevel = 'off' | 'read' | 'write'
// Why a connected app, or a place or space on the consent page, has less than it could.
export type ThirdPartyReason =
  'third_party_off' | 'third_party_read' | 'app_not_allowed' | 'expired' | 'sso' | 'role' | 'export'
export interface ApiToken {
  id: string
  name: string
  prefix: string
  access: TokenAccess
  spaces: ApiTokenSpace[]
  // The id of the tenant it is bound to.
  tenant: string
  created: string
  expires: string | null
  lastUsed: string | null
  revoked: string | null
  state: TokenState
  // The organization it is bound to asks for its single sign-on and it was made without it: it is refused
  // until a new one is made after verifying through it.
  needsRemake: boolean
}
// The secret is in the response of the creating request only.
export interface CreatedToken {
  token: ApiToken
  secret: string
}
export interface AdminToken extends ApiToken {
  owner: { id: string; username: string; name: string }
}
export interface AdminTokenList {
  items: AdminToken[]
  next: string
}
// An OAuth grant: one approval of one client (an MCP client, say) by one person
// (docs/api.md, "OAuth for MCP clients"). It works like a token of that access
// and those spaces.
export interface GrantSpace extends ApiTokenSpace {
  // What the app can do in this space now.
  effective: AccessLevel
}
export interface Grant {
  id: string
  // The host the grant belongs to, "@local" for an app on the person's own device, "" when it is not known.
  app: string
  client: { name: string; id: string }
  // The id of the tenant it is bound to.
  tenant: string
  // What was chosen; `effective` is what it can do now, and `reason` why that is less.
  access: TokenAccess
  effective: AccessLevel
  reason: ThirdPartyReason | null
  // When the longest time a connection lasts ends it; null without such a limit.
  ends: string | null
  spaces: GrantSpace[]
  created: string
  // The last refresh; the creation until the first.
  lastUsed: string | null
  // As for a token: refused until the person authorizes again after verifying through the organization's single sign-on.
  needsRemake: boolean
}
export interface AdminGrant extends Grant {
  owner: { id: string; username: string; name: string }
}
export interface AdminGrantList {
  items: AdminGrant[]
  next: string
}
// What the consent page shows of an authorization request.
export interface ConsentInfo {
  // As a grant names the app: a host, "@local" or "".
  app: string
  // The longest the connection lasts in the place chosen to start with, in days; null for no limit.
  maxDays: number | null
  client: { name: string; id: string; host: string }
  redirectHost: string
  // The host may show as letters that look like others.
  punycode: boolean
  scopes: TokenAccess[]
  // Each space with the tenant it is in: a grant bound to a tenant reaches only that tenant's spaces.
  // One with `canExport` false cannot be chosen: the person may not export it.
  spaces: {
    id: string
    name: string
    permissions: Permission[]
    personal: boolean
    tenant: string
    canExport: boolean
    // The most that can be approved in this space, and why it is not all.
    access: AccessLevel
    reason?: ThirdPartyReason
  }[]
  // The places the grant may be bound to (the personal home and the organizations the person is in); `enabled` is
  // whether MCP is on there. `tenant` is the one chosen to start with.
  tenants: {
    id: string
    slug: string
    name: string
    home: boolean
    enabled: boolean
    access: AccessLevel
    reason?: ThirdPartyReason
    maxDays?: number | null
  }[]
  tenant: string
  user: { id: string; name: string }
}
export interface ConsentDecision {
  req: string
  approve: boolean
  spaces?: string[]
  access?: TokenAccess
  tenant?: string
}

export type ProviderKind = 'oidc' | 'saml' | 'github' | 'oauth2'

// One account the person has at a provider (GET /api/account/links, GET /api/users/{id}/links): one per provider. It
// signs them in (`signin`), holds their repositories (`repos`), or both: the GitHub link is one row for the two.
export interface Link {
  id: string
  providerId: string
  // The provider's display name.
  provider: string
  slug: string
  kind: ProviderKind | 'gitlab' | 'gitea' | ''
  label: string
  signin: boolean
  created: string
  // The account's name on the platform (the person's own list says it; an administrator's does not).
  login?: string
  // Repositories are connected through this link, or were and the person must authorize again (state 'expired').
  repos?: boolean
  state?: 'ok' | 'expired'
  refreshExpires?: string
  spaces?: number
  admin?: boolean
}
export interface Passkey {
  id: string
  name: string
  created: string
  lastUsed?: string | null
  synced: boolean
  // Not added without presenting another: it counts for an emergency account. Absent from older answers.
  presents?: boolean
}
export interface AccountInfo {
  user: User
  hasPassword: boolean
  passkeys: Passkey[]
  // The groups the person is in, by name; `admin` where they administer the group now.
  groups: AccountGroup[]
  // The account's addresses, the primary first: the primary alone while accounts.multipleEmails is off.
  emails?: AccountEmail[]
  // The one list of ways to sign in (docs/api.md, "GET /api/account"): the password, each linked sign-in, each
  // passkey. canUnlink: at least two of them work now.
  methods: AccountMethod[]
  canUnlink: boolean
  // The organizations of which the person is the only ready emergency account while they require single sign-on:
  // deleting the last passkey that presents leaves them without a usable one (the person is their administrator).
  lastEmergency?: { id: string; slug: string; name: string }[]
  // The address the person asked to make their primary one, while it waits for its link: any address they type, whoever
  // holds it. The account keeps its own until then (docs/api.md, "PATCH /api/account").
  emailPending?: string
}

// One address of an account (docs/api.md, "More than one email address"). markedByAdmin: verified by a tenant
// administrator's mark alone, which the person may still confirm.
export interface AccountEmail {
  email: string
  primary: boolean
  verified: boolean
  markedByAdmin?: boolean
  // An address the person asked to add, waiting for its link whoever holds it: it is not on the account yet, can be
  // sent its message again and can be removed (withdrawn).
  pending?: boolean
  created: string
  // Apple said that this relay address is no longer forwarded: nothing is sent to it.
  undeliverable?: boolean
}

// --- signing in (docs/api.md, "Signing in") -------------------------------------------

export type LoginMode = 'dual' | 'sso_first' | 'sso_redirect' | 'local_only'
export interface PublicProvider {
  slug: string
  kind: ProviderKind
  name: string
  // `''` or `preset:<name>`.
  icon: string
  // The server can also take the answer of the system's own sheet for this provider (an app for iOS shows it).
  native?: 'apple'
}
// The links of the site (docs/api.md, "Links"), as everybody gets them. `names` is by the language of the content; `''`
// for one that was left out. `icon` is a Lucide name or an emoji, `''` for the default one. `url` is an https page or a
// mailto: address; `''` is the built-in /rules, for the content rules only.
export type SiteLinkKind = 'help' | 'rules' | 'apps' | 'own'
// Where a link is shown: the account menu (on a phone "Me"), the foot of the sidebar, About, the foot of the sign-in
// page, and the foot of a page opened by its link for somebody who is not signed in.
export type SiteLinkPlace = 'menu' | 'sidebar' | 'about' | 'signIn' | 'shared'
// `label`: icon and name. `icon`: the icon alone, at the foot of the sidebar or of a page.
export type SiteLinkLook = 'label' | 'icon'
export type SiteLinkPlaces = Partial<Record<SiteLinkPlace, SiteLinkLook>>
export interface SiteLink {
  // `help`, `rules`, `apps`, or the id of one the administrators added.
  id: string
  kind: SiteLinkKind
  // A name for each language of the site; one it has none for in Traditional Chinese goes by the Simplified one.
  names: Record<Exclude<Content, 'zh-TW'>, string> & { 'zh-TW'?: string }
  icon: string
  url: string
  // In an answer about where links are read: only the places its reader can see.
  places: SiteLinkPlaces
}
// GET and PUT /api/admin/links. A new link is sent with the id `''`.
export interface AdminSiteLink extends SiteLink {
  on: boolean
}
export interface SiteLinksInput {
  rev: number
  links: AdminSiteLink[]
}
export interface SiteLinks extends SiteLinksInput {
  // The most links of the administrators' own.
  max: number
}

export interface AuthProviders {
  providers: PublicProvider[]
  loginMode: LoginMode
  local: boolean
  sso: boolean
  passkey: boolean
  // 3.3: whether the page links to registration and to password reset.
  register?: boolean
  forgot?: boolean
  // A person may register an organization of their own (features.orgCreation).
  orgCreation?: boolean
  // 3.6 d4: a verified domain routes sign-in to a single sign-on, so the page asks for the address (or username)
  // first; `ssoEntry`: some domain is routed, so its Continue asks where the address signs in.
  identifierFirst?: boolean
  ssoEntry?: boolean
  // Signing in (and signing up) with a code mailed to the address is offered here (signin.emailCode, mail on, the
  // page's organization not single sign-on only). About the page, never about an account.
  emailCode?: boolean
  // `legal.contact` of the page's organization (the site's without one): an email address or an https page, '' for none.
  contact: string
  // The site's links an unauthenticated visitor may see, in their order: the help center where it has an address, the
  // content rules, and those that stand at the foot of a page seen without signing in.
  links: SiteLink[]
}

// What the callbacks of a new sign-in provider are built on, as the server will build them: `site` is the public address
// (the SAML entity ID and metadata are on it) and `host` the address of the organization the list is of (the site's
// own for the site's list). Either is "" while the server has no public address.
export interface ProviderAddresses {
  site: string
  host: string
}

// A site SSO provider offered to a tenant, as its administrators see it (read only): a domain of the tenant may be
// routed to it (3.6 d4).
export interface OfferedSSO {
  id: string
  slug: string
  kind: ProviderKind
  name: string
  icon: string
  enabled: boolean
}

// Where an address signs in (POST /api/auth/discover): the provider its domain is routed to, and whether the
// domain's organization requires it.
export interface DiscoveredSSO {
  slug: string
  kind: ProviderKind
  name: string
  icon: string
  start: string
  enforced: boolean
  // The domain's organization (docs/design/milestones/native-sign-in.md §9.5). A server that does not say it: the page
  // names the provider.
  organization?: { name: string }
}

// --- mail, registration, email verification and password reset (3.3) ---
export type MailSecurity = 'starttls' | 'tls' | 'none'
export interface MailSettings {
  enabled: boolean
  host: string
  port: number
  security: MailSecurity
  username: string
  hasPassword: boolean
  from: string
  fromName: string
  replyTo: string
  status: { ok: boolean; checked: string | null; message: string }
  queue: { waiting: number; sentLastHour: number; failedLastHour: number }
}
export interface MailPatch {
  enabled?: boolean
  host?: string
  port?: number
  security?: MailSecurity
  username?: string
  // Write only: absent keeps the stored one, '' clears it.
  password?: string
  from?: string
  fromName?: string
  replyTo?: string
}
export interface MailTestResult {
  ok: boolean
  message?: string
}
// An organization's own sender (3.6): the shape of the site's, without the queue and without `none`. `sender` is whose
// mailer the organization's messages go by now: its own, the site's, or none (they are not sent).
export type TenantMailSecurity = Exclude<MailSecurity, 'none'>
export interface TenantMail extends Omit<MailSettings, 'queue' | 'security'> {
  security: TenantMailSecurity
  sender: 'tenant' | 'site' | ''
}
export type TenantMailPatch = Omit<MailPatch, 'security'> & { security?: TenantMailSecurity }
// An organization's own captcha provider (3.6). `ready`: its forms use it now (enabled, complete, the feature on).
// The secret is write-only: only `hasSecret` is shown.
export interface TenantCaptcha {
  enabled: boolean
  provider: CaptchaProvider
  siteKey: string
  hasSecret: boolean
  ready: boolean
}
export interface TenantCaptchaPatch {
  enabled?: boolean
  provider?: CaptchaProvider
  siteKey?: string
  secret?: string
}
// Who may make an account (registration.mode): `open` any way, `invite` only a holder of an invitation (an
// organization's own email-domain join keeps working), `closed` nobody, invitations included.
export type RegistrationMode = 'open' | 'invite' | 'closed'
// What registration offers: a place in the tenant (`open`: its mode is open and mail is on) and, when the site allows
// it, an organization of the person's own (`orgCreation.open`). `mode` is the tenant's registration mode, for the words
// to a person who cannot sign up here (use the link of an invitation, or ask an administrator).
export interface RegisterInfo {
  open: boolean
  mode: RegistrationMode
  orgCreation: { open: boolean }
  // Some verified domain joins people to its organization at sign-up (3.6 d5): the form is offered while open is false.
  domainJoin: boolean
  tenant?: { slug: string; name: string }
  domains?: string[]
  termsUrl?: string
  privacyUrl?: string
  password?: { minLength: number }
}
// The organization a registration makes, and the registration answer that made one (renamed: the slug was taken in
// the meantime and a number was added).
export interface RegisterOrg {
  name: string
  slug: string
}
export interface RegisteredOrg extends RegisterOrg {
  renamed: boolean
}
// What following a registration link made: an account (signed in; `tenant` the organization it made, `joined` the one
// it joined by its address's domain), or a request to join that waits for approval (nobody is signed in).
export type RegisterConfirmAnswer =
  (SignInAnswer & { tenant?: RegisteredOrg; joined?: RegisterOrg; request?: undefined }) | { request: JoinStatus }
// Signing in with a code mailed to the address (docs/api.md, "Signing in with a mailed code").
// POST /api/auth/email/begin answers the same whatever the address.
// With `route`, for an address whose domain routes to a single sign-on (200): where, and no code was sent.
export interface EmailCodeRouted {
  sso: DiscoveredSSO
  sent?: undefined
}
export interface EmailCodeSent {
  sso?: undefined
  sent: true
  expires: string
  // Seconds before the address may be sent another code.
  resendAfter: number
}
// What a right code of an address no account has answers: the sign-up it may go on to (POST /api/auth/email/signup).
export interface EmailCodeSignup {
  ticket: string
  email: string
  expires: string
  // What the person must accept ('' when nothing).
  termsUrl: string
  privacyUrl: string
  // The organization the account joins by the domain of its address ('' for none).
  org: string
}
export type EmailCodeFinishAnswer = (SignInAnswer & { signup?: undefined }) | { signup: EmailCodeSignup }
export interface EmailSignupInput {
  ticket: string
  name?: string
  acceptTerms?: boolean
  lang?: string
}
export type EmailSignupAnswer = (SignInAnswer & { joined?: RegisterOrg; request?: undefined }) | { request: JoinStatus }
export interface RegisterInput {
  tenant?: string
  org?: RegisterOrg
  name: string
  email: string
  password: string
  acceptTerms?: boolean
  captcha?: CaptchaAnswer
  lang?: string
}

export type CaptchaProvider = 'image' | 'turnstile' | 'recaptcha' | 'hcaptcha'
export type CaptchaContext = 'login' | 'invite' | 'setup' | 'forgot' | 'register'
export interface CaptchaChallenge {
  required: boolean
  provider?: CaptchaProvider
  siteKey?: string
  id?: string
  image?: string
}
// What a form sends back: the typed answer of an image, or a widget's token.
export type CaptchaAnswer = { id: string; answer: string } | { token: string }

export interface PasskeyCeremony {
  ceremony: string
  options: Record<string, unknown>
}

// The ways a signed-in person can verify themselves again before a high-risk action (docs/api.md, "Re-verification
// for high-risk actions"): a passkey, the password, a code mailed to a verified address, or signing in again through
// a linked provider.
export type ReverifyMethod = 'passkey' | 'password' | 'email' | 'signin'
// What a verification is made for when it counts for that act alone, once (changing the password); any other action
// takes a verification of any kind.
export type ReverifyPurpose = 'password'
export interface ReverifySignIn {
  slug: string
  name: string
  // The provider's mark, as in `GET /api/auth/providers`.
  icon: string
  // The provider's sign-in address (an /api path).
  start: string
  // As in `GET /api/auth/providers`.
  native?: 'apple'
}
// GET /api/session/reverify, and what each way answers with once it worked.
export interface ReverifyState {
  fresh: boolean
  until?: string
  method?: string
  windowSeconds: number
  methods: ReverifyMethod[]
  addresses: string[]
  signin: ReverifySignIn[]
}
// What a refused high-risk request carries: what to verify with.
export interface ReverifyOffer {
  purpose?: ReverifyPurpose
  methods: ReverifyMethod[]
  signin: ReverifySignIn[]
}

export interface Invite {
  id: string
  role: Role
  created: string
  expires: string
  createdBy: string
}
// The token is in the response of the creating request only.
export interface CreatedInvite {
  id: string
  token: string
  role: Role
  created: string
  expires: string
  // What a new tenant's first administrator's invite fills in (see InviteCheck).
  name?: string
  email?: string
}
// An account an administrator made (POST /api/admin/users). The link is in this response only: `signIn` is `link` when
// the person sets a password with it, `sso` when their organization requires its single sign-on (no link then).
export interface CreatedAccount {
  user: User
  signIn: 'link' | 'sso'
  link: string | null
  expires: string | null
  mail: 'sent' | 'none' | 'limited'
}
export interface InviteCheck {
  role: Role
  expires: string
  // What the invite starts the form with ("" when it says nothing); `email` is the address the invitation is for.
  name?: string
  email?: string
  // The organization the invitation is for (null: none, the personal home).
  tenant?: TenantRef | null
  // How the invitation's address stands (docs/api.md, "An invitation that names an address"): "" it names none;
  // "done" it is proved; "code" a mailed code has to prove it; "off" it cannot be proved, and an account made here
  // gets no address.
  proof: InviteProof
  // Who holds the address, said only once it is proved (else null).
  account: InviteAccount | null
}
export type InviteProof = '' | 'done' | 'code' | 'off'
export type InviteAccount = 'none' | 'exists' | 'deleted'
// A right code for an invitation (POST /api/invites/code/finish): a token of the page's own, for 30 minutes, wherever
// the invitation's token is taken.
export interface InviteCodeAnswer {
  token: string
  expires: string
  account: InviteAccount
}

// --- joining and leaving organizations as an account that exists (3.7, docs/api.md "Joining, leaving, and creating organizations") ---

// What taking a person out of an organization would do (GET /api/account/tenants/{tenant}/leave, and
// GET /api/admin/tenants/{tenant}/members/{id}/removal): their spaces of it that are recycled, handed on or left,
// what ends with it, what stops it (blockers: last_admin, last_emergency_account) and the spaces that need an heir.
export interface MembershipRemovalPlan {
  tenant: TenantRef
  user: { id: string; username: string }
  recycle: { space: { id: string; name: string }; bytes: number }[]
  transfer: {
    space: { id: string; name: string }
    to: { id: string; username: string }
    why: string
    credential: string
  }[]
  leave: { space: { id: string; name: string }; role: string }[]
  revoke: { tokens: number; grants: number; groups: number }
  // The spaces only they own that others are in, with nobody named to take them: suggested is the earliest editor who
  // may take one over (null for none), offered first and handed the space only when the person choosing confirms it.
  needsHeir: { id: string; name: string; suggested: { id: string; username: string } | null }[]
  blockers: { reason: string; message?: string }[]
  bytes: number
  recycleDays: number
  // The plan of leaving: the organization's own sign-in is the only way the person signs in. Its link stays after they
  // leave but no longer signs them in, so they set a password or a passkey first. False otherwise.
  onlyWayIn: boolean
  // Pages of the organization's spaces they opened by a link, at most 50 of `count`, so that the links can be replaced.
  // In the plan of a removal `title` is '' for a page the administrator cannot read.
  openedByLink: { count: number; pages: { space: string; spaceName: string; page: string; title: string }[] }
  // Asked under an emergency proof, which reads nothing of spaces: the spaces the person only leaves are not named
  // (a removal that hands on or recycles spaces is refused to it, 403 emergency_scope).
  spacesWithheld?: boolean
}
// The body of the DELETE: an heir for a space by its id, or one for all of them.
export interface MembershipRemovalBody {
  heir?: string
  transfers?: Record<string, string>
  reason?: string
}
// A person's request to join an organization by a verified address of theirs.
export interface AccountJoinRequest {
  id: string
  state: 'pending' | 'approved' | 'denied' | 'withdrawn' | 'expired' | 'cancelled'
  created: string
  expires: string
}
// An organization the person may join, and how: auto (at once), request (an administrator decides), sso (by signing in
// through its own single sign-on).
export interface JoinableOrg {
  tenant: TenantRef
  domain: string
  join: 'auto' | 'request' | 'sso'
  request: AccountJoinRequest | null
}
export interface JoinableList {
  organizations: JoinableOrg[]
  // The site lets people make organizations and this person is under their cap.
  canCreate: boolean
}
export type JoinAnswer = { joined: true; tenant: TenantRef } | { request: AccountJoinRequest; tenant: TenantRef }
export interface InviteAccepted {
  tenant: TenantRef | null
  role: Role
}
export interface OrganizationMade {
  tenant: TenantRef
  role: Role
}

export type OidcIntent = 'login' | 'setup' | 'invite'
export type ProviderIntent = OidcIntent

export type BatchPagesInput =
  | { op: 'move'; ids: string[]; folder: string }
  | { op: 'delete'; ids: string[] }
  // A header field (a property, or title, subtitle, source, created, icon, color) to a value; null takes it away.
  | { op: 'set'; ids: string[]; key: string; value: unknown }
  | { op: 'tags'; ids: string[]; add?: string[]; remove?: string[] }

// What a batch answers: the pages it was asked about, and (set, tags) how many it changed.
export interface BatchAnswer {
  pages: number
  changed?: number
}

// A page a set or tags batch was refused for (422): nothing was changed.
export interface RefusedPage {
  id: string
  reason: string
}

// --- members (docs/api.md, "Members") -----------------------------------------------

export interface Member {
  userId: string
  username: string
  name: string
  // What is stored: a built-in role's name or the id of a space role of the organization.
  role: RoleRef
  // The name of that space role; absent for a built-in role.
  roleName?: string
  // What the role gives in the space.
  permissions: Permission[]
  // True for the caller.
  you: boolean
  // A group of theirs is a member of the space too; the role the person's own
  // role and those groups give together, and what they give ("" when no role
  // holds exactly that).
  viaGroups?: boolean
  effectiveRole?: RoleRef
  effectiveRoleName?: string
  effectivePermissions?: Permission[]
}

// --- groups (docs/api.md, "Groups") --------------------------------------------------

export type GroupSource = 'local' | 'synced'
// What everyone may see of a group.
export interface GroupRef {
  id: string
  name: string
  source: GroupSource
}
// A group of the signed-in person's own account: `admin` says they hold group.members.manage on it.
export interface AccountGroup extends GroupRef {
  admin: boolean
}
// A group as an administrator sees it.
export interface Group extends GroupRef {
  description: string
  people: number
  // How many of its people administer it.
  admins: number
  spaces: number
  mappedFrom: { provider: string; value: string }[]
  created: string
  updated: string
}
export interface GroupList {
  items: Group[]
  next: string
}
// A group as its own administrator sees it (GET /api/groups/{group}): `appoint` is whether the organization lets
// administrators appoint administrators (groups.adminsAppoint).
export interface MyGroup extends Group {
  appoint: boolean
}
export interface GroupPerson {
  userId: string
  username: string
  name: string
  disabled: boolean
  // The person administers the group.
  admin: boolean
  from: { provider: string; value: string }[]
  added: string
}
export interface GroupPersonList {
  items: GroupPerson[]
  next: string
}
export interface GroupSpaceRef {
  id: string
  name: string
  role: RoleRef
  roleName?: string
  permissions: Permission[]
}
export interface GroupSpaceList {
  items: GroupSpaceRef[]
  next: string
}
// A group that is a member of a space.
export interface GroupMember {
  groupId: string
  name: string
  source: GroupSource
  role: RoleRef
  roleName?: string
  permissions: Permission[]
  people: number
  // The caller is in the group.
  yours: boolean
}
// An invitation to a space of the personal home that was not accepted: of a person, invited by username, or of an
// address. Nothing says whether an address has an account. `by` is null when that account is gone.
export interface PersonInvite {
  user: { id: string; username: string; name: string }
  role: SpaceRole
  by: { id: string; username: string; name: string } | null
  created: string
}
export interface AddressInvite {
  id: string
  email: string
  role: Exclude<SpaceRole, 'owner'>
  by: { id: string; username: string; name: string } | null
  created: string
  state: 'waiting' | 'ended'
  expires: string
  // When the mail can be sent again; null: not any more.
  resend: string | null
}
export type MemberInvite = PersonInvite | AddressInvite
export interface MembersResponse {
  members: Member[]
  groups: GroupMember[]
  // Absent from a server that does not say.
  general?: OpenTo
  // The invitations of a space of the personal home, those that wait first; [] for whoever may not manage members, and
  // elsewhere. Absent from a server that does not say.
  invited?: MemberInvite[]
  // Whether the server sends mail, and whether a person without an account can make one here. Absent from a server that
  // does not say.
  adding?: { mail: boolean; registration: boolean }
}

// --- custom roles (docs/api.md, "Custom roles of an organization" and "Space roles") ----------------------------------

// The level of a role: the organization's own keys (`tenant.*`), or the permissions of its spaces.
export type RoleLevel = 'tenant' | 'space'
export interface CustomRole {
  id: string
  scope: RoleLevel
  name: string
  description: string
  // Permission keys: `tenant.*` of an organization role, the `space.*` ones of a space role.
  keys: string[]
  // A space role says its permissions beside its keys.
  permissions?: Permission[]
  // How many people and groups hold it (a space role: members and groups of spaces), and in how many spaces.
  people: number
  groups: number
  spaces?: number
  created: string
  updated: string
}
export interface BuiltInOrgRole {
  name: Role
  keys: string[]
}
export interface BuiltInSpaceRole {
  name: SpaceRole
  keys: string[]
  permissions: Permission[]
}
export interface RoleLimits {
  roles: number
  perPerson: number
  name: number
  description: number
}
export interface RoleList {
  roles: CustomRole[]
  builtIn: BuiltInOrgRole[]
  spaceBuiltIn: BuiltInSpaceRole[]
  limits: RoleLimits
}
// An organization role a person or a group holds (GET …/roles?heldBy=): `direct` says the subject holds it themselves,
// `viaGroups` the groups of a person that give it too.
export interface HeldRole {
  id: string
  scope: 'tenant'
  name: string
  description: string
  keys: string[]
  created: string
  updated: string
  direct: boolean
  viaGroups: { id: string; name: string }[]
}
export interface HeldRoleList {
  roles: HeldRole[]
}
export interface RoleHolder {
  kind: 'user' | 'group'
  id: string
  name: string
  username?: string
  // A space role is held in a space: one row for each.
  space?: string
  spaceName?: string
  since: string
}
export interface RoleDetail {
  role: CustomRole
  holders: { people: RoleHolder[]; groups: RoleHolder[] }
}
export interface RoleInput {
  scope?: RoleLevel
  name?: string
  description?: string
  keys?: string[]
}
// What may be chosen as a role in a space (GET /api/spaces/{space}/roles): the built-in roles first, then the
// organization's space roles; `assignable` says the caller holds every permission of it.
export interface SpaceRoleChoice {
  id: string
  name: string
  description: string
  builtIn: boolean
  permissions: Permission[]
  assignable: boolean
}
export interface EffectiveMember {
  userId: string
  username: string
  name: string
  role: RoleRef
  roleName?: string
  permissions: Permission[]
  directRole: RoleRef
  directRoleName?: string
  groups: { groupId: string; name: string; role: RoleRef; roleName?: string }[]
  you: boolean
}
export interface EffectiveMemberList {
  items: EffectiveMember[]
  next: string
  general?: OpenTo
}
// What a provider does with its groups claim.
export interface GroupsMapping {
  enabled: boolean
  claim: string
  missing: 'keep' | 'clear'
  map: { value: string; groupId: string }[]
  // What to show beside a value (a GitHub organization's login, a team's name): never matched with anything.
  labels?: Record<string, string>
  // Only people whose claim names one of these sign in, at every sign-in (3.6 d3); [] lets everyone through.
  allow: string[]
  // Whose people are the tenant's administrators while the claim holds one of these (3.6 d6): only on a tenant's own
  // provider, and only while the tenant has features.idpAdmins; [] names none.
  adminGroups?: string[]
  // An Entra ID provider only: 'graph' reads the groups of a token that only points at them from Microsoft Graph.
  overage?: '' | 'graph'
}

// --- administration (docs/api.md, "Administration") -----------------------------------

export interface AdminSpace {
  id: string
  name: string
  personal: boolean
  // The folder quick notes go to.
  inbox: string
  created: string
  disabled: boolean
  // Who disabled it (null while it is enabled): an organization cannot enable what the site disabled (409 site_decision).
  disabledBy: HandledBy | null
  // The first owner; null when there is none.
  owner: { id: string; username: string; name: string } | null
  members: number
  // The tenant the space is in (an id), as the invites have it (docs/api.md, "GET /api/admin/spaces").
  tenant?: string
  // The last stored measurement; null until the space has been measured.
  sizeBytes: number | null
  sizeAt: string | null
  sync: SyncState
  // What the copy on the server is, per space (docs/api.md, "Server storage").
  storage: AdminSpaceStorage
  // Where the bytes live, and whether they count toward quotas (docs/api.md, "Measurements this adds").
  location: SpaceLocation
  counted: boolean
  // The space's public name, and whether an administrator took its publishing down; null for a space that has no
  // public name (docs/api.md, "Public pages").
  publishing: { slug: string; site: boolean; takenDown: boolean; takenDownBy: HandledBy | null } | null
  // The audited view of the space this session has open; null when there is none (docs/api.md, "Viewing a space").
  view: AdminViewState | null
  // What the space's organization has now; null while it is not open. Absent from a server that does not say.
  openTo?: OpenTo
}
// What public sites sent and how often their pages were opened (docs/api.md, "Traffic of public sites"): bytes of the
// bodies really sent, of which `pictures` and `downloads` are parts, and `views`, which counts programs too.
export interface TrafficNumbers {
  sent: number
  pictures: number
  downloads: number
  views: number
}
export type TrafficDay = TrafficNumbers & { day: string }
export type TrafficPeriod = 'today' | 'days7' | 'days30'
export type TrafficSort = 'sent' | 'views' | 'pictures' | 'downloads' | 'name'
// `up`: public now; `down`: taken down; `none`: without a public name.
export type TrafficState = 'up' | 'down' | 'none'
// What the list and one site's answer both say of a site.
export interface TrafficSiteInfo {
  space: string
  name: string
  icon: SpaceIcon | null
  // The organization (an id).
  tenant: string
  // Both "" when the space has no public name now.
  slug: string
  url: string
  // An administrator took its public pages down.
  down: boolean
  // Who did (null while it is not down): what the site took down only the site lifts.
  downBy: HandledBy | null
}
export interface TrafficSite extends TrafficSiteInfo {
  now: TrafficNumbers
  // The same number of days just before the period; null for 30 days.
  before: TrafficNumbers | null
  // `sent` of the last 30 days, the oldest first.
  days: number[]
}
export interface PublishTraffic {
  // The UTC day that today is.
  day: string
  period: TrafficPeriod
  // Of every site in the administrator's scope, whatever was searched for.
  total: { now: TrafficNumbers; before: TrafficNumbers | null; sites: number }
  // 30 days, the oldest first.
  series: TrafficDay[]
  sites: TrafficSite[]
  // How many sites the search and the state leave.
  count: number
  next: string | null
}
export interface PublishSiteTraffic extends TrafficSiteInfo {
  day: string
  today: TrafficNumbers
  yesterday: TrafficNumbers
  days7: TrafficNumbers
  days30: TrafficNumbers
  series: TrafficDay[]
}
export interface AdminViewState {
  since: string
  until: string
}
// `server`: only on this server; `own`: the person's own remote; `tenant`: the organization's own storage target;
// `site`: the site's storage organization. The first and the last count toward quotas, the other two do not.
export type SpaceLocation = 'server' | 'own' | 'tenant' | 'site'
// The modes a space can be stored in that the moves know: `site` is the site's storage organization.
export type StorageMode = 'server' | 'own' | 'tenant' | 'site'
export interface AdminSpaceStorage {
  cache: CacheState
  pinned: boolean
  exempt: boolean
  // A tenant's administrators keep a space from being archived.
  kept: boolean
  // When the space was archived (cache `archived` or `restoring`), else null.
  archivedAt: string | null
  // Only while a restore runs for the space.
  restore?: RestoreNote
  lastUsed: string | null
  cloneBytes: number
  indexBytes: number
  assetCacheBytes: number
  // What removed attachments still take until their days are over; not counted in the usage.
  removedBytes: number
  assets: StorageAssets
  remote: RemoteNotice | null
  assetsRemote?: RemoteNotice | null
  // What is not done; [] for a space that is done or not asked.
  missing?: MissingPart[]
  // Where the space is stored (docs/api.md, "Storage modes") and, for `tenant`, the storage target it is at ('' for the
  // others).
  mode: StorageMode
  target: string
}
// What GET /api/admin/storage answers: only what is measured or derived. The policy is the storage.*
// settings (AdminStorage puts them together).
// `git.version` and the summary's `spaces.restoring` are the site's: a tenant administrator is not told them.
export interface AdminStorageBody {
  // Each pair is absent while nothing is asked of the notes (`storage.remotes.scope` off or suggest) or, for the
  // `assets` pair, of the attachments.
  remotes: { from?: string; since?: string; assetsFrom?: string; assetsSince?: string }
  git: { version?: string; partialClone: boolean }
  // `exempt` is the site's: a tenant administrator is not told it.
  // `assets`: the same for the attachments alone. A space asked for both is in both.
  affected: {
    inGrace: number
    overdue: number
    exempt?: number
    assets?: { inGrace: number; overdue: number; exempt?: number }
  }
  // What the server holds (docs/api.md, "GET /api/admin/storage"); `diskFreeBytes` is for site administrators only.
  summary?: StorageSummary
}
// The storage policy as the page shows it: the settings read from /api/admin/settings, with what is derived.
export interface AdminStorage {
  // require: 'any', or the id of a provider (2.7b's connections, such as 'github'); it asks nothing by itself.
  remotes: { require: string; scope: OwnLevel; graceDays: number; from?: string; since?: string }
  // The attachments' own level and days, read only while `separate` is true.
  assets: { separate: boolean; scope: OwnLevel; graceDays: number; from?: string; since?: string }
  // `fromFlag` is the site's: read only here.
  hosts: { allowed: string[]; fromFlag?: boolean }
  localSpaces: { maxBytes: number | null }
  git: AdminStorageBody['git']
  affected: AdminStorageBody['affected']
}
// What GET /api/admin/tenants/{tenant}/storage/moves answers (docs/api.md, "When the mode changes"): the spaces whose mode
// or target is not the effective one, with where they are and where the organization would put them. While the
// effective mode cannot be used (`usable` false: the organization's default is its target and it has none that works)
// nothing is offered.
export interface StorageMoveItem {
  space: { id: string; name: string }
  mode: StorageMode
  target: string
  to: StorageMode
  disabled: boolean
}
export interface StorageMoves {
  effective: { mode: StorageMode; target: string; usable: boolean }
  items: StorageMoveItem[]
  next: string
}
// What POST /api/spaces/{space}/storage/move answers: a job (202) for `tenant` and `server`, or, for `own`, where the
// owner goes on (200: nothing moved).
export type StorageMoveAnswer =
  { job: Job } | { space: string; mode: 'own'; moved: false; by: 'owner'; connect: string }
// The pressure controller's band (docs/api.md, "Storage pressure").
export type PressureBand = 'normal' | 'elevated' | 'high' | 'critical'
// One thing the controller reclaimed, or would reclaim next.
export interface PressureSpace {
  id: string
  name: string
}
// What GET /api/admin/storage/pressure answers (site administrators only).
export interface StoragePressure {
  band: PressureBand
  pressure: number
  since: string
  budget: { bytes: number; fromDisk: boolean }
  allocatedBytes: number
  overcommitted: boolean
  usedBytes: number
  used: {
    clones: number
    indexes: number
    attachments: number
    attachmentCache: number
    recycle: number
    exports: number
    temp: number
  }
  diskFreeBytes: number
  reserveBytes: number
  attachmentCacheCapBytes: number
  mode: 'auto' | 'manual'
  slowed: boolean
  recent: { at: string; step: string; space?: PressureSpace; bytes: number }[]
  next: { step: string; space?: PressureSpace; bytes: number; score?: number }[]
  waits?: { restoreShare: number; restoreP95Seconds: number; opens: number }
  partialSync?: { host: string; partial: 'yes' | 'no' | string; checked: string }[]
  // The biggest tenants and spaces by bytes, which the critical notice names. The contract says the page shows them but
  // does not give their shape here; read as optional lists.
  top?: {
    tenants?: { id?: string; name: string; bytes: number }[]
    spaces?: { id?: string; name: string; bytes: number }[]
  }
}
// What GET /api/admin/tenants/{tenant}/storage/usage answers: a tenant's own figures, with no band and nothing of the site.
export interface TenantStorageUsage {
  usedBytes: number
  allocatedBytes: number | null
  overAllocation: boolean
  waits: { restoreShare: number; restoreP95Seconds: number; opens: number }
  next: { step: string; space: PressureSpace; bytes: number; score: number }[]
}
// The value of `storage.advanced`: a document whose fields may be left out or null (null: the preset's value).
export type PresetName = 'conservative' | 'balanced' | 'aggressive'
export type AttachmentCacheMode = 'small' | 'all' | 'none'
export interface StorageAdvancedDoc {
  preset?: PresetName | null
  mode?: 'auto' | 'manual' | null
  bands?: { elevated: number; high: number; critical: number } | null
  hysteresis?: number | null
  reserveBytes?: number | null
  attachmentCacheBytes?: number | null
  // What the attachment cache keeps: files up to attachmentCacheMaxFileBytes, every file, or none.
  attachmentCacheMode?: AttachmentCacheMode | null
  attachmentCacheMaxFileBytes?: number | null
  attachmentCacheDays?: number | null
  evictDays?: number | null
  evictDaysElevated?: number | null
  archiveDays?: number | null
  archiveDaysHigh?: number | null
  protectHours?: number | null
  minArchiveBytes?: number | null
  prefetch?: { enabled?: boolean | null; activeDays?: number | null; concurrency?: number | null } | null
}
export interface StorageSummary {
  // null for the whole server.
  tenant: string | null
  spaces: { local: number; full: number; partial: number; evicted: number; archived: number; restoring?: number }
  people: number
  dormant: number
  heldBytes: number
  usageBytes: number
  assetCacheBytes: number
  recycle: { items: number; bytes: number }
  exports: { items: number; bytes: number }
  remotes: { inGrace: number; overdue: number }
  // How long the recycle bin keeps an item.
  recycleDays: number
  diskFreeBytes?: number
  measuredAt: string | null
}
// What `GET /api/admin/storage?level=` is asked: values that would be saved; one left out is taken as it is now.
export interface StoragePreviewParams {
  level: OwnLevel
  require?: string
  graceDays?: number
  assetsSeparate?: boolean
  assetsLevel?: OwnLevel
  assetsGraceDays?: number
}
// What a change would do. Every space is in exactly one of `own`, `exempt`, `due` and `stay`; `released` are those of
// `stay` that have a last day now; `people` and `organizations` are whom the spaces of `due` belong to.
export interface StoragePreviewCounts {
  stay: number
  own: number
  due: number
  released: number
  exempt: number
  people: number
  organizations: number
  // The latest last day among `due`; absent without any.
  deadline?: string
}
export interface StoragePreview extends StoragePreviewCounts {
  scope: OwnLevel
  require: string
  graceDays: number
  // The code a write would be refused with, '' for none.
  refused: ErrorCode | ''
  // The attachments alone, while their level is `new` or `all`. `inHistory`: how many of its `due` have their notes on
  // the server and attachments in the history of those notes.
  assets?: StoragePreviewCounts & { inHistory: number }
}
// What the page changes: any of the sections, each partly; each field is one setting.
export interface PutAdminStorage {
  remotes?: Partial<Omit<AdminStorage['remotes'], 'from' | 'since'>>
  assets?: Partial<Omit<AdminStorage['assets'], 'from' | 'since'>>
  hosts?: { allowed?: string[] }
  localSpaces?: { maxBytes?: number | null }
}
// What `PUT /api/admin/storage/rules` takes: written all together or not at all, and only the end state is checked.
export type PutStorageRules = Pick<PutAdminStorage, 'remotes' | 'assets'>
export interface StorageStatus {
  spaces: { local: number; full: number; partial: number; evicted: number; archived: number; restoring: number }
  cloneBytes: number
  indexBytes: number
  assetCacheBytes: number
  // The site storage budget as set; null: 80% of the disk (docs/api.md, "Storage pressure").
  siteBudget: number | null
  assetsBudget: number | null
  restoresWaiting: number
  remotes: { inGrace: number; overdue: number }
}
export interface AdminSpaceList {
  items: AdminSpace[]
  // The cursor of the next page, '' after the last.
  next: string
}
export interface AdminSpacesParams {
  q?: string
  // Keeps the spaces in one cache state, or (overdue) those past their deadline for a remote.
  cache?: CacheState
  overdue?: boolean
  cursor?: string
  limit?: number
  // 3.5: sorting and the other filters of the spaces' list (docs/api.md, "GET /api/admin/spaces").
  sort?: SpaceSort
  order?: 'asc' | 'desc'
  tenant?: string
  owner?: string
  remote?: 'none' | 'ok' | 'offline' | 'error' | 'rescued'
  deadline?: 'grace' | 'overdue'
  missing?: MissingFilter
  pinned?: boolean
  exempt?: boolean
  idleDays?: number
}
export type SpaceSort = 'created' | 'name' | 'bytes' | 'lastUsed'
export interface SpaceSize {
  sizeBytes: number
  sizeAt: string
}
export interface DeletedSpace {
  // Where the repository went, relative to the data directory; '' if it could not be moved.
  trashed: string
  cacheTrashed: string
  warnings: string[]
}
export interface ServerStatus {
  version: string
  startedAt: string
  uptimeSeconds: number
  database: 'sqlite' | 'postgres'
  spaces: number
  users: number
  openSpaces: number
  // Absent where the platform cannot say.
  diskFreeBytes?: number
  goVersion: string
  build: BuildInfo
  storage: StorageStatus
  legal: LegalStatus
}
// The work of the server (GET /api/admin/status/work): its queues, what it does by itself, and what needs a look. A key
// or a kind this app does not know may come from a later server.
export type WorkQueueKey = 'mail' | 'connect' | 'changes' | 'exports' | 'recycle' | 'other' | 'restores' | 'indexes'
export interface WorkQueue {
  key: WorkQueueKey
  running: number
  waiting: number
  // Those of `waiting` that wait for a time of their own.
  later: number
  // How long the one that could have begun for longest has waited; null: none, or the queue does not say.
  waitSeconds: number | null
  // What failed in the last `failedHours`; null where nobody counts.
  failed: number | null
  failedHours?: number
  // The queue this one waits for now.
  behind?: WorkQueueKey
}
export type PeriodicState = 'never' | 'running' | 'ok' | 'failed'
export interface PeriodicWork {
  key: string
  // 0: it runs when something is due.
  everySeconds: number
  state: PeriodicState
  startedAt: string | null
  tookMs: number | null
  error: string
  nextAt: string | null
  late: boolean
}
export type WorkKind =
  | 'restoreHeld'
  | 'storageCritical'
  | 'mailFailing'
  | 'queueSlow'
  | 'workFailed'
  | 'workLate'
  // Jobs of the server's own that no list shows; jobsFailed are those of the list.
  | 'serverJobsFailed'
  | 'jobsFailed'
export interface WorkItem {
  kind: WorkKind
  // The queue or the piece of work.
  key?: string
  count?: number
  more?: boolean
  message?: string
  at?: string
}
export interface ServerWork {
  at: string
  startedAt: string
  attention: { checked: WorkKind[]; items: WorkItem[] }
  queues: WorkQueue[]
  periodic: PeriodicWork[]
  memory: { used: number; budget: number }
}
// What the site's terms and contact address lack (docs/api.md, "Reports and content rules").
export interface LegalStatus {
  // Anyone may register, and at least one space is served publicly: why a missing address or missing terms matter.
  registrationOpen: boolean
  publicSpaces: boolean
  // `contact_missing` and `terms_missing` only while one of the two above is true; `version_missing`: a link is set
  // without `legal.version`, so people who came by invitation or single sign-on are never asked to agree.
  notices: LegalNotice[]
}
export type LegalNotice = 'contact_missing' | 'terms_missing' | 'version_missing'

// Which build the server is (site administrators only). `commit` and `time` are empty when the binary was built outside a
// Git checkout. `timeKind` is `build` when the build injected its own time, else `commit`: the time of the commit.
export interface BuildInfo {
  commit: string
  time: string
  timeKind: 'build' | 'commit' | ''
  modified: boolean
}

// --- home: the daily text and favorites (docs/api.md, "Home") ---------------------

// Where a space takes its daily text from: a folder (and those below it), a tag or a type, with filters.
export interface DailySource {
  folder?: string
  tag?: string
  type?: string
  filter?: PropFilter[]
}
// A source for every language beside sources by language (the language codes are lower-case keys).
export type DailySettings = DailySource & { [lang: string]: DailySource | string | PropFilter[] | undefined }

export interface DailyQuote {
  text: string
  source?: string
  author?: string
  link?: string
  fetched?: string
  stale?: boolean
}
export type DailyReason = 'no_source' | 'no_match' | 'unavailable' | 'out_of_range'
// What `GET …/daily` says: a page of the space, a text from the administrators, or nothing to show.
export interface DailyAnswer {
  page: (PageSummary & { body: string; bodyTruncated?: boolean; author?: string }) | null
  count?: number
  quote?: DailyQuote
  origin?: 'space' | 'external' | 'site'
  reason?: DailyReason
}

// What a reader may choose of a built-in service (docs/api.md, "Built-in interfaces"): each value is sent as a
// repeated query parameter; choosing none is choosing all.
export interface DailyOption {
  key: string
  param: string
  // multi: any number of the values; path: one of them (the default when none is chosen).
  kind: 'multi' | 'path'
  default?: string
  // `label` is keyed by registry tag ({"zh-CN": "动画", "en-US": "Anime"}).
  values: { value: string; label: Record<string, string> }[]
}
// The values chosen, by interface id and option key; absent is all.
export type DailyOptionChoice = Record<string, Record<string, string[]>>

export interface DailyPrefs {
  inherit: boolean
  // In order: the first for the day, the next ones when it does not answer and for "another".
  apis: string[]
  options?: DailyOptionChoice
  // The space's own list of sources for each language, when it has one: api, the administrators' lines (`list`) or
  // pages of this space (`own`). Read in place of `apis` for a language that has a list.
  sources?: Record<string, DailySpaceSource[]>
  // What is the matter with an interface the space chose: `disabled` (switched off; kept, marked and skipped) or `gone`
  // (it no longer exists; left out of the answer, and nothing else is shown in its place).
  unavailable?: Record<string, 'disabled' | 'gone'>
  // A built-in interface that answers in more than one language lists them in `languages`.
  available: { id: string; name: string; lang: string; languages?: string[]; options?: DailyOption[] }[]
  // The languages the settings pages have a tab for (besides "all languages").
  languages?: string[]
  default: { kind: string } | null
  // What the administrators let spaces do (absent: everything). A field that is `false` is set for the whole
  // server: the space's page shows it disabled and says so.
  allowed?: { own?: boolean; api?: boolean }
}
export interface DailyAllow {
  own: boolean
  api: boolean
}

export type FavoriteKind = 'page' | 'folder' | 'view'
export interface Favorite {
  kind: FavoriteKind
  target: string
  name: string
  path?: string
  // A view: the folder or tag it belongs to.
  of?: string
  ofKind?: 'folder' | 'tag'
  missing: boolean
  created: string
}
export interface FavoriteList {
  items: Favorite[]
  limit: number
}
export interface FavoriteRef {
  kind: FavoriteKind
  target: string
}

export interface DailyApiHeader {
  name: string
  set?: boolean
  value?: string
}
export interface DailyApi {
  id: string
  name: string
  lang: string
  url: string
  headers: DailyApiHeader[]
  text: string
  source: string
  author: string
  link: string
  refresh: 'daily' | 'hourly' | 'minutes'
  refreshMinutes: number
  skipNew: boolean
  rps: number
  enabled: boolean
  // How a language is written in {lang} for this service: {"zh-CN": "zh"}.
  langMap?: Record<string, string>
  // A built-in interface: its address, paths, link and language mapping are fixed.
  builtin?: boolean
  // The languages a built-in interface answers in (lang is the first).
  languages?: string[]
}
// A service the server knows how to ask: switched on and off, no address to fill in.
export interface DailyProvider {
  id: string
  name: string
  languages: string[]
  site: string
  note: string
  enabled: boolean
  refresh: 'daily' | 'hourly' | 'minutes'
  minutes: number
  rps: number
  maxRps?: number
  skipNew: boolean
  options?: DailyOption[]
}
export interface KnownLanguage {
  tag: string
  name: string
  english: string
}
export type DailySpaceSource =
  // An interface the administrators switched off stays in the list, marked `available: false`, and is skipped.
  | { kind: 'api'; id: string; options?: Record<string, string[]>; available?: boolean; reason?: string }
  | { kind: 'list' }
  | { kind: 'own'; source: DailySource }
export type DailySourceItem =
  | { kind: 'api'; id: string; options?: Record<string, string[]> }
  | { kind: 'list' }
  | { kind: 'space'; space: string; source: DailySettings }
export type DailyDefault =
  | null
  | { kind: 'list' }
  | { kind: 'space'; space: string; source: DailySettings }
  // Each language lists its interfaces in order.
  | { kind: 'api'; apis: Record<string, string[]>; options?: DailyOptionChoice }
  // Each language lists sources of any kind, in order: tried in turn by day, the next when one has nothing.
  | { kind: 'sources'; sources: Record<string, DailySourceItem[]> }
// What GET /api/admin/daily answers: the interfaces, providers and lines. The default, the languages and what spaces
// may do are the daily.* settings (AdminDaily puts them together).
export interface AdminDailyBody {
  // The common languages to pick from; any valid tag may still be typed.
  knownLanguages: KnownLanguage[]
  apis: DailyApi[]
  providers: DailyProvider[]
  lines: { total: number; byLang: Record<string, number>; max: number }
}
export interface AdminDaily extends AdminDailyBody {
  default: DailyDefault
  languages: string[]
  // Whether spaces may use a source of their own and pick an external interface.
  allow: DailyAllow
}
// What GET /api/admin/tenants/{tenant}/daily answers (3.6): an organization's own interfaces, which the
// organization's people get ("own"), or the site's ("site", while daily.useSiteApis is on), or none.
export interface TenantDaily {
  knownLanguages: KnownLanguage[]
  languages: string[]
  apis: DailyApi[]
  providers: DailyProvider[]
  source: 'own' | 'site' | 'none'
  useSiteApis: boolean
  maxApis: number
}
// What the interface and provider lists of the daily text need, at the site or for one organization.
export type DailyScopeData = Pick<AdminDaily, 'apis' | 'providers' | 'languages' | 'knownLanguages'>
export interface DailyTryResult {
  ok: boolean
  status?: number
  url?: string
  message?: string
  // Why it did not work, as a code (see ReasonCode), with what it is about.
  error?: string
  header?: string
  field?: string
  raw?: string
  rawTruncated?: boolean
  quote?: DailyQuote
  pathErrors?: { field: string; code: string; message: string }[]
}
export type LinesFormat = 'lines' | 'markdown' | 'csv'
// A line of the administrators' own text: the text, and who said it and where it is from, each split off.
export interface DailyLine {
  text: string
  author?: string
  source?: string
}

// --- security settings, providers and the audit log (docs/api.md, "Administration") ------------

export type LockoutScope = 'ip_account' | 'ip' | 'account'
export type CaptchaWhen = 'always' | 'after_failures'
export interface CaptchaContextSettings {
  on: boolean
  when: CaptchaWhen
  failures: number
}
export interface SecurityNotice {
  code: 'secret_unreadable' | 'passkey_host_changed' | 'passkeys_off_public_url' | (string & {})
  message: string
  slug?: string
  field?: string
}
// What GET /api/admin/security answers: what the sign-in policy means now, and the captcha's keys (the secret only as
// set or not). The policy itself is the signin.*, sessions.*, captcha.* and features.passkeys settings.
export interface SecurityBody {
  login: { effectiveMode: LoginMode; ssoOnlyInEffect: boolean; ssoAvailable: boolean }
  passkeys: { available: boolean; required: number; requiredWithout: number }
  captcha: { siteKey: string; hasSecret: boolean }
  passwordAdmins: number
  notices: SecurityNotice[]
}
// The security page's view: the settings and what is derived, put together (api/settingsFold.ts).
export interface SecuritySettings {
  login: {
    mode: LoginMode
    effectiveMode: LoginMode
    ssoOnly: boolean
    ssoOnlyInEffect: boolean
    ssoAvailable: boolean
  }
  passkeys: { enabled: boolean; available: boolean; requireRoles: Role[]; required: number; requiredWithout: number }
  captcha: {
    provider: CaptchaProvider
    siteKey: string
    hasSecret: boolean
    contexts: Record<CaptchaContext, CaptchaContextSettings>
  }
  lockout: { enabled: boolean; minutes: number; scope: LockoutScope }
  limits: {
    perMinute: number
    maxFailures: number
    maxAddressFailures: number
    windowMinutes: number
    sessionIdleDays: number
    sessionMaxDays: number
  }
  passwordAdmins: number
  notices: SecurityNotice[]
}
// What `PUT /api/admin/security` takes: the captcha's credentials only; the secret is write-only ("" removes it).
export interface CaptchaCredentials {
  siteKey?: string
  secret?: string
}

export interface OidcSettings {
  issuer: string
  clientId: string
  hasSecret: boolean
  scopes: string[]
  redirectUrl: string
}
export interface SamlSettings {
  metadataUrl: string
  metadataXml: string
  idpEntityId: string
  entityId: string
  acsUrl: string
  metadataPath: string
  attributes: { email: string; name: string }
  nameIdFormat: string
  signRequests: boolean
  allowIdpInitiated: boolean
  certificate: string
  certificateExpires: string
  // Single logout: whether signing out here goes on to the identity provider, our logout address (to register there)
  // and the identity provider's ('' when its metadata has none).
  singleLogout: boolean
  sloUrl: string
  idpSloUrl: string
  // The next signing certificate while a key rotation is under way ('' otherwise), its end and when it began.
  nextCertificate: string
  nextCertificateExpires?: string
  rotationStarted?: string
  // The identity provider's signing certificates a response may be signed with.
  idpCertificates: SamlIdpCertificate[]
}
export interface SamlIdpCertificate {
  fingerprint: string
  expires: string
  subject: string
}
// The paths into the userinfo answer of a plain OAuth 2.0 provider: dotted, e.g. `data.user.id` or `emails.0.email`.
export interface OAuth2Fields {
  subject: string
  email: string
  emailVerified: string
  name: string
}
export type OAuth2AuthMethod = 'client_secret_basic' | 'client_secret_post'
export interface OAuth2Settings {
  authorizationEndpoint: string
  tokenEndpoint: string
  userinfoEndpoint: string
  scopes: string[]
  authMethod: OAuth2AuthMethod
  fields: OAuth2Fields
  clientId: string
  hasSecret: boolean
  redirectUrl: string
}
export interface GithubSettings {
  baseUrl: string
  clientId: string
  hasSecret: boolean
  redirectUrl: string
  // The client is the GitHub App's: it is set with the App, not here.
  app?: boolean
}
// Social sign-in a site offers on every sign-in page, or an organization's single sign-on: chosen when a provider is
// made, never changed.
export type ProviderClass = 'social' | 'sso'
// The presets of social sign-in that ship with the server (GET /api/admin/provider-templates).
export type ProviderTemplateId = 'google' | 'microsoft' | 'apple' | 'github' | 'gitlab-com'
export interface ProviderTemplate {
  id: ProviderTemplateId
  name: string
  kind: ProviderKind
  class: ProviderClass
  icon: string
  // The OpenID Connect issuer ({tenantid} in Microsoft's), or GitHub's base address.
  issuer: string
  authorizationEndpoint?: string
  tokenEndpoint?: string
  jwksUri?: string
  scopes: string[]
  responseMode?: 'form_post'
  // What the administrator gives besides the client id: a client secret, or Apple's team id, key id and key.
  secret: 'client' | 'apple'
  common: boolean
  region: string
}
// What Sign in with Apple's client secret is signed with: the key itself is never shown.
export interface AppleSettings {
  teamId: string
  keyId: string
  hasKey: boolean
}
export interface AuthProvider {
  // A site provider's id is its slug.
  id: string
  // "site" or a tenant id.
  owner: string
  slug: string
  kind: ProviderKind
  class: ProviderClass
  // The template it was made from ('' for none): its issuer and addresses are the template's.
  template: ProviderTemplateId | ''
  apple?: AppleSettings
  name: string
  icon: string
  enabled: boolean
  order: number
  mergeVerifiedEmail: boolean
  // The tenant the provider is aimed at: its new accounts land there, as that tenant's registration mode allows (a tenant's own provider: that tenant).
  tenant: string
  // A site SSO provider is offered to every tenant ('all') or a list of tenant ids; null for any other (3.6 d3).
  tenants: 'all' | string[] | null
  // The verified domains of a tenant's own provider routed to it ([] for any other).
  domains: string[]
  groups: GroupsMapping
  oidc?: OidcSettings
  saml?: SamlSettings
  github?: GithubSettings
  oauth2?: OAuth2Settings
  status: { ok: boolean; checked: string; message: string }
  // A provider people sign in with always has `signin`; `repos` says it also holds repositories (the GitHub row once its App is set up).
  signin?: boolean
  repos?: boolean
  people: number
  created: string
  updated: string
}
// What a create or a patch sends: the common fields and the kind's own block, with `clientSecret` where there is one.
export interface ProviderInput {
  slug?: string
  owner?: string
  kind?: ProviderKind
  // A create from a template: it fills the kind, the class, the addresses, the scopes, the name and the icon.
  template?: ProviderTemplateId
  class?: ProviderClass
  clientId?: string
  clientSecret?: string
  apple?: { teamId?: string; keyId?: string; privateKey?: string }
  name?: string
  icon?: string
  enabled?: boolean
  order?: number
  mergeVerifiedEmail?: boolean
  tenants?: 'all' | string[]
  groups?: Partial<GroupsMapping>
  oidc?: Partial<Pick<OidcSettings, 'issuer' | 'clientId' | 'scopes'>> & { clientSecret?: string }
  saml?: Partial<
    Pick<
      SamlSettings,
      | 'metadataUrl'
      | 'metadataXml'
      | 'entityId'
      | 'attributes'
      | 'nameIdFormat'
      | 'signRequests'
      | 'allowIdpInitiated'
      | 'singleLogout'
    >
  >
  github?: Partial<Pick<GithubSettings, 'baseUrl' | 'clientId'>> & { clientSecret?: string }
  oauth2?: Partial<
    Pick<
      OAuth2Settings,
      'authorizationEndpoint' | 'tokenEndpoint' | 'userinfoEndpoint' | 'scopes' | 'authMethod' | 'clientId'
    >
  > & { fields?: Partial<OAuth2Fields>; clientSecret?: string }
}

// What a row of the audit log is about (docs/api.md, "Audit log"): the core categories are always written, the optional
// ones (signins, reads, downloads, api) are switched by the settings audit.*.
export type AuditCategory = 'security' | 'admin' | 'data' | 'system' | 'signins' | 'reads' | 'downloads' | 'api'
export type AuditCapacity = 'site_admin' | 'tenant_admin'
// The registry of kinds is the server's (GET /api/admin/audit/kinds), so a kind is a word here.
export type AuditKind = string
export interface AuditItem {
  id: string
  at: string
  kind: AuditKind
  category: AuditCategory
  capacity: AuditCapacity | null
  actor: string | null
  user: string | null
  username: string | null
  ip: string
  // Where the address is, worked out as the log is read (docs/api.md, "Places of addresses"); absent where the row has no
  // address, there is no database or it does not know the address.
  place?: AuditPlace
  // Flagged when the server wrote the row (always-sensitive kinds, or by the row's detail); never worked out here.
  sensitive: boolean
  detail: Record<string, unknown>
}
// The filters of GET /api/admin/audit and of its CSV download; the audit page keeps them in its address.
export interface AuditFilters {
  // Only the sensitive actions (GET /api/admin/audit?sensitive=1).
  sensitive?: boolean
  category: AuditCategory[]
  kind: string
  user: string
  actor: string
  capacity: AuditCapacity | ''
  // A day, YYYY-MM-DD (both ends included).
  from: string
  to: string
  // Site administrators: one tenant's id.
  tenant: string
}
// GET /api/admin/audit/kinds: the registry of kinds, for the filters.
export interface AuditCategoryInfo {
  id: AuditCategory
  core: boolean
  // The setting that switches an optional category; null for a core one.
  setting: string | null
  // Whether an optional category is written in the caller's scope.
  on: boolean
  // `sensitive`: the kind is always sensitive (rows of some other kinds are flagged by their detail).
  kinds: { name: string; site: boolean; sensitive: boolean }[]
}
export interface AuditKinds {
  categories: AuditCategoryInfo[]
}
export interface AuditList {
  items: AuditItem[]
  next: string
  places: AuditPlaces
}

// --- the places of addresses (docs/api.md, "Places of addresses") ---

// A public address's country (ISO 3166-1, two letters), region and city, any of them; or `private` alone.
export type AuditPlace = { private: true } | { private?: false; country?: string; region?: string; city?: string }
export type PlaceSource = 'dbip-city' | 'dbip-country' | 'maxmind-city' | 'ipinfo-lite' | 'url' | 'own'
// `source`: of the database in use (what the attribution names), `credit` the line written for it (`own`, `url`).
// `details`: whether this reader may ask the online source.
export interface AuditPlaces {
  source: PlaceSource | null
  credit: string
  details: boolean
}
export type IpPlacesError =
  | 'unreachable'
  | 'refused'
  | 'limited'
  | 'not_found'
  | 'missing_key'
  | 'missing_file'
  | 'too_large'
  | 'not_a_database'
  | 'no_space'
  | 'failed'
export interface IpPlacesDatabase {
  source: PlaceSource
  granularity: 'city' | 'country'
  built: string
  fetched: string
  bytes: number
  credit: string
}
export type OnlineProvider =
  | 'ipinfo'
  | 'geolite'
  | 'geoip-city'
  | 'geoip-insights'
  | 'ip2location'
  | 'ipregistry'
  | 'ipgeolocation'
  | 'ipdata'
  | 'custom'
// The names of the secrets as `/api/admin/ip-places` says them.
export type IpSecretName =
  'ipinfo' | 'maxmind' | 'ip2location' | 'ipregistry' | 'ipgeolocation' | 'ipdata' | 'custom' | 'database'
export type IpMark = 'hosting' | 'vpn' | 'proxy' | 'tor' | 'relay' | 'mobile' | 'satellite' | 'anycast'
// Where a value is in the JSON a custom source answers with.
export type IpFieldName =
  | 'country'
  | 'region'
  | 'city'
  | 'postalCode'
  | 'latitude'
  | 'longitude'
  | 'timezone'
  | 'asn'
  | 'name'
  | 'domain'
  | 'type'
  | 'hostname'
  | 'service'
  | IpMark
// The document `audit.places`.
export interface IpPlacesSettings {
  database: { source: PlaceSource | 'off'; automatic: boolean; address: string; header: string; credit: string }
  online: {
    on: boolean
    provider: OnlineProvider
    address: string
    header: string
    credit: string
    fields: Partial<Record<IpFieldName, string>>
  }
  maxmindAccount: string
  // The mail about a sign-in on a new device says where its address is. Absent: a server from before there was a choice.
  mail?: boolean
}
// GET /api/admin/ip-places: the settings, which secrets are set, and the state of the database.
export interface IpPlacesState {
  settings: IpPlacesSettings
  secrets: Record<IpSecretName, boolean>
  database: IpPlacesDatabase | null
  automatic: 'on' | 'off' | 'local'
  running: boolean
  lastTry: { at: string; error: IpPlacesError | null } | null
  nextTry: string | null
}
// The body of PUT and of the test. A secret: a text sets it, null clears it, absent leaves it.
export interface IpPlacesInput {
  settings?: IpPlacesSettings
  secrets?: Partial<Record<IpSecretName, string | null>>
}
// POST /api/admin/ip-places/test, when a request went out.
export interface IpPlacesTest {
  ok: boolean
  // What the source answered with; null when it did not answer.
  status: number | null
  details?: IpDetails
  error?: 'ip_details_token' | 'ip_details_limit' | 'ip_details_unreachable' | 'ip_details_empty'
  // For `custom`: the values of its JSON and their paths.
  answer?: { path: string; value: string }[]
}
// POST /api/admin/audit/{id}/ip-details: what the provider said, the rest absent.
export interface IpDetails {
  ip: string
  provider: OnlineProvider
  // The source's own name, to show; for `custom` the host of its address.
  source: string
  credit: string
  asked: string
  place?: {
    country?: string
    region?: string
    city?: string
    postalCode?: string
    latitude?: number
    longitude?: number
    timezone?: string
  }
  network?: { asn?: string; name?: string; domain?: string; type?: string }
  hostname?: string
  marks?: IpMark[]
  service?: string
}
// POST /api/admin/audit/purge (site administrators): `category` is a category or "all", `before` a time or a day, both
// optional. With dry_run it only counts (`AuditPurgeCount`); otherwise it starts a job of kind `audit.purge` (202 `{job}`)
// whose `done` is the rows deleted so far and `total` 0.
export interface AuditPurgeInput {
  category?: AuditCategory | 'all'
  before?: string
}
export interface AuditPurgeCount {
  dryRun: boolean
  // How many rows would be deleted, at most 1,000,000: `more` says the count stopped there.
  count: number
  more: boolean
  category: AuditCategory | 'all'
  before: string
}
export interface AuditPurgeStarted {
  job: Job
}

// --- tenants and layered settings (3.3, docs/api.md "Tenants, registration and mail") ---

export interface TenantRef {
  id: string
  slug: string
  name: string
  // The organization's logo (docs/api.md, "An organization's logo"); null when it has none.
  logo?: { url: string } | null
}
export type TenantQuotaKey = 'people' | 'spaces' | 'bytes' | 'pages'
// What a tenant uses, as measured (docs/api.md, "Quotas"); `over` lists the totals it is over.
export interface TenantUsage {
  people: number
  spaces: number
  bytes: number
  pages: number
  measuredAt: string | null
  over: TenantQuotaKey[]
}
export interface Tenant extends TenantRef {
  default: boolean
  disabled: boolean
  // Who may make an account in the tenant: its own registration mode (the site's, for the default tenant).
  registration: { mode: RegistrationMode }
  quota: Record<TenantQuotaKey, number | null>
  // The plan the tenant has, null for none.
  plan: PlanRef | null
  // How the tenant came to be: with the database, by a site administrator, or by a person who registered it (then
  // `createdBy` is that person's id).
  origin: TenantOrigin
  createdBy: string
  usage: TenantUsage
  created: string
  updated: string
  // Only on GET /api/admin/tenants/{tenant}: it requires single sign-on (in effect) and has no ready emergency account.
  emergencyWarning?: boolean
}
export type TenantOrigin = 'default' | 'admin' | 'self'
// GET /api/admin/tenants/{tenant}/overview: a tenant's page in one call.
export interface TenantOverview {
  tenant: Tenant
  createdByName: string
  groups: number
  admins: { id: string; username: string; name: string; siteAdmin: boolean; disabled: boolean }[]
  adminCount: number
  featuresOff: string[]
  recentAdminActivity: {
    id: string
    at: string
    kind: string
    category: string
    capacity: 'site_admin' | 'tenant_admin' | null
    actor: string | null
    username: string
  }[]
}
// One place the console may act (GET /api/admin/scopes): the whole site, or a tenant the person administers, with what
// they act as there.
export interface ConsoleScope {
  kind: 'site' | 'tenant'
  // The tenant's id and name; absent for the site.
  id?: string
  name?: string
  // tenant_admin when the tenant's own roles give them everything they hold there, site_admin when some of it is held
  // only across the site.
  capacity: 'site_admin' | 'tenant_admin'
  // The keys they hold in that scope, as a request in it is held to (a tenant's: its tenant keys).
  permissions: PermissionKey[]
}
export interface TenantList {
  items: Tenant[]
  next: string
  // How many tenants there are in all.
  count: number
}
// Whether tenants besides the default one may exist (features.tenancy), and how many there are.
export interface Tenancy {
  enabled: boolean
  tenants: number
}
export type CreatedTenant = Tenant & { invite?: CreatedInvite }

// --- plans (docs/api.md, "Plans") ---

export interface PlanRef {
  slug: string
  name: string
}
// One rule of a plan: a value, a lock or a restriction, with no dates. A limit the tenant also sets must cap
// (restrict with a max, or lock) when it has a value.
export interface PlanRule {
  value?: unknown
  lower?: SettingLower | null
}
export interface Plan extends PlanRef {
  description: string
  rules: Record<string, PlanRule>
  tenants: number
}
export interface PlanWrite {
  name?: string
  description?: string
  // A key with null leaves the plan.
  rules?: Record<string, PlanRule | null>
}
// The organizations a change of the site's rules left with single sign-on only and no ready emergency account (a plan's
// rules, a plan given to a tenant): at most 20 of them by slug, and how many in all. The change is not refused.
export interface SSOOnlyUncovered {
  tenants: { id: string; slug: string; name: string }[]
  count: number
}
// What a change of plan cleared: the manual rules the tenant had.
export interface ClearedRule {
  key: string
  value: unknown
  lower: SettingLower | null
  from?: string
  until?: string
}

// --- quotas and usage (3.3) ---

export type PersonQuotaKey = 'spaces' | 'bytes' | 'pages'
// What a person may have limits of their own for: the quotas, and the largest file they may write.
export type PersonLimitKey = PersonQuotaKey | 'fileBytes'
// A person's own limits: a number, or null to follow the tenant and the site.
export type OwnQuota = Record<PersonLimitKey, number | null>
// A quota that is over: the person's own (scope person) or the tenant's total (scope tenant).
export interface UsageNotice {
  quota: TenantQuotaKey
  scope: 'person' | 'tenant'
  limit: number
  used: number
}
// GET /api/account/usage. limit null is none.
export interface AccountUsage {
  spaces: { used: number; limit: number | null }
  // assets is the part of used that is attachments.
  bytes: { used: number; assets: number; limit: number | null }
  pages: { used: number; limit: number | null }
  measuredAt: string | null
  notices: UsageNotice[]
}
// GET /api/account/usage/spaces: the spaces those numbers are made of, the largest first. `more`: there are smaller ones
// that are left out.
export interface UsageSpace {
  space: string
  name: string
  // null: not measured yet.
  bytes: number | null
  // The part of bytes that is attachments.
  assets: number
  pages: number
  // Where it is stored: only `server` and `site` take room there; the bytes of the others are 0.
  location: 'server' | 'own' | 'tenant' | 'site'
}
export interface UsageSpaces {
  items: UsageSpace[]
  more: boolean
}
export interface PersonUsage {
  user: { id: string; username: string; name: string }
  tenant: string
  spaces: number
  bytes: number
  pages: number
  limits: Record<PersonLimitKey, number | null>
  // The person's own limits (null follows the tenant), what the edit form starts with.
  own: OwnQuota
  // false for an own limit a lock or restriction put on the setting later forbids (kept, in force again when lifted).
  ownInEffect: Record<PersonLimitKey, boolean>
  over: PersonQuotaKey[]
  // The quotas the person is at 80 % of or more and not over.
  near: PersonQuotaKey[]
  // Told to a site administrator across the whole site only; null until it was measured.
  measuredAt?: string | null
}
export interface AdminUsageList {
  items: PersonUsage[]
  next: string
}

export type SettingLayer = 'site' | 'tenant' | 'space' | 'person'
export type SettingKind = 'boolean' | 'choice' | 'limit' | 'list' | 'text' | 'doc'
// What a layer lets the layers below it do.
export interface SettingLower {
  mode: 'allow' | 'tighten' | 'restrict' | 'lock'
  options?: (string | boolean)[]
  max?: number
  // Why the rule is there, at most 200 characters, shown to the layers below beside the setting. On a write, a rule
  // without one keeps the stored note; an empty one clears it.
  note?: string
}
// What stricter means for a key, which the lower mode tighten needs; a key without one cannot be tightened.
// higher/lower: a larger/smaller number (or true/false); order: later in the choices; subset/superset: fewer/more
// entries; document: field by field, by the setting's own rule (captcha.contexts).
export type Strictness = 'higher' | 'lower' | 'order' | 'subset' | 'superset' | 'document'
// The rule a tenant's layer is held to, as the tenant is shown it. floor: under tighten, the value the tenant's own
// must be at least as strict as.
// by: the site's own layer (site) or its rule for this tenant (rule).
export type SettingReason = SettingLower & { by: 'site' | 'rule'; floor?: unknown }
export interface SiteSetting {
  key: string
  kind: SettingKind
  layers: SettingLayer[]
  // The values of a choice setting, loosest first.
  choices?: string[]
  site: { value: unknown; lower: SettingLower; fromFlag?: boolean }
  strictness?: Strictness
  // The site's own value governs its own people only and holds no organization: the site's layer takes no rule, only
  // a rule for one tenant holds it.
  ownPeopleOnly?: boolean
  // The server's own, with no tenant layer: the reason, in words.
  serverWide?: string
  // Set by PUT when the new rule makes this many tenants' values ineffective.
  affected?: number
  // Set by PUT of storage.remotes.*: how many spaces the requirement asks something of.
  remotes?: { inGrace: number; overdue: number; exempt: number }
}
export type RuleSource = 'manual' | 'billing' | 'plan'
// One rule for a tenant. inEffect: it is the one applied (its window holds, no stronger source covers it, and the
// site's lock over everyone does not beat it); underlying: it applies when the one in effect ends or is removed.
export interface SettingRule {
  source: RuleSource
  value: unknown
  lower: SettingLower | null
  from?: string
  until?: string
  inEffect: boolean
  underlying?: boolean
  setBy?: string
}
// What a site administrator writes as the manual rule for one tenant: any of the fields; from and until in RFC 3339.
export interface RuleWrite {
  value?: unknown
  lower?: SettingLower | null
  from?: string
  until?: string
}
export interface TenantSetting {
  key: string
  kind: SettingKind
  layers: SettingLayer[]
  site: { value: unknown; lower: SettingLower }
  choices?: string[]
  strictness?: Strictness
  // The rule the tenant's layer is held to (the site's, or its rule for this tenant) with its note; absent when the
  // site allows everything.
  reason?: SettingReason
  // value and lower are the tenant's own. rules are the rules for this one tenant, strongest first (at most one per
  // source): a value in place of the site's, and the rule the tenant's layer is held to (a lock forces the value, a
  // restriction bounds the tenant's), each with the window it counts in. siteLocked says the rule in effect is a lock.
  // next is the next time a window starts or ends.
  tenant: {
    value: unknown
    lower: SettingLower | null
    inEffect: boolean
    siteLocked?: boolean
    rules?: SettingRule[]
    next?: string
  } | null
  effective: unknown
}
// What PUT answers for a tenant's setting: with a warning when a dated manual rule replaced an undated one.
// What GET /api/admin/terms answers (docs/api.md, "Agreeing again to changed terms"): the terms version of the layer the
// request acts in, and how many of its people have agreed to it and how many still have to.
export interface TermsCounts {
  version: string
  accepted: number
  pending: number
}

export type TenantSettingWritten = TenantSetting & { warning?: { code: string; keys: string[]; message: string } }
// The features of a tenant (docs/api.md, "Features"): whole things a tenant may or may not have. A route that belongs to
// one answers 403 feature_off while it is off; the app hides what needs it (useFeature).
export type FeatureKey =
  | 'thirdParty.access'
  | 'tokens.access'
  | 'features.tenancy'
  | 'features.passkeys'
  | 'features.adminView'
  | 'features.auditDownload'
  | 'features.tenantAudit'
  | 'features.ownSso'
  | 'features.domains'
  | 'features.idpAdmins'
  | 'features.ownCaptcha'
  | 'features.ownConnections'
  | 'features.ownDaily'
  | 'features.githubConnect'
  | 'features.customRoles'
  | 'features.scim'
  | 'features.feedback'
  | 'features.offline'
  | 'mail.ownSender'
  | 'accounts.multipleEmails'
  | 'features.orgCreation'
// In-app feedback (docs/api.md, "Feedback"): sent by anyone signed in, read by the administrators of where it went.
export type FeedbackTo = 'organisation' | 'site'
export type FeedbackKind = 'problem' | 'idea' | 'question'
export type FeedbackState = 'open' | 'closed'
// POST /api/feedback. `screen` and `language` only with `diagnostics`; the server writes the user agent (and, for the site, the version).
export interface FeedbackInput {
  to: FeedbackTo
  kind: FeedbackKind
  text: string
  page?: string
  diagnostics?: true
  screen?: string
  language?: string
  screenshot?: string
}
// POST /api/feedback/uploads.
export interface FeedbackUpload {
  id: string
  bytes: number
  type: 'image/png' | 'image/jpeg'
}
export interface FeedbackPerson {
  id: string
  username: string
  name: string
}
// One row of the administration's list.
export interface FeedbackItem {
  id: string
  to: FeedbackTo
  kind: FeedbackKind
  state: FeedbackState
  // The first 200 characters of the text.
  excerpt: string
  page: string
  from: FeedbackPerson
  created: string
  hasScreenshot: boolean
  replied: boolean
}
export interface FeedbackDiagnostics {
  // The build's version, stamped on feedback to the site only: an organization's administrators are not told it.
  version?: string
  client?: Client | null
  userAgent: string
  screen?: string
  language?: string
}
export interface FeedbackDetail extends FeedbackItem {
  text: string
  diagnostics: FeedbackDiagnostics | null
  // '' for none.
  reply: string
  closed: { at: string; by: FeedbackPerson } | null
  // The address of the screenshot, or null.
  screenshot: string | null
}
export interface FeedbackList {
  items: FeedbackItem[]
  next: string | null
}
// What GET /api/settings answers: the features as the caller's tenant has them, and the settings a space or a person can
// change.
export interface MySettings {
  features: Record<string, boolean>
  settings: MySetting[]
  // `legal.contact` in effect for the organization the request acts in: an email address or an https page, '' for none.
  contact: string
  // The site's links for the signed-in app, in their order: the content rules, the help center and the link to the apps
  // where they have an address, and the ones that stand in the account menu, at the foot of the sidebar or in About.
  links: SiteLink[]
}
// How far the administrators ask for repositories of people's own (`storage.remotes.scope`): `off` keeps every space in
// one place, `suggest` leaves the choice to each person, `new` and `all` ask for one.
export type OwnLevel = 'off' | 'suggest' | 'new' | 'all'
// What GET /api/settings says of a setting that a space or a person can change.
export interface MySetting {
  key: string
  effective: unknown
  space?: { canChange: boolean; inEffect: boolean; source?: 'site' | 'tenant' }
  person?: { canChange: boolean; inEffect: boolean; source?: 'site' | 'tenant' }
  // storage.assets and storage.mode, and as `choices` sharing.spaceDefault (its `effective` is a GeneralAccess): what a
  // person may ask for when they make a space, and whether a lock leaves no choice.
  allowed?: string[]
  choices?: GeneralChoice[]
  locked?: boolean
  // storage.mode only: the allowed modes that cannot be used now ("tenant" while the organization has no storage target).
  missing?: string[]
}

// --- storage management (docs/api.md, "Storage management") --------------------------------

export type PeopleSort = 'held' | 'bytes' | 'lastActive' | 'created' | 'spaces' | 'deadline'
export interface PeopleParams {
  tenant?: string
  q?: string
  sort?: PeopleSort
  order?: 'asc' | 'desc'
  cursor?: string
  limit?: number
  dormant?: boolean
  remote?: 'none' | 'some'
  deadline?: 'grace' | 'overdue'
  inactiveDays?: number
  disabled?: boolean
  // Keeps those with spaces that still have a last day; their items then have the StorageDue fields.
  missing?: MissingFilter
}
// Who is not done (docs/api.md, "Who is not done").
export type MissingFilter = MissingPart | 'any'
// Why someone is not done, the first that applies. `no_administrator` is an organization's only.
export type StorageDueReason = 'move_failed' | 'never_signed_in' | 'extended' | 'no_administrator' | ''
export interface StorageDue {
  missing: MissingPart[]
  dueSpaces: number
  dueAssets: number
  // The nearest ones.
  deadline: string | null
  assetsDeadline: string | null
  // The prolonged day.
  until: string | null
  reason: StorageDueReason
}
export interface StorageOrganization extends StorageDue {
  tenant: { id: string; slug: string; name: string }
  // The enabled ones.
  administrators: number
}
export interface StorageOrganizationList {
  items: StorageOrganization[]
  next: string
}
export interface StorageOrganizationsParams {
  missing?: MissingFilter
  q?: string
  sort?: 'deadline' | 'name'
  order?: 'asc' | 'desc'
  cursor?: string
  limit?: number
}
// `PUT /api/admin/storage/extension`.
export interface StorageExtensionInput {
  kind: 'user' | 'tenant'
  id: string
  until: string
}
export interface StorageExtension {
  until: string
  // The spaces whose last day it moves, and those that can be written again at once.
  spaces: number
  writable: number
}

// One person and what they hold. `usageBytes` is what counts toward their quota, `heldBytes` what the server keeps for them.
export interface StoragePerson extends Partial<StorageDue> {
  user: { id: string; username: string; name: string; disabled: boolean }
  tenant: string
  created: string
  // Told to a site administrator across the whole site only, as measuredAt is; null for never.
  lastActive?: string | null
  firstWrite?: string | null
  dormant: boolean
  connected: boolean
  spaces: number
  remoteSpaces: number
  evictedSpaces: number
  pinnedSpaces: number
  graceSpaces: number
  overdueSpaces: number
  usageBytes: number
  heldBytes: number
  measuredAt?: string | null
}
export interface StoragePeopleList {
  items: StoragePerson[]
  next: string
}
// A person's item, with the spaces counted for them (never a personal one for a tenant administrator).
export type StoragePersonDetail = StoragePerson & { items: AdminSpace[] }

export type RecycleKind = 'space' | 'user' | 'tenant'
// `ready` is the only state in which an item can be restored or purged; the others are an action in progress.
export type RecycleState = 'ready' | 'moving' | 'restoring' | 'purging'
// An item recycled with a person.
export interface RecycleChild {
  id: string
  space: { id: string; name: string; personal: boolean }
  bytes: number
}
export interface RecycleItem {
  id: string
  kind: RecycleKind
  tenant: string
  // The name of what was deleted, for an item that is neither a space nor a person: an organization that was merged
  // into another (kind `tenant`, with `space` and `user` null).
  name?: string
  space: { id: string; name: string; personal: boolean } | null
  user: { id: string; username: string } | null
  with: RecycleChild[]
  bytes: number
  deletedAt: string
  deletedBy: { id: string; username: string }
  purgeAt: string
  reason: string
  state: RecycleState
  // The job that holds the item (follow it with GET /admin/jobs/{id}); null at rest.
  job: string | null
  // false (with `problems`) while the item is moving, being restored or purged, or when a directory is missing.
  restorable: boolean
  problems: string[]
}
export interface RecycleList {
  items: RecycleItem[]
  next: string
}
// `name` is as it was when the thing was deleted ('' when it was not kept); `reason` is a code (docs/api.md, "What a
// restore leaves out"): `deleted` for a person or group, and for a space `busy`, `owner_required`, `conflict` or `failed`.
export interface RestoreSkipped {
  user?: string
  group?: string
  space?: string
  name: string
  reason: string
}
export interface RestoreResult {
  restored: { item: string; space?: { id: string; name: string }; user?: User; spaces?: string[] }
  // What was left out, by name: a person or a group that is gone, or a space that stayed in the bin.
  skipped: RestoreSkipped[]
  transfers?: { space: string; name: string; to: string; toUsername: string }[]
  left?: { space: string; name: string; role: string }[]
}

export interface SpaceDeletionPreview {
  space: { id: string; name: string }
  pages: number
  bytes: number
  heldBytes: number
  attachments: { inSpace: number | null; repository: boolean }
  members: number
  groups: number
  drafts: number
  // `url` is '' when the space has none.
  remote: { url: string; kept: boolean }
  assetsRemote: { url: string; kept: boolean }
  cache: CacheState
  exportable: boolean
  recycleDays: number
}
export interface PlanSpace {
  id: string
  name: string
  personal?: boolean
}
export interface UserDeletionPlan {
  user: { id: string; username: string }
  recycle: { space: PlanSpace; bytes: number }[]
  // `why`: named (you chose), editor (the earliest editor) or heir (the one asked for).
  transfer: { space: PlanSpace; to: { id: string; username: string }; why: string; credential?: string }[]
  leave: { space: PlanSpace; role: string }[]
  revoke: {
    tokens: number
    grants: number
    passkeys: number
    identities: number
    github: boolean
    sessions: number
    connections: { provider: string; name: string }[]
  }
  groups: number
  needsHeir: PlanSpace[]
  blockers: { reason: 'self' | 'last_admin' | 'last_emergency_account' | string; message?: string }[]
  bytes: number
  recycleDays: number
}
export type ConfirmAction =
  | 'delete_spaces'
  | 'delete_users'
  | 'purge'
  | 'restore'
  | 'evict'
  | 'pin'
  | 'unpin'
  | 'disable_spaces'
  | 'enable_spaces'
  | 'disable_users'
  | 'enable_users'
  | 'export'
  | 'move_storage'
export interface ConfirmRequest {
  // change_capabilities is not a bulk action: switching a feature off that is in use, `key` the feature, `tenant` a
  // site rule's tenant (none: the site's value); its token goes with the setting's change. rebuild_site (no ids, site
  // administrators) is the confirmation of POST /api/admin/storage/site-target/rebuild.
  action: ConfirmAction | 'change_capabilities' | 'domain_join_off' | 'set_emergency' | 'rebuild_site'
  spaces?: string[]
  users?: string[]
  items?: string[]
  heir?: string
  // move_storage: where the spaces move to (`tenant` or `server`).
  mode?: Exclude<StorageMode, 'own'>
  // move_storage: the spaces with attachments on the server move and those stay there; without it they are skipped.
  attachments?: AttachmentsChoice
  transfers?: Record<string, string>
  key?: string
  tenant?: string
  // domain_join_off: the domain whose waiting requests to join are canceled (with tenant).
  domain?: string
  // set_emergency: what the person named in `users` would be (with tenant).
  emergency?: boolean
}
// The line of set_emergency's plan: the person, whether they are an emergency account now and what they would be, and
// what the account and the organization have.
export interface EmergencyPlanLine {
  tenant: string
  user: string
  username: string
  name: string
  emergency: boolean
  current: boolean
  ready: boolean
  count: number
  ssoOnly: boolean
}
// One line of change_capabilities' plan: a tenant that uses the feature, and how much of it.
// One tenant of the preview: its claims of features.domains, or its own sign-in providers of features.ownSso.
export interface CapabilityPlanLine {
  tenant: string
  slug: string
  name: string
  feature: string
  domains?: number
  verified?: number
  // features.domains: the requests to join by a domain that wait (3.6 d5).
  requests?: number
  providers?: number
  // features.ownCaptcha: the organization's own provider in force.
  captcha?: string
  enabled?: number
}
// One line of a confirmation's plan: the preview of a deletion, or what an action does to one thing.
export type ConfirmPlanLine = (
  | SpaceDeletionPreview
  | UserDeletionPlan
  | { space: { id: string; name: string }; action: string }
  | { user: { id: string; username: string }; action: string }
  | { item: string; kind: RecycleKind; name: string; bytes: number; action: string; deletedAt: string }
  | CapabilityPlanLine
  | EmergencyPlanLine
) &
  Record<string, unknown>
export interface ConfirmResult {
  confirm: string
  expires: string
  count: number
  plan: ConfirmPlanLine[]
  bytes: number
  // The people (ids) whose shared spaces have nobody to inherit them, with those spaces.
  needsHeir: { user: string; spaces: PlanSpace[] }[]
  // Why something cannot be done: `user` or `space` is an id; `retryAt` is when a `move_cooldown` ends.
  blockers: { user?: string; space?: string; reason: string; message?: string; retryAt?: string }[]
}
// A background action: one shape for every kind (docs/api.md, "Jobs"). `total` and `done` count the items (the spaces of
// an export), `bytesDone` the bytes written; `subject` is what a recycle job works on; `action` is a bulk job's;
// `expires` is when an export's file goes.
export type JobState = 'queued' | 'running' | 'done' | 'interrupted' | 'failed' | 'cancelled'
export type JobKind =
  | 'bulk'
  | 'export'
  | 'recycle.move'
  | 'recycle.restore'
  | 'recycle.purge'
  | 'audit.purge'
  | 'storage.move'
  | 'storage.rebuild'
  | 'tenant.move'
  | 'tenant.merge'
  | 'remote.connect'
  | 'storage.own'
// What a `remote.connect` and a `storage.move` job are doing, in the order of the steps.
export type ConnectStep = 'check' | 'history' | 'upload' | 'confirm' | 'switch'
export type MoveStep = 'history' | 'create' | 'attachments' | 'upload' | 'switch' | 'verify'
export interface Job {
  id: string
  kind: JobKind
  subject: string
  action?: ConfirmAction
  state: JobState
  total: number
  done: number
  bytesTotal: number
  bytesDone: number
  // `path` and `bytes`: the file of the item it failed for, when it was one.
  failed: { id: string; error: string; code?: string; path?: string; bytes?: number }[]
  error: string
  // A `storage.rebuild` job's, once it has made what it made.
  result?: SiteRebuildResult
  created: string
  updated: string
  expires: string | null
  madeBy: { id: string; username: string }
  // Of a connection and of a move: the step it is at. When its last run began, and, while it waits for a time, when it
  // goes on.
  step?: ConnectStep | MoveStep
  started?: string
  notBefore?: string
  // Of a connection or a move that failed: why. Of a connection, whether it can be tried again as it is.
  code?: ErrorCode
  retryable?: boolean
  // Of a connection that failed: it can be tried again without the earlier versions.
  startAgain?: boolean
  // Of a connection, for those who manage the space's remote: the repository it is for. Never with a password or token.
  address?: string
  branch?: string
  // In the list only: the name of the space it works on, and, across organizations, whose job it is.
  subjectName?: string
  tenant?: { id: string; name: string }
}
// What connecting answers: the remote when it was done within a few seconds, else the job that goes on with it.
export type ConnectAnswer = Remote | { job: Job }
// The latest move of a space; `retryAt` is when it may be moved again, while an earlier move holds that back.
export interface SpaceMove {
  job: Job
  retryAt?: string
}
export interface JobList {
  items: Job[]
  next: string
}
export interface JobsParams {
  kind?: JobKind
  // `trouble`: failed, or done with items that failed.
  state?: JobState | 'trouble'
  tenant?: string
  cursor?: string
  limit?: number
}
export type ExportState = 'queued' | 'running' | 'ready' | 'failed'
// One line of an export's warnings: `code` says why ("" when only the line says it), `space` the space (an export of
// several), `path` the attachment, `count` how many more there are (`more`).
export interface ExportLack {
  code: string
  space?: string
  path?: string
  count?: number
}
export interface ExportRec {
  id: string
  tenant: string
  madeBy: { id: string; username: string }
  // `space` for a live space, `item` for one in the recycle bin; `name` as it was, `spaceId` the space either way and
  // `open` whether it exists now and the caller may open it.
  spaces: { space?: string; item?: string; name: string; spaceId: string; open: boolean }[]
  history: boolean
  state: ExportState
  // Why it failed, in English, and the code the web has a text for (exportErrorText).
  error?: string
  errorCode?: string
  // What it could not include, a line each (of many, the first), and how many attachments are missing.
  warnings: string[]
  // The same line for line, for the web to say in the language of the page (exportLackText).
  lacks?: ExportLack[]
  missing: number
  bytes: number
  created: string
  expires: string
  // The job's progress: the spaces made into the zip so far, and the bytes written. Site administrators only: for
  // anyone else they are 0, and so is `detail` absent (the page shows the state alone).
  total: number
  done: number
  bytesDone: number
  // How a queued or running export goes, for a site administrator only (absent otherwise).
  detail?: ExportDetail
}
// `started` and `progressed` (when it last wrote progress) are "" while queued. `paused` is "disk" (the data disk is
// below its reserve: nothing is written) or "load" (the server is busier than its processors: it works slower), else "".
// `waiting` is there while queued: how many exports are ahead, and whether the disk holds the queue.
export interface ExportDetail {
  started: string
  progressed: string
  attempt: number
  paused: '' | 'disk' | 'load'
  waiting?: { ahead: number; paused: '' | 'disk' }
}
export interface ExportList {
  items: ExportRec[]
  next: string
}
export interface ExportRequest {
  spaces?: string[]
  items?: string[]
  user?: string | null
  history?: boolean
}
// What starting a view answers (docs/api.md, "Viewing a space").
export interface SpaceView {
  space: string
  until: string
}

// --- the users list, paged by the server, and a person's page (3.10) ---
export type UserSort = 'created' | 'name' | 'lastActive'
export interface UsersParams {
  q?: string
  limit?: number
  cursor?: string
  sort?: UserSort
  order?: 'asc' | 'desc'
  role?: 'member' | 'viewer' | 'admin' | 'site'
  state?: 'enabled' | 'disabled'
  inactiveDays?: number
  activeDays?: number
  tenant?: string
}
export interface UserTenant {
  id: string
  slug: string
  name: string
  role: Role
  state: 'active' | 'suspended'
  // The organization's logo (docs/api.md, "An organization's logo"); absent when it has none.
  logo?: { url: string } | null
  // What the organization asks of this session before it is entered (docs/api.md, "Security rules per
  // organization"); absent when the session may act there.
  verify?: TenantVerify
  // The host name[:port] the organization is served at; absent when it has none of its own.
  host?: string
}
// The code a request into the organization answers with until the session has proved itself, the ways to do that in
// this session (none: the organization is disabled, or only a new sign-in will do), and, for its single sign-on,
// where it starts and the provider's name.
export type TenantGateCode =
  | 'tenant_sso_required'
  | 'passkey_required'
  | 'session_expired_for_tenant'
  | 'tenant_disabled'
  // The session holds the organization's emergency proof: its administration is open, the rest is not.
  | 'emergency_scope'
export interface TenantVerify {
  code: TenantGateCode
  methods: ('sso' | 'passkey')[]
  start?: string
  provider?: string
  // The person is an emergency account of the organization and may ask for emergency entry (a session signed in with
  // their password).
  emergency?: boolean
  // The person is an emergency account of the organization, but this session was not signed in with their password
  // (a passkey, a social or another single sign-on): emergency entry needs a sign-in with it. Never with emergency.
  emergencyPassword?: boolean
  // With emergency_scope: when the emergency proof ends (it does not slide).
  until?: string
}
export interface UsersPage {
  users: User[]
  next: string
}
// One person's place in one organization (3.7): what the organization's administrators manage. The organization never
// holds the account itself, so a row carries the name and address a members list shows and nothing else of it.
export type MemberState = 'active' | 'suspended'
export interface OrgMember {
  userId: string
  username: string
  name: string
  email: string
  role: Role
  // How they came in: invite, open, domain, request, sso, created or admin.
  via: string
  // A suspended membership keeps the row and shuts the person out of the organization; their account is untouched.
  state: MemberState
  emergency: boolean
  // An active administrator with a password and a passkey: one who can be an emergency account.
  ready: boolean
  joined: string
  // The account is disabled (the site's act; the organization sees it and cannot change it).
  disabled: boolean
  you: boolean
}
export interface OrgMembersPage {
  members: OrgMember[]
  next: string
  // The organization requires single sign-on (in effect) and has no ready emergency account.
  emergencyWarning?: boolean
}
export interface OrgMembersParams {
  q?: string
  role?: Role
  state?: MemberState
  sort?: 'joined' | 'name'
  limit?: number
  cursor?: string
}
// What the server knows of a client (docs/api.md, "Client information"): "" for what is not known.
export interface Client {
  // web, desktop, ios or android.
  platform: string
  os: string
  // For a browser only.
  browser: string
  // The app's version.
  version: string
  // The interface build.
  build: string
}
// One sign-in of the person, as their own list has it.
export interface AccountSession {
  id: string
  client: Client | null
  userAgent: string
  method: string
  created: string
  lastUsed: string
  current: boolean
}
// GET /api/admin/usage/clients (docs/api.md, "Usage overview"): counts only.
export type UsagePeriod = 'today' | 'days7' | 'days30'
export interface UsagePair {
  people: number
  devices: number
}
export interface UsageTotals extends UsagePair {
  appPeople: number
  browserPeople: number
}
export interface UsageDay extends UsagePair {
  day: string
  appDevices: number
  browserDevices: number
}
export interface UsageClient {
  // "desktop.windows", "ios", "web.chrome", "unknown".
  client: string
  now: UsagePair
  // Null where there is no count for the time before.
  before: UsagePair | null
  // The people of each of the last 30 days, the oldest first.
  days: number[]
  firstSeen: string
}
export interface UsageVersion extends UsageClient {
  // "unknown" where the app did not send one, "other" for those over the day's limit.
  version: string
  state: 'new' | 'leaving' | ''
}
export type UsageOverview =
  | { enabled: false }
  | {
      enabled: true
      // The first day with a count; null while there is none.
      since: string | null
      day: string
      period: UsagePeriod
      total: { now: UsageTotals; before: UsageTotals | null }
      // 30 days, the oldest first.
      series: UsageDay[]
      clients: UsageClient[]
      versions: UsageVersion[]
    }
// GET /api/admin/usage/versions (docs/api.md, "Usage overview"): who was on which version of one app platform, day by day.
export type UsageVersions =
  | { enabled: false }
  | {
      enabled: true
      // "desktop.windows", "ios"; "" while no app was ever used.
      client: string
      today: string
      from: string
      to: string
      // The first day that is kept, null while there is none.
      since: string | null
      // The app platforms and the people on each now, most first.
      clients: { client: string; people: number; devices: number }[]
      // Every version of the platform, newest first. `rank` 1 is the newest, equal versions share one; null where it
      // cannot be compared.
      versions: { version: string; rank: number | null }[]
      // Each day of the range, the oldest first; the numbers are aligned with `versions`, and empty on a day that was not
      // counted.
      days: UsageVersionDay[]
    }
export interface UsageVersionDay {
  day: string
  counted: boolean
  people: number[]
  devices: number[]
}
// One sign-in of a person, for a site administrator. `method` is password, passkey, invite, registration, setup or sso:<slug>.
export interface PersonSession {
  id: string
  client?: Client | null
  userAgent: string
  method: string
  created: string
  lastUsed: string
  held?: boolean
  // The session of this very request: the signed-in administrator's own.
  current?: boolean
}
// What a provider's test sign-in found (read once).
export interface ProviderTestResult {
  subject: string
  email: string
  emailTrusted: boolean
  name: string
  // The paths of a plain OAuth 2.0 provider that found nothing in the userinfo answer ([] for any other kind).
  unresolved: string[]
  // The groups the provider sent where it names them (GitHub: organizations and teams, by id, with their names).
  groups?: { value: string; label: string }[]
  at: string
}
export interface PersonMemberships {
  spaces: { id: string; name: string; role: string; personal: boolean }[]
  groups: { id: string; name: string; source: string }[]
}

// --- the notification center and the person's preferences (docs/api.md, "Notifications", "Preferences") ---

// The registry of kinds (store.NotifyKinds; i18n/notify.test.ts keeps this list equal to the server's, and every kind
// with its texts). `problems` is derived (read from the index, not a row); `mention` is reserved: nothing makes it yet.
export const NOTIFY_KINDS = [
  'problems',
  'invite',
  'mention',
  'sync',
  'todo',
  'space_taken_over',
  'space_transferred',
  'space_refetched',
  'account_changed',
  'password_set',
  'email_released',
  'viewed_as',
  'link_reauth',
  'domain_lapsed',
  'join_requested',
  'join_approved',
  'emergency_signin',
  'emergency_unready',
  'emergency_action',
  'quota_near',
  'quota_over',
  'attachments_auto_removed',
  'publishing_taken_down',
  'publishing_failed',
  'publishing_withheld',
  'pages_left_on_github',
  'space_moved_tenant',
  'tenant_merged',
  'feedback_received',
  'feedback_reply',
  'export_ready',
  'export_failed',
  'report_received',
  'report_closed',
  'moderation_notice',
  'announcement',
  'page_shared',
  'offline_copy_removal',
  'account_deletion_canceled',
  'app_disconnected',
  'storage_due',
  'storage_moved',
] as const
export type NotifyKind = (typeof NOTIFY_KINDS)[number]

export interface NotificationItem {
  // `problems:<space id>` for a derived one.
  id: string
  // A kind this client does not know is shown as a plain notice, so the type stays open.
  kind: string
  // What it is about: a space id.
  ref: string
  payload: Record<string, unknown>
  // When it happened; null for a derived one, which is a state that holds now.
  at: string | null
  read: boolean
  derived?: boolean
}

// --- push (docs/api.md, "Push") ---

// What a person turns on or off, in the order the settings list them (client/push).
export const PUSH_GROUPS = ['shares', 'reminders', 'account', 'announcements', 'results'] as const
export type PushGroup = (typeof PUSH_GROUPS)[number]
// The services that carry a notice: Apple's, Apple's for apps built for testing, Google's, and those of browsers.
export type PushKind = 'apns' | 'apns_sandbox' | 'fcm' | 'webpush'

export interface PushPrefs {
  groups: Record<PushGroup, boolean>
  // Notices name who and what. Off: only the sentence of the group.
  details: boolean
  // What this server can send through now.
  kinds: PushKind[]
}
export interface PushPrefsPatch {
  groups?: Partial<Record<PushGroup, boolean>>
  details?: boolean
}
// What `PushSubscription.toJSON()` gives, without `expirationTime`.
export interface WebPushSubscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

export interface ApnsService {
  keyId: string
  teamId: string
  // The app's bundle id.
  topic: string
  setAt: string
}
export interface FcmService {
  projectId: string
  clientEmail: string
  setAt: string
}
// No key is ever answered. Null: not set up.
export interface PushServices {
  apns: ApnsService | null
  apns_sandbox: ApnsService | null
  fcm: FcmService | null
  // Browsers need nothing from anybody: the server makes its key itself.
  webpush: { key: string }
  devices: Record<PushKind, number>
  // The addresses that urgent announcements did not reach in time, since the server started.
  missed: number
}
// `key`: the text of Apple's .p8 file; without it the stored key stays.
export interface ApnsInput {
  key?: string
  keyId: string
  teamId: string
  topic: string
}
// A service that is left out stays as it is; null removes it.
export interface PushServicesInput {
  apns?: ApnsInput | null
  apns_sandbox?: ApnsInput | null
  // `account`: the text of Google's service account file.
  fcm?: { account: string } | null
}
export interface PushTestResult {
  kind: PushKind
  // The name of the device or browser.
  device: string
  ok: boolean
  // What the service answered, 0 when it was not reached, and its own word for why.
  status: number
  reason: string
}
export interface NotificationList {
  items: NotificationItem[]
  next: string
  // Counted up to 100.
  unread: number
  // How many more spaces have problems than the list names (at most 50 are); absent when none.
  moreProblems?: number
}
export interface NotificationsParams {
  kind?: string
  unread?: boolean
  cursor?: string
  limit?: number
}
export interface PrefsAnswer {
  // false: the person has no personal space to keep them in, so this browser does.
  personal: boolean
  prefs: Record<string, unknown>
}

// --- secrets (write-only: the API says whether one is set and when it changed, never its value) ---
export interface SecretMeta {
  name: string
  set: boolean
  updatedAt?: string
}

// An email domain a tenant claimed (3.6 d2, docs/api.md "Email domains and the SSO entry"). `domain` is the key (IDNA,
// punycode, lower case), `display` the same as people read it. `code` and `records` come only with the answer that
// made the code: it is kept as a hash, so it is shown that once. `missing` is verified, but the daily recheck has not
// found the record since `missingSince`; `lapsed` the recheck canceled it.
export type DomainState = 'unverified' | 'verified' | 'missing' | 'lapsed'
export type DomainCheckResult = 'found' | 'missing' | 'wrong_value' | 'dns_error'
export interface DomainCheck {
  at: string
  by: 'manual' | 'daily'
  result: DomainCheckResult
  via: '' | 'txt' | 'cname'
  seen: string[]
  error: string
}
export interface DomainRecords {
  txt: { name: string; value: string }
  cname: { name: string; target: string } | null
}
export interface TenantDomain {
  domain: string
  display: string
  // A label mixes scripts (a Cyrillic а in a Latin name): a lookalike to warn of, not a refusal.
  mixedScript: boolean
  state: DomainState
  verifiedAt: string | null
  missingSince: string | null
  lapsedAt: string | null
  checkedAt: string | null
  nextCheckAt: string | null
  codeExpires: string | null
  codeExpired: boolean
  lastCheck: DomainCheck | null
  nextCheckAllowedAt: string | null
  restrictOrgs: boolean
  // The provider sign-in is routed to (3.6 d3), and how people of the domain join the organization at sign-up (d5).
  provider: string | null
  join: DomainJoinMode
  recordName: string
  code: string | null
  records: DomainRecords | null
  created: string
  // The claim's tenant, in the site's list only.
  tenant?: { id: string; slug: string; name: string }
}
export interface TenantDomainList {
  domains: TenantDomain[]
  siteHost: string
}

// An organization's own addresses (docs/api.md, "An organization's own address"). A host is `unverified` until its TXT
// record is found, `verified`, or `missing` when the daily recheck has not found the record since `missingSince`.
export type HostState = 'unverified' | 'verified' | 'missing'
export interface HostCheck {
  at: string
  by: 'manual' | 'daily'
  result: DomainCheckResult
  via: string
  seen: string[]
  error: string
}
export interface TenantHost {
  host: string
  display: string
  state: HostState
  verifiedAt: string | null
  missingSince: string | null
  checkedAt: string | null
  nextCheckAt: string | null
  codeExpires: string | null
  codeExpired: boolean
  lastCheck: HostCheck | null
  nextCheckAllowedAt: string | null
  recordName: string
  // Given only in the answer that added the host: shown once.
  code: string | null
  records: { txt: { name: string; value: string } } | null
  created: string
  // Where the organization is served at it, when it is verified.
  url: string | null
}
// An organization's SCIM provisioning (docs/api.md, "Identity additions", "SCIM 2.0"): the tokens of its identity
// provider's client. The secret is in the answer that makes a token and in no other.
export interface ScimToken {
  id: string
  name: string
  prefix: string
  createdBy: string
  created: string
  lastUsed: string | null
}
export interface ScimState {
  enabled: boolean
  endpoint: string
  tokens: ScimToken[]
  max: number
  lastSync: string | null
}
export interface CreatedScimToken extends ScimToken {
  token: string
}
export interface TenantHostList {
  hosts: TenantHost[]
  // The address the site gives every organization (`acme.notes.example.com`), null when it gives none.
  slugHost: string | null
  // The site's own wildcard base, and the host a CNAME points at (null when the server does not say).
  base: string | null
  serverHost: string | null
  max: number
}

// Joining an organization by email domain at sign-up (3.6 d5, docs/api.md "Joining an organization"): per verified
// domain, off, auto (the confirmed address makes an account in the organization) or request (an administrator approves).
export type DomainJoinMode = 'off' | 'auto' | 'request'
export type JoinRequestState = 'pending' | 'approved' | 'denied' | 'withdrawn' | 'expired' | 'cancelled'
// A request as the organization's administrators list it. `user` is the account an approval made.
export interface JoinRequest {
  id: string
  // "" while there is no account.
  username: string
  name: string
  email: string
  domain: string
  state: JoinRequestState
  created: string
  expires: string
  decidedAt: string | null
  decidedBy: { id: string; name: string } | null
  user: string | null
}
export interface JoinRequestList {
  items: JoinRequest[]
  next: string | null
}
// A request as the person who made it sees it (the waiting page).
export interface JoinStatus {
  state: JoinRequestState
  tenant: { slug: string; name: string }
  email: string
  created: string
  expires: string
  decidedAt: string | null
}
// One line of domain_join_off's plan: the requests that wait on the domain, which turning its join off or removing it
// cancels.
export interface JoinOffPlanLine {
  tenant: string
  domain: string
  requests: number
}

// --- the administration's home (GET /api/admin/dashboard, docs/api.md "The administration's home") ---

export type DashboardKind =
  | 'syncFailed'
  | 'remoteOffline'
  | 'contentSetAside'
  | 'pastDeadline'
  | 'mailNotSent'
  | 'certificateExpiring'
  | 'repoProviderFailing'
  | 'tokenExpiring'
  | 'domainTrouble'
  | 'jobsFailed'
  | 'tenantsOver'
  | 'orgOver'
  | 'joinRequests'

export interface DashboardRef {
  id: string
  name: string
  // Across the site: the tenant the thing is in.
  tenant?: { id: string; name: string }
  detail?: string
  at?: string
}
export interface DashboardItem {
  kind: DashboardKind
  // Stops at 100 for a list (`more` says it was cut there): shown as "99+".
  count: number
  more: boolean
  sample: DashboardRef[]
}
export type MeterState = 'ok' | 'near' | 'over'
export interface DashboardLimit {
  key: string
  used: number
  limit: number | null
  state: MeterState
}
export interface DashboardPerson {
  user: { id: string; username: string; name: string }
  tenant: string
  over: string[]
  near: string[]
}
// A day without a row is null, never 0.
export type DashboardSeries = (number | null)[]
export interface DashboardCapacity {
  limits: DashboardLimit[]
  pinned?: { used: number | null; limit: number }
  people?: { count: number; more: boolean; sample: DashboardPerson[] }
  series?: { days: string[]; bytes: DashboardSeries; spaces: DashboardSeries; people: DashboardSeries }
  projection: { key: string; reachOn: string; basisDays: number } | null
  measuredAt: string | null
  diskFreeBytes?: number
}
export interface DashboardActivity {
  days: string[]
  activePeople: DashboardSeries
  edits: DashboardSeries
  apiRequests7d: number
  mcpRequests7d: number
}
export interface DashboardSensitive {
  items: {
    id: string
    at: string
    kind: string
    category: string
    capacity: string | null
    actor: string | null
    username: string
  }[]
  more: boolean
}
export interface DashboardServer {
  version: string
  build: { commit: string; time: string; timeKind: string; modified: boolean }
  database: string
  startedAt: string
  uptimeSeconds: number
  openSpaces: number
  memory: { used: number; budget: number }
  restores: { running: number; waiting: number }
  rebuilds: { running: number; waiting: number; slots: number }
  diskFreeBytes?: number
}
export interface Dashboard {
  scope: 'site' | 'tenant'
  tenant?: { id: string; name: string }
  at: string
  attention: { checked: DashboardKind[]; items: DashboardItem[] }
  capacity?: DashboardCapacity
  activity?: DashboardActivity
  sensitive?: DashboardSensitive
  server?: DashboardServer
}

// Moving spaces and organizations (docs/api.md, "Moving spaces and organizations").
// What a dry run of a space's move to another organization (or to the personal homes, `personal`) says.
export interface MoveSide {
  id: string
  name: string
  personal?: boolean
}
// Where the attachments of a space are, and how many (null: nobody has counted them).
export interface AttachmentsAt {
  place: StorageAssets
  files: number | null
  bytes: number | null
}
export interface SpaceMovePlan {
  dryRun: true
  space: { id: string; name: string }
  from: MoveSide
  to: MoveSide
  // Those who lose their place; cut at 200 (`removedCount` is the whole).
  removed: { id: string; username: string; name: string; role: string }[]
  removedCount: number
  keptCount: number
  groups: { id: string; name: string; role: string }[]
  groupCount: number
  // No owner of the space stays: one must be named.
  ownerRequired: boolean
  storage: { move: boolean; from: string; to: string; blocked: boolean; bytes: number }
  // `blocked`: the organization does not allow that place, or could not read them there. Absent from a server that does
  // not say.
  attachments?: AttachmentsAt & { blocked: boolean }
  quota: { ok: true } | { ok: false; quota: string; scope: string; limit: number; used: number }
  publishing: { off: boolean; site: boolean; githubPages: boolean }
  // The general access the move ends (`members`: there is nothing to end). Absent from a server that does not say.
  general?: GeneralAccess
}
export interface SpaceMoveRequest {
  // An organization's id, or `personal`.
  tenant: string
  owner?: string
}
// What a dry run of merging an organization into another says.
export interface TenantMergePlan {
  dryRun: true
  source: { id: string; name: string }
  target: { id: string; name: string }
  members: { total: number; alsoInTarget: number; raised: number }
  groups: { total: number; renamed: number }
  // `open`: for how many of them the merge ends a stored general access. Absent from a server that does not say.
  spaces: { total: number; bytes: number; pages: number; open?: number }
  invitations: number
  requests: number
  quota: { ok: true } | { ok: false; quota: string; scope: string; limit: number; used: number }
  // The first 200 spaces that keep the merge from being made, and how many there are. Absent from a server
  // that does not say.
  blockers?: (AttachmentsAt & { space: string; name: string; reason: string; message: string })[]
  blockerCount?: number
  notCarried: {
    settings: string[]
    providers: { id: string; name: string }[]
    domains: string[]
    hosts: string[]
    roles: number
    storageTargets: number
  }
}

// The drop area (docs/api.md, "Drop area"): a person's own place for a text, a link or a file to take to another device.
export type DropKind = 'text' | 'link' | 'file'
export interface DropItem {
  id: string
  kind: DropKind
  text?: string
  url?: string
  title?: string
  // A file's name to show, and the type of its first bytes.
  name?: string
  type?: string
  // What the item takes of the person's room.
  bytes: number
  pinned: boolean
  // When it is deleted (null for never, and always while pinned).
  expires: string | null
  created: string
  // The sender's own name for it, when it gave one.
  key?: string
}
export interface DropUsage {
  bytes: number
  items: number
  maxBytes: number
  maxFileBytes: number
  maxItems: number
}
// GET /api/drop: a page, pinned first and then newest first.
export interface DropList {
  items: DropItem[]
  next: string | null
  usage: DropUsage
  expiryDays: DropExpiryDays
}
export type DropExpiryDays = 0 | 1 | 7 | 30
// POST /api/drop: a text or a link.
// `key` (1 to 80 of a-z, 0-9, -) names what is sent: sent again, the item that is there is answered and nothing added.
export type DropInput = ({ kind: 'text'; text: string } | { kind: 'link'; url: string; title?: string }) & {
  key?: string
}
// POST /api/drop/{id}/inbox.
export interface DropMoved {
  space: string
  page: string
  removed: boolean
}
// One event of GET /api/drop/events: what changed and the item's id and kind, never its content.
export interface DropEvent {
  id: string
  kind: DropKind
}

// The welcome pages (docs/api.md, "Welcome pages"): the template in effect for the console's scope, measured against
// the caps. `own` is this layer's value ("" for none); `follows` says the layer holds no value of its own (an organization
// that follows the site's template; always false in the site's console); `effective` is what a new person of the scope gets.
export type WelcomeState = 'ok' | 'missing' | 'too_large' | 'disabled' | 'not_allowed' | 'evicted' | 'archived'
export interface WelcomeTemplate {
  id: string
  name: string
  state: WelcomeState
  pages: number
  bytes: number
  // The organization the space belongs to, in the site's console only; null for a space of the site's own scope, and
  // always null in an organization's console (which never shows another organization).
  tenant: { id: string; name: string } | null
  // The template's language folders (docs/api.md, "Welcome pages"), each with its pages; [] when it is copied whole.
  languages?: { tag: string; pages: number }[]
  // The pages of a per-language template that no one is given.
  outside?: number
  // Whether the space is the one the server made from its built-in welcome pages.
  builtin?: boolean
}
// POST /api/admin/welcome/builtin: 201 when the space was made, 200 when the one made before is used again.
export interface WelcomeBuiltin {
  space: { id: string; name: string }
  created: boolean
  welcome: WelcomeStatus
}
export interface WelcomeStatus {
  own: string
  follows: boolean
  effective: { space: string; source: 'site' | 'tenant' | 'none' }
  locked: boolean
  template: WelcomeTemplate | null
  caps: { pages: number; bytes: number }
}

// Exports and downloads (docs/api.md, "Exports and downloads"): what is exported, in which format, and what the plan call
// says of it before anything is sent.
export type ExportFormat = 'md' | 'html' | 'site'
export type ExportScope = { page: string } | { folder: string }
export interface ExportPlan {
  // `stream`: the download is sent now; `job`: it is too large for that.
  mode: 'stream' | 'job'
  files: number
  bytes: number
  // The media type of the download: text/markdown, text/html or application/zip.
  type: string
  // How many days the file is kept once made (`job` only): the value of the organization the space is in. Absent from a
  // server that does not say.
  days?: number
}

// An export made in the background, kept to download (docs/api.md, "Large exports as jobs"). `error` says why a failed one
// failed; `finished` is absent until it ended; `open` says whether the person can still read the space.
export type MyExportState = 'queued' | 'running' | 'ready' | 'failed' | 'expired'
// `kind` is `space` (an export of a space) or `account` (the person's account data, which has no space: `space.id` is
// empty and `format` is `account`).
export interface MyExport {
  id: string
  state: MyExportState
  kind: 'space' | 'account'
  space: { id: string; name: string; open: boolean }
  folder: string
  format: 'md' | 'site' | 'account'
  bytes: number
  created: string
  finished?: string
  expires: string
  error: string
  // These as ExportRec's.
  errorCode?: string
  warnings: string[]
  lacks?: ExportLack[]
  missing: number
}
// What a person may have, and what they use now.
export interface MyExportLimits {
  active: number
  kept: number
  bytes: number
  usedBytes: number
  // How many ready exports the person keeps, those the administration made for them included.
  usedKept: number
  // When the person may ask for their account data again because of the day's limit (RFC 3339), "" when they may now.
  accountNextAllowed: string
}
export interface MyExportList {
  items: MyExport[]
  limits: MyExportLimits
}

// A person's deletion of their own account (docs/api.md, "Deleting your own account"); the hooks are in accountDeletion.ts.
export type DeletionBlockerReason = 'last_admin' | 'last_org_admin' | 'needs_heir'

export interface DeletionBlocker {
  reason: DeletionBlockerReason | (string & {})
  message: string
  // last_org_admin: the organizations left with nobody to manage them.
  tenants?: { id: string; slug: string; name: string }[]
  // needs_heir: the shared spaces nobody can take over.
  spaces?: { id: string; name: string }[]
}

export interface DeletionSpace {
  id: string
  name: string
  personal?: boolean
}

export interface AccountDeletionPlan {
  graceDays: number
  delete: { space: DeletionSpace; bytes: number }[]
  transfer: { space: DeletionSpace; to: { id: string; username: string } }[]
  leave: { space: DeletionSpace; role: string }[]
  revoke: {
    tokens: number
    grants: number
    passkeys: number
    identities: number
    sessions: number
    connections: { provider: string; name: string }[]
  }
  groups: number
  bytes: number
  blockers: DeletionBlocker[]
}

export type DeletionMode = 'scheduled' | 'now'

export interface AccountDeletionAnswer {
  deletion: { mode: DeletionMode; due: string }
}

// --- To-dos with reminders (docs/api.md, "To-dos") ---

// `lost`: the person can no longer read the space (the row has no space, page or page title); `gone`: the page was deleted.
export type TodoAccess = 'ok' | 'lost' | 'gone'
export type RepeatUnit = 'day' | 'week' | 'month' | 'year'
// How a to-do comes again (docs/api.md, "Repeats").
export interface TodoRepeatRule {
  // These two are read only where `passed` puts an earlier state back.
  from?: string
  // The time of the rule that the to-do was given another one for, by the same clock: the rule goes on after it. Missing
  // where the to-do is at its own time.
  moved?: string
  unit: RepeatUnit
  every: number
  // For weeks alone: 1 is Monday, 7 Sunday, in order.
  days?: number[]
  // The last day it may come on.
  until: string | null
}
export interface TodoRepeat extends TodoRepeatRule {
  // The first time, as the clock of the to-do's zone reads it: "2026-12-22T09:00".
  from: string
}
export interface Todo {
  id: string
  // The person's own text; '' on a to-do made from a page (the page's title is shown then).
  title: string
  // Null on a to-do with no page, and on a lost one.
  space: { id: string; name: string } | null
  page: string | null
  pageTitle: string | null
  access: TodoAccess
  // RFC 3339 with an offset; null for a to-do with no time.
  remindAt: string | null
  // The IANA zone the time was chosen in.
  tz: string
  email: boolean
  // `todos.email` in effect for the space's organization; when false the choice is kept and nothing is sent.
  emailAllowed: boolean
  // Who turned email off, present when `emailAllowed` is false: the site (off or locked there) or the organization.
  emailOffBy?: TodoEmailOffBy
  repeat: TodoRepeat | null
  done: string | null
  firedAt: string | null
  late: boolean
  rev: number
  created: string
  updated: string
}
export type TodoState = 'open' | 'done'
export type TodoEmailOffBy = 'site' | 'organization'
export interface TodoList {
  items: Todo[]
  next: string | null
  // The server's time just before the list was read, in milliseconds. Missing only in a list of the device's own that was
  // never read.
  asOf?: string
  // `todos.email` in effect for the site: what a to-do with no page is judged by. Missing only in a list of the device's own
  // that the server never told it for.
  emailAllowed?: boolean
  emailOffBy?: TodoEmailOffBy
  // Never the server's: the list is an app's own, without a connection (lib/keptTodos). `all`: no other is known of.
  here?: { all: boolean }
}
export interface TodoPageAnswer {
  todo: Todo | null
  // `todos.email` in effect for the page's organization, also when the page has no to-do yet. Missing as in
  // `TodoList`.
  emailAllowed?: boolean
  emailOffBy?: TodoEmailOffBy
}
export interface TodoCreate {
  // Of the server's own form (lib/todoOutbox). Sent again with it, it is the same to-do.
  id?: string
  title: string
  remindAt?: string
  tz?: string
  repeat?: TodoRepeatRule
  // The time is known to have passed: it is put back, and does not fire.
  passed?: true
  email?: boolean
  done?: true
}
export interface TodoChange {
  title?: string
  remindAt?: string | null
  tz?: string
  repeat?: TodoRepeatRule | null
  passed?: true
  email?: boolean
  done?: boolean
  rev?: number
}
export interface TodoPut {
  remindAt?: string
  tz?: string
  repeat?: TodoRepeatRule | null
  passed?: true
  email?: boolean
  title?: string
  done?: boolean
  rev?: number
}

// --- Reports and content rules (docs/api.md, "Reports and content rules") ---

// Who handles a report, or did something to a space: an organization's administrators or the site's.
export type HandledBy = 'organisation' | 'site'
export const REPORT_KINDS = ['public_page', 'publisher', 'page', 'space', 'person'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]
// In the order the dialog lists them. `other` needs a text; `child_safety` always goes to the site's administrators.
export const REPORT_CATEGORIES = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'child_safety',
  'violence',
  'privacy',
  'copyright',
  'other',
] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]
export const REPORT_TEXT_MAX = 2000
export const REPORT_NOTE_MAX = 1000
export const REPORTS_CLOSED_AT_ONCE = 50

export type ReportTarget =
  // The public address, as a path: `/p/{space}/{page}`, or `/p/{space}/`.
  | { kind: 'public_page' | 'publisher'; url: string }
  | { kind: 'page'; space: string; page: string }
  | { kind: 'space'; space: string }
  // `space` is the space the person was met in, which says whose administrators handle it.
  | { kind: 'person'; user: string; space?: string }
export interface ReportInput {
  // Without it the organization's administrators where it has one; `site` asks for the site's.
  to?: HandledBy
  target: ReportTarget
  category: ReportCategory
  text?: string
}
// `to` is who it went to, which may be the site although the organization was asked for.
export interface ReportSent {
  to: HandledBy
  respondHours: number
  // The person reported this version before, and it was closed without action: nothing was opened.
  reviewed?: true
}

export type ReportState = 'open' | 'closed'
export interface ReportPerson {
  id: string
  username: string
  name: string
}
// What a handler can do when closing. An empty list of actions is "no action".
export const REPORT_ACTIONS = [
  'warn',
  'unpublish_space',
  'disable_space',
  'suspend_member',
  'clear_profile',
  'disable_account',
] as const
export type ReportAction = (typeof REPORT_ACTIONS)[number]
// The actions about a person: closing with one needs `person` unless the report is of a person.
export const PERSON_ACTIONS: readonly ReportAction[] = ['suspend_member', 'clear_profile', 'disable_account']

export interface ReportOutcome {
  // Empty for "no action".
  actions: ReportAction[]
  note: string
  at: string
  // Null once the account is purged.
  by: ReportPerson | null
  overturned: { at: string; note: string } | null
}
export interface ReportItem {
  id: string
  to: HandledBy
  kind: ReportKind
  state: ReportState
  // The first report's; `child_safety` when any says so.
  category: ReportCategory
  // Every report of it, those without a text of their own included.
  count: number
  title: string
  // The public address, as a path, for `public_page` and `publisher`; '' otherwise.
  url: string
  // `name` is '' for a public page and its publisher: the space's own name is not public.
  space: { id: string; name: string } | null
  // The person reported, or the one the handler chose when closing.
  person: ReportPerson | null
  // The organization the thing belongs to; null for the personal home.
  organization: { id: string; name: string } | null
  created: string
  last: string
  // An open report past `due` is overdue; a `child_safety` one is due at once.
  due: string
  held: boolean
  outcome: ReportOutcome | null
}
export interface ReportList {
  items: ReportItem[]
  next: string | null
  // How many open reports are past their time, whatever `state` was asked for; at most 100, which stands for "100 or more".
  overdue: number
}
export interface ReportEntry {
  // Null for a purged account, and for the word filter's entry.
  user: ReportPerson | null
  category: ReportCategory
  // The word filter's entry: `text` is the words that matched, one a line.
  filter: boolean
  text: string
  created: string
}
export interface ReportCopyFile {
  name: string
  type: string
  bytes: number
  // False for a file that is only listed (another type, or past the limits): it has no address.
  kept: boolean
}
export interface ReportCopy {
  n: number
  // html: the public page as it was served; markdown: the page's text; facts: what a space or a person was called (ReportFacts).
  format: 'html' | 'markdown' | 'facts'
  created: string
  // The last editor's name in the page's history, unverified; '' when there is none.
  editor: string
  bytes: number
  // In the order of their addresses, `…/copies/{n}/files/{index}`.
  files: ReportCopyFile[]
}
// The body of a copy of the format `facts`.
export interface ReportFacts {
  name: string
  username?: string
  // A space's icon by name, '' for none; its picture, like a person's, is the copy's first file.
  icon?: string
  url?: string
  owners?: ReportPerson[]
}
export interface ReportDetail extends ReportItem {
  // The oldest first; at most 50.
  entries: ReportEntry[]
  copies: ReportCopy[]
  // The space's owners and other members as they are now, whom a handler may choose for an action about a person. `members`
  // is at most 50, and empty when the site handles a report from inside an organization.
  owners: ReportPerson[]
  members: ReportPerson[]
  // Earlier closed reports of the same person or, without one, the same space, that the same administrators handled.
  earlier: { about: 'person' | 'space'; action: number; none: number } | null
  // What the caller may do when closing, in the order of REPORT_ACTIONS; empty once it is closed.
  actions: ReportAction[]
}
export type ReportChange = { held: boolean } | { overturned: true; note?: string }
export interface ReportsClose {
  ids: string[]
  actions: ReportAction[]
  person?: string
  // Needed with any action; the person reads it.
  note?: string
}
export interface ReportCloseResult {
  id: string
  // Absent when it is closed. `action` is the one that failed, when one did; the report is still open.
  error?: ErrorCode | 'invalid' | 'not_found' | 'conflict' | 'forbidden'
  action?: ReportAction
  // The new username, after `clear_profile`.
  username?: string
}

// --- the word filter (docs/api.md, "The filter") ---------------------------------------------------------------------

export type RefusedNameField = 'name' | 'username' | 'organizationName' | 'organizationSlug'
export type RefusedField = 'title' | 'slug' | 'folder' | 'body' | `field:${string}` | RefusedNameField
// A match in a line of the visible text; `start` and `end` count UTF-16 units in `text`.
export interface RefusedPlace {
  field: RefusedField
  word: string
  text: string
  start: number
  end: number
}
// The body of 422 content_refused. A name has no `places`.
export interface ContentRefused {
  error: 'content_refused'
  message: string
  field: RefusedField
  words: string[]
  places?: RefusedPlace[]
}
export type WordList = 'refuse' | 'flag' | 'allow'
// GET .../moderation/words. An organization has no `allow` and has `site`, how many of the site's words apply too.
export interface ModerationWords {
  refuse: string[]
  flag: string[]
  allow?: string[]
  limit: number
  // How many words of the server's own list there are; they are never listed.
  builtin: number
  site?: { refuse: number; flag: number }
}
export interface ModerationWordsChange {
  list: WordList
  add?: string[]
  remove?: string[]
}
export interface ModerationWordsChanged extends ModerationWords {
  changed: {
    added: number
    present: number
    moved: number
    removed: number
    // At most 20 of `skippedCount`.
    skipped: { word: string; reason: 'short' | 'long' | 'characters' }[]
    skippedCount: number
  }
}

// The body that names a file sent in parts to a phone's engine, in place of its bytes (docs/api.md, "A picture or a
// file" and "A phone without an account").
export interface UploadRef {
  upload: string
  size: number
}

// What was copied from the local place of a phone to one account (docs/api.md, "A phone without an account"):
// `GET` and `PUT /api/handover/{account}` of the local engine.
export interface Handover {
  // The person was asked whether to copy.
  asked: boolean
  // By the id of the local space; one that was never sent has no entry.
  spaces: Record<string, HandoverSpace>
  // The open to-dos of the device; absent when none was ever sent. `copied`: how many the account has, once `done`.
  // `pages`: those on a page that were copied, by their id on the device: the id the account gave.
  todos?: { state: 'sending' | 'done'; at: string; copied?: number; pages?: Record<string, string> }
  // What the person chose to copy, as far as it has not come to an end: noted before the first request, and absent once
  // nothing is open. `stopped`: the server refused to go on, so it does not by itself.
  chosen?: { spaces: string[]; todos: boolean; stopped?: boolean }
  // Only in an answer: pages of the device with text that is not in their files, which a copy lacks. `title` is ''
  // where there is none.
  unsaved?: { space: string; page: string; title: string }[]
}
export interface HandoverSpace {
  // `sending`: sent, and what became of it is not known. `partial`: the folder was read and holds fewer pages.
  state: 'sending' | 'done' | 'partial'
  // The folder of the last attempt, from the root of the personal space.
  folder: string
  // The id of the import (`PetalBook-Request`), with `sending`.
  request?: string
  // How many pages were sent, and, once known, how many are in the folder.
  pages: number
  copied?: number
  // How many items were left out; absent while that is not known.
  skipped?: number
  // When this state was noted (RFC 3339, UTC).
  at: string
  // Every folder that was ever sent to: none is sent to again.
  used: string[]
}

// --- the room a device gives (docs/api.md, "The room a device gives: `/device/api/storage`") ---

// Sizes are bytes on the disk, what is free again when it goes.
export interface DeviceStorage {
  // When the oldest of the numbers of the spaces was taken, in ms; 0 when there is none.
  measured: number
  // Some of it is being measured, or will be in a moment.
  measuring: boolean
  // What belongs to no space.
  base: number
  // Of all spaces together. Not there in a local place.
  // `limit` 0: no limit. `keepDays`: how long one that is not used stays, 0 for ever; not there from an engine that
  // cannot be set.
  attachments?: { bytes: number; removable: number; limit: number; keepDays?: number }
  spaces: DeviceStorageSpace[]
  // The disk the app's folder is on; not there when the system does not say.
  device?: { total: number; free: number }
  // The folders other accounts left on this device; not there from a local place, or an engine that does not list them.
  others?: DeviceStorageOther[]
}
// `bytes` is left out while it is not known.
export interface DeviceStorageOther {
  id: string
  bytes?: number
}
// What `PUT /device/api/storage/attachments` takes, each optional, and answers.
export interface DeviceStorageKeeping {
  limit?: number
  keepDays?: number
}
export type DeviceStorageKept = Required<DeviceStorageKeeping> & DeviceStorageFreed
export interface DeviceStorageSpace {
  space: string
  // Pages, index and what else can be made again; left out while it is not known.
  bytes?: number
  attachments?: number
  // The account place: what only this device has.
  onlyHere?: number
  // A local place: older versions and removed attachments.
  versions?: number
  // A folder the person chose on a computer: it has no sizes.
  folder?: boolean
}
// What `DELETE /device/api/storage/attachments` answers.
export interface DeviceStorageFreed {
  freed: number
  kept: number
}

// --- Third-party apps and tokens: who limits them, who disconnects them ---

export type ThirdPartyPolicyKey =
  'thirdParty.access' | 'tokens.access' | 'thirdParty.apps' | 'thirdParty.maxDays' | 'tokens.maxDays'
// Which apps a layer lets be connected: all but the blocked, or only the listed ones. An entry is a host, or "@local".
export interface ThirdPartyAppsDoc {
  mode: 'any' | 'listed'
  allow: string[]
  block: string[]
}
export interface ThirdPartyAppEntry {
  app: string
  list: 'allow' | 'block'
  by: 'site' | 'tenant'
}
// One of the five settings as the page of the administration reads it (GET /api/admin/third-party/policy): a setting as a
// tenant's own page reads it (`site` and `tenant` are the two layers; `tenant` is null across the site), with whether
// the person may change it.
export interface ThirdPartyPolicySetting extends Pick<
  TenantSetting,
  'kind' | 'choices' | 'site' | 'tenant' | 'effective' | 'reason'
> {
  key: ThirdPartyPolicyKey
  editable: boolean
  // thirdParty.apps only: the entries of both layers.
  entries?: ThirdPartyAppEntry[]
  // thirdParty.apps of an organization only: the mode that stands above it, from the site's rule for the organization or else
  // the site's own document. Absent or null for the site's scope.
  limit?: { mode: ThirdPartyAppsDoc['mode'] } | null
}
export interface ThirdPartyPolicy {
  settings: ThirdPartyPolicySetting[]
}
export interface ThirdPartyApp {
  app: string
  // The three most used of the names the app gave itself.
  names: string[]
  people: number
  grants: number
  lastUsed: string | null
  allowed: boolean
  blockedBy: 'site' | 'tenant' | null
}
export interface ThirdPartyAppList {
  items: ThirdPartyApp[]
  next: string
  total: { apps: number; people: number; grants: number }
}
// What an action that ends many grants or tokens did; `kept` were left for the site's administrators.
export interface Disconnected {
  ended: number
  people: number
  kept: number
}
export type DisconnectInput = { app: string; block?: boolean; user?: string } | { user: string } | { all: true }
// A space's level for third-party apps, and how many reach it.
export interface SpaceThirdParty {
  access: {
    // The space's own, null for none.
    value: AccessLevel | null
    effective: AccessLevel
    // The most the layers above leave, and which of them.
    max: AccessLevel
    by: 'site' | 'tenant'
    // The organization or the site keeps spaces from setting one of their own.
    locked: boolean
  }
  people: number
  grants: number
}
export interface SpaceGrant {
  id: string
  app: string
  client: { name: string }
  owner: { id: string; name: string }
  access: TokenAccess
  effective: AccessLevel
  lastUsed: string | null
}
export interface SpaceGrantList {
  items: SpaceGrant[]
  next: string
  total: number
}

// --- moving several spaces to one's own repositories (docs/api.md, the section of that name) ---

export interface OwnSpaceName {
  id: string
  name: string
}
export interface OwnSpace {
  space: OwnSpaceName
  // What is not in a repository of one's own, whether it is asked or not.
  missing: MissingPart[]
  deadline: string | null
  assetsDeadline: string | null
  overdue: boolean
  bytes: number
  assetFiles: number
  assetBytes: number
  // What the repositories would be called.
  name: string
  assetsName: string
}
// Over all the spaces, however they are filtered.
export interface OwnSpacesSummary {
  spaces: number
  notes: number
  assets: number
  due: number
  overdue: number
  deadline: string | null
  assetsDeadline: string | null
}
export interface OwnSpaceList {
  summary: OwnSpacesSummary
  items: OwnSpace[]
  // Those that match.
  total: number
  next: string
}
export interface OwnSpacesParams {
  what?: MissingPart
  // Keeps those with a last day.
  due?: boolean
  q?: string
  cursor?: string
  limit?: number
}

// The fields of `storage.sync` without a name.
export interface OwnMoveTarget {
  provider: string
  owner: string
  installation?: number
  private?: boolean
}
// Either the spaces by id, or `all`: every space that matches `q` and `due`, also those not loaded.
export type StartOwnMoves = { what: MissingPart[]; target: OwnMoveTarget } & (
  | { spaces: { id: string; name?: string; assetsName?: string }[]; all?: never }
  | { all: true; q?: string; due?: boolean; spaces?: never }
)
export interface TooLargeFile {
  path: string
  bytes: number
  // Only old versions of the space have it: removing it now does not help.
  inHistory?: boolean
}
export type SkippedMoveCode = 'attachments_too_large' | 'busy' | 'move_cooldown' | 'forbidden' | 'nothing_to_move'
export interface SkippedMove {
  // Of `forbidden` there is the id alone.
  space: { id: string; name?: string }
  code: SkippedMoveCode
  // Of `attachments_too_large`: the platform's limit, how many files are over it, and the largest of them.
  limit?: number
  count?: number
  files?: TooLargeFile[]
}
export interface StartedOwnMoves {
  started: number
  // At most 200; `skippedMore` counts the rest.
  skipped: SkippedMove[]
  skippedMore?: number
}

export type OwnMoveState = Extract<JobState, 'running' | 'done' | 'failed' | 'cancelled'> | 'waiting'
export type OwnMoveStep = 'create' | 'upload' | 'attachments' | 'switch'
export interface MoveRepository {
  fullName: string
  htmlUrl: string
}
export interface OwnMove {
  space: OwnSpaceName
  what: MissingPart[]
  state: OwnMoveState
  step?: OwnMoveStep
  bytesDone: number
  // Measured before the upload; null until then.
  bytesTotal: number | null
  repo: MoveRepository | null
  assetsRepo: MoveRepository | null
  // Of one that failed: why, and whether it can be tried again as it is.
  code?: ErrorCode
  retryable?: boolean
  limit?: number
  count?: number
  files?: TooLargeFile[]
  // Of `attachment_too_large` and `attachment_missing`: the file.
  attachment?: { path: string; bytes: number }
}
export interface OwnMovesSummary {
  // All of them, the canceled ones too.
  total: number
  done: number
  failed: number
  cancelled: number
  running: number
  waiting: number
  bytesDone: number
  // null while it is not known for all.
  bytesTotal: number | null
  // null until two estimates in a row agree.
  secondsLeft: number | null
  // The platform holds the moves back until then; they go on by themselves.
  limitedUntil: string | null
}
export interface OwnMoveList {
  // null when there are none.
  summary: OwnMovesSummary | null
  items: OwnMove[]
  next: string
}
export interface OwnMovesParams {
  state?: OwnMoveState
  q?: string
  cursor?: string
  limit?: number
}
