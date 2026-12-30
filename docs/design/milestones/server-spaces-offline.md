# Server spaces offline: the build design

English | [简体中文](server-spaces-offline.zh-CN.md)

Status: build design, revised on 2026-12-21, after it was checked against the
code and against [native-sign-in.md](native-sign-in.md), for the owner's decision
that the app's interface is on the device and its window never changes place. The
engine's part (slices E1a and E1b), the device's (`client/copies`) and most of the
server's are built. Not built yet: the Git routes of §1.2 (a device with Git waits for
them), `copies=remove` and `copies` in the routes for tokens (§5.2), `426
client_too_old`, `device_wiped`, the metrics of §5.6, and the page for administrators
over `/api/admin/offline-copies`. This document turns
[apps.md §9.3](../apps.md#93-then-server-spaces-offline-on-desktop)
into a buildable plan. The device side is built now; the server side follows the
apps' sign-in (apps.md §4, §9 here). It
keeps every decision of apps.md and makes two changes to its §9.3, for reasons
given in §1: the write is a set of files, not a Git bundle, and both sides
merge, with the server's version keeping the page. The owner's answers of
2026-12-21 are in §12.

What it relies on, already built: the client-only engine (E1), several spaces
in one engine (local-spaces.md), two-way sync with a person's own repository
(`Space.Sync`, `engine/space/sync.go`), the per-page three-way merge
(`engine/merge`), the `gitstore.Store` interface, partial clones
(storage-and-sync.md §4.5), and `--app-launch` and `--git`. The bounded
attachment cache of that §4.5 is server code; Core needs its own (§3.2).

Decided by the owner and taken as given here:

- Server spaces in the app must work offline (apps.md §13, 2026-12-03).
- Offline is for the apps, and for the engine run with a personal token
  (§12); the web keeps no copies (apps.md §1).
- Offline data is not encrypted by the app, it is cleared on sign-out, and an
  administrator can allow or forbid offline copies per organization
  (2026-11-23).
- Apps carry no administration. Crash reports are sent only when the person
  presses a button. Linux is in the first release.
- Every platform meets its store and OS rules (2026-12-21; §10 here).

Words used below: a **copy** is a server space kept on a device. The
**server** is the official server. The **device** is the engine on the
person's machine. The **tip** is the commit the space's branch points to on
the server. The **last shared commit** is the newest server commit the copy
holds. A change is **unsent** while the copy's tree differs from the tree of
that commit. The **install id** is a random id the engine makes once for each
account folder on a device (§4.1).

## 1. Transport

### 1.1 The choice

| | How the device reads | How the device writes | For | Against |
|---|---|---|---|---|
| A. The provider's remote directly | Clone GitHub with the person's own credential | Push to GitHub | No server work | Not possible for spaces with no remote; bypasses the server's permissions, validation, quotas and author rules |
| B. Git smart HTTP both ways | `upload-pack` | `receive-pack` | Standard tools; reuses E2 almost whole | A push writes the repository behind the write path (no journal, index, validation, quota or author check). Fast-forward-only pushes race the server's own commits: a busy space, where people write on the web every few seconds, can refuse a device's push again and again. Client merge commits and client-made author fields would enter the server's history |
| C. Git read, file write (**chosen**) | `upload-pack` (fetch only, protocol v2, partial clone) | `POST …/apply`: the changed files on top of a commit the server served | Reads are standard and cheap. Every write goes through the same write path as the web, with the server merging under the space lock, so a busy space cannot starve a device. The server's history stays linear and authored by the server | Two routes to build and secure |
| D. Page-level API only (a change feed, as the web's removed 4.1) | JSON of changed pages since a cursor | JSON writes | No Git on the device, which suits phones | No shared history, so no real merge base, no local history, a second sync design beside E2's, a cursor table on the server (index v10 of 4.1 was removed for this reason) |

**Decided: C.** Two changes to apps.md §9.3:

1. **The write carries files, not a Git bundle.** A bundle would put objects
   the device made into the space's repository before anything is checked.
   Those objects would never be removed, because `safegit.go` forbids `gc`
   and `prune`. Parsing packs from devices is also attack surface that brings
   nothing here. With plain files, the server checks sizes, paths and UTF-8
   before Git sees anything. It then writes its own blobs through the write
   path, as a web save does. The device's own commit ids never leave the
   device.
2. **Both sides merge, and the server's version keeps the page.** The device
   merges what it fetched into its own changes before it sends them (E2's
   join), so in the common case the server only writes. The server
   merges only when its tip moved between the device's fetch and the apply.
   It merges under the space lock, so the apply never loses a race. On both
   sides the server's version is "ours" (§2).

D is built for phones, which have no Git (§8), without what spoke against it: the
cursor is a commit, so the server keeps no table; the merge base is the commit each
page came from; and the write is the same `apply`. A phone has no local history.

### 1.2 Read: Git smart HTTP, fetch only

- `GET /api/app/git/{space}/info/refs?service=git-upload-pack` and
  `POST /api/app/git/{space}/git-upload-pack`. The server runs
  `git upload-pack --stateless-rpc` with `GIT_PROTOCOL=version=2` through the
  `gitstore` runner. `safegit.go` gets one new allowed form, marked "added:
  serving fetches of a space to its members' devices", plus the `-c` keys
  `uploadpack.allowFilter=true`, `uploadpack.allowAnySHA1InWant=true` (lazy
  fetches name blobs by id) and `uploadpack.hideRefs=refs/petalbook`.
  `transfer.hideRefs` also hides tags. The device sees one ref only, the
  space's branch.
- **Refs are advertised under the committer's run lock.** In a space that
  follows a remote, a commit exists locally before the remote has accepted its
  push. Advertising waits for that, so a commit the remote may still refuse is
  never served. The fetch itself runs without the lock.
- **A fetch may be long.** The server's write timeout is 5 minutes, and a
  first copy can take longer. The write deadline is therefore renewed while
  data flows, and a reader slower than a minimum rate is cut off and its
  process ended. Request bodies may be gzipped; the size after unpacking is
  bounded. The space is held open during a fetch, so it cannot be evicted.
- `git-receive-pack` answers `403 read_only_transport`. There is no other
  write over Git.
- **Authentication.** Git sends HTTP Basic after a `401` challenge. The
  password is the credential (§5.1); the user name is ignored. Basic is
  accepted on these two routes only. The engine
  already passes https tokens to Git through the environment
  (`gitstore/cred.go`), so no new credential code is needed on the device.
  The server judges each request as it judges a bearer token on `/api`.
  Every request is held to the person's `SpaceRead` in the space and to the
  organization's switch (§3.4).
- **Partial clone.** The device clones with `--filter=blob:none` and gets
  the tip's blobs at checkout (one batched fetch). Old versions come on demand
  while online. While offline, history shows only the versions whose contents
  are on the device. Online, the window asks the server, which has the full
  history, so this costs little.
- **The server's own clone may be partial** (3.1): its tip is always complete,
  but old blobs may be missing. Its `upload-pack` must never fetch lazily from
  the provider on a device's behalf. The `gitstore` runner already sets
  `GIT_NO_LAZY_FETCH=1` (**to verify**: that the Git in the shipped image
  honours it in `upload-pack`, and that a missing object gives a clean error). The device then gets a fetch error for that old
  version only, which it reports as `not_cached`, as the server does.
- **Space-level permissions only.** A Git fetch cannot filter inside a tree.
  A copy therefore relies on read permission being per space, which it is
  today. If permissions per folder or page are ever added, copies of such
  spaces must be refused. This is recorded as a constraint on that future
  design. For the same reason `allowAnySHA1InWant` lets a reader fetch any
  object of that one space whose id they know.

### 1.3 Write: `apply`

Two requests, so that large attachments can be retried without resending
text:

1. **`PUT /api/app/blobs/{sha256}`**: the bytes of one new or changed file
   that is not a page (an attachment), at most the organization's per-file
   limit. The server keeps it for 24 hours, private to the person, in a
   directory of its own (`DATA/staging` holds staged spaces). The
   call is idempotent, so a repeat answers `200` without a body, and `HEAD`
   says whether a blob is already staged. Staging is capped per person
   (1 GiB at a time, 4 GiB a day), closed for everyone while the server is short of
   storage, and does not count toward quotas until applied. What an applied change
   has used counts no more towards the cap and makes room for new bytes, the oldest
   first. A sweep, also run at start, removes what is older than 24 hours.
2. **`POST /api/app/spaces/{space}/apply`**:

```json
{"form": 1, "change": "01JG…", "files": [
  {"page": "01JD3K8Q7Z", "path": "Tang/暮雪.md", "content": "---\nid: 01JD3K8Q7Z\n…",
   "base": {"commit": "9c41…40 hex", "path": "Tang/暮雪.md", "blob": "3b18…"}},
  {"path": "assets/01JD3K8Q7Z/photo.jpg", "sha256": "…"},
  {"page": "01JD3K8Q80", "path": "Old/note.md", "deleted": true,
   "base": {"commit": "9c41…", "path": "Old/note.md", "blob": "77aa…"}}]}
```

The exact form, the answer and the refusals are in docs/api.md, "Offline copies: the
routes of a device". Here is why.

- `change` is an id the device makes per apply, and **its commit is the record of
  it**. The commit carries the id (`Offline-change`) and a digest of what the change
  was (`Offline-digest`): pages, paths, contents, deletions and bases, in no order,
  without the attachments, whose place can change between a change and its repeat.
  The engine looks for that commit before any merge, and again under the lock of
  the space. Finding it answers as the first time and writes nothing, so a lost
  response never applies twice, also when the page was edited, reverted or deleted
  since. Two identical requests at once give one write. The same id with other
  contents is `409 conflict`. For this every change is a commit, an empty one when
  there was nothing to write.
- **No table of answers.** One was planned (7 days, reserve and complete). It could
  say something the history does not: after a restore from an older backup the row
  would be there and the text not. It would also keep the text of pages in the
  state database, and a crash between the two writes would need the look for the
  commit anyway. What it would add is a comparison for the attachments kept apart,
  which no commit has: an attachment is never put over another, so a second use of
  an id for other attachments stores those and harms nothing.
- **Every file says where it comes from** (`base`): the commit, the path there and
  the blob. The files of one change may be from different commits: a phone takes a
  space in page by page, and an answer moves single pages ahead. The commit must be
  an ancestor of the current tip (`IsAncestor`), and the server checks the blob
  against that commit, which costs no contents, so a device cannot claim a base it
  did not have. Otherwise the answer is `409 base_unknown` with **all** files whose
  base cannot be used, and nothing is written. A desktop then fetches and merges as
  §1.4 says for rewritten history.
- **Or the base is a change that was not answered yet**, with the text it was sent
  with. The server finds its commit and merges on that text. With the older commit
  as the base, a line another person took back in between would return.
- **The path is a wish.** A page is known by its id. A taken name becomes the next
  free one, and nobody's page is replaced because of its name.
- **A deletion that names no page never takes a page's last file.** It was meant for
  a second file with the same id, and the device may not have noticed that this one
  is the page now. The server does not rely on the device for it: the file stays,
  and the answer says so (`deleted: false`). Where another page of the same change
  takes the path, the answer for such a deletion is `deleted: false` with that
  page's blob: it says what is at the path.
- Pages are sent whole, as text, so the server never reads the device's objects.
- **Where a file was not changed since its base**, it is written as it is.
- **Where it was**, the server does a three-way merge of the pages in the request
  with `engine/merge`. The base is the file's own, ours is the tip and theirs is the
  device's version. Base contents that the server's partial clone lacks are fetched
  in one `EnsureBlobs` call. If that fetch fails, the answer is `503 unavailable`
  and nothing is written. Conflict copies are made as in §2.
- **One commit per apply**, made before the answer: author the person,
  committer the service, as every write. The subject is `Offline changes`
  with the usual list of changed pages, plus three trailers: the existing
  `Changed-via: offline`, which the history already shows, and
  `Offline-change: <change>` (after `Offline-digest`, above). Where several files have
  the id of a page of the change, or a page is not where the device wants it,
  `Offline-pages` says before them which one is the page, as JSON (path by id, empty for one that is gone): the commit alone does not
  tell, and a repeated change must get the first answer. A pushed commit that repeats
  the trailers of an earlier change is found in its place, the newest one winning, and
  a wrong `Offline-pages` there makes repeats fail or call the page deleted: accepted,
  because whoever can push can delete the page as well. None carries a device name, because the
  history may be pushed to GitHub. In a space that follows a remote, the
  commit is pushed before the answer, as every write is. If the remote is
  unreachable, the answer is `503 unavailable`, nothing is applied, and the
  device keeps its changes.
- **What is checked before anything is written** (any failure means
  `400`/`403`/`413`/`507` and nothing is written; an apply is all or
  nothing):
  - only regular files (mode `100644`): no symlinks, submodules, executables,
    `.git*` or `..`;
  - no path under `.petalbook/` (§2.4);
  - pages are valid UTF-8 and have an `id` that matches `page`;
  - every new name is one that all three systems can store (§6.4);
  - every file is within the per-file limit;
  - the whole apply is within the space, person and organization quotas
    (`internal/quota`);
  - at most 10,000 files and 64 MiB of page text per apply (the device splits
    larger change sets into several applies, each atomic).

  This checking, the hashing and the fetching of missing base contents happen
  before the space's write lock is taken.
- **Answer:** `200 {"commit": "…", "files": […], "conflicts": [Conflict…],
  "written": n}`. `files` names every file that was sent as it is in `commit`, with
  its text where that is not the one sent. A
  conflict has the shape of the engine's sync `result` (docs/api.md, "Your
  own repository"), so the web app shows one notice for both kinds of sync.
- **Drafts on the server are never touched.** A server draft of a page that
  the apply changes becomes stale, as after any save, and the person sees
  both versions when they open the page ("never implicitly drop a draft").

### 1.4 One sync, step by step (device)

1. **Resolve.** If an earlier apply was cut off, its saved record (step 6) is
   sent again, unchanged, before anything is fetched.
2. **Flush.** Commit what is pending in the copy. A page still being typed
   follows the existing draft rules: it stays a draft and is not committed
   early because a sync began.
3. **Heads.** One call per credential says whether any copy's tip moved, and
   reports the unsent counts (§5.2).
4. **Fetch** the tip `T` of each copy that moved (protocol v2, filtered).
5. **Join.** First check that the last shared commit `S` is an ancestor of
   `T`.
   - **It is.** With no local changes, fast-forward the work tree and the index
     for the files that differ. With local changes, merge them with `T` (E2's
     join), keeping the server's version where both sides changed the same part
     (§2).
   - **It is not: the server's history was rewound or has diverged** (a
     repository put back from a backup, a forced push at the provider). The
     ordinary join would take the dropped commits for this person's own work and
     send them again. Instead, the device merges three trees with the **tree of
     `S` as the base**, `T` as ours and the local tree as theirs, whatever the
     ahead and behind counts say. Changes the server dropped do not return, and
     only the person's own edits are left to send. `409 base_unknown` leads
     here too.

   The merged local tip is `L`. A sync never pushes. The move of the files is noted
   in the engine's state database before it begins, and the note goes, together with
   the new shared commit, only when every moved file is on the disk. A note that is
   found has the files looked at and put right, also when the branch is at `L`
   already: after a power cut, files that did not come to the disk are not taken for
   the person's edits and deletions.
6. **Apply** the difference between the trees of `T` and `L`, each file with `T` as
   its base.
   Before the first byte is sent, the device saves
   `{change, base, cut commit}`, where the cut commit is `L`. Blobs go first,
   then the apply. A crash at any later point finds this record and repeats the
   same request (step 1).
7. **Settle.** Fetch the answer's commit `T'`. If nothing was written locally
   since the cut, the tree of `T'` equals the tree of `L` (on the fast path)
   or extends it (merge path). The branch moves to `T'`. Edits made after the
   cut are carried over with a merge whose base is `L`, ours `T'`, theirs the
   local tip. `T'` becomes the last shared commit, and the saved record is
   removed. The local commits that were sent become unreachable. They are
   small (text), and no `gc` is run; a copy that is cloned again is compact.
8. **Answer refused** (quota, permission, validation): the copy keeps `L`,
   which already holds the server's changes. It marks the space "Changes not
   sent" with the reason and tries again only when something changes or by
   hand.

The device's history is therefore the server's history plus at most the local
commits not yet sent. Whether anything is unsent is decided by comparing the
local tree with the tree of the last shared commit, never by counting commits:
after a rewind the counts say nothing about the person's work.

### 1.5 Fit with the server's model

- **Commits.** Applies are ordinary writes. The journal, the background
  committer, group commits and packing (`Maintain`) are unchanged.
- **`baseRev`.** A page's `rev` is its blob id. The `blob` of a `base` is the same value,
  so the apply is the multi-page form of the `baseRev` rule. Where the web
  answers `409 conflict` and lets the person choose, the apply merges and
  keeps both versions, because nobody is at the screen.
- **Space lock.** An apply holds the space's write lock while it merges and
  commits, and in a space that follows a remote also while it pushes. A large
  one can therefore delay web saves. X1 (§9) measures this and may lower the
  per-apply limits.
- **Link rewrites.** A rename on the device already rewrote links in the
  device's copy, with the same engine code. The server does not rewrite the
  applied text again. It rewrites only links in pages the apply did not send
  that point to a page the apply renamed, as a rename on the web does.

### 1.6 Scale and the server's load

- **Many devices per person.** The steady cost per device is one heads call
  per credential a minute while the app is open. A warm call makes no query and
  opens no space: the cached membership list answers for the roles, and the
  tips come from memory. Fetches happen only for copies whose tip
  moved, and cost what changed.
- **The first copy of a large space** (50,000 pages, about 192 MB of text) is
  the expensive request: `upload-pack` counts every object of the tip and its
  history's trees. The server has no reachability bitmaps today. X1 measures
  it on a 50,000-page space with and without
  `repack --geometric=2 -d --write-midx --write-bitmap-index`. That form is
  written in E1a but not switched on; it is switched on only if the bitmap
  halves the time or better. Until then a
  site-wide cap of concurrent `upload-pack` processes applies (default: half
  the cores, at least 2), plus 2 per person. Beyond the cap the answer is
  `429` with `Retry-After`, never a queue that holds memory.
- **Evicted and archived spaces.** Heads never opens or restores a space, does
  not count as the person's activity, and does not keep a space from idling. A
  fetch of an evicted or archived space starts its restore and answers `503 restoring` with
  `Retry-After`, as the web does.
- **Attachments.** The device fetches attachments only through the server
  (§3.2). It never reaches a provider or S3 itself, and the server's batched,
  shared fetches (storage-and-sync §4.5) apply unchanged.

## 2. Conflicts

### 2.1 The rule

The same as E2 and storage-and-sync §4.6–4.7, with one choice made for
copies: **the server's version keeps the page, the device's version becomes
the conflict copy.** Others have seen and linked the server's version. The
person who was offline is the one told, and the one who resolves it.

- Pages are paired by `id`, not path. A rename on one side and an edit on the
  other combine.
- **Header field by field.** Different values for one field are a conflict:
  the server's value stays, and the whole page as the device had it goes to
  the copy.
- **Body line by line** (diff3). Lines that overlap and differ are a conflict:
  the page keeps the server's body, with every part of the device's change
  that did not overlap, and the copy holds the device's version whole.
- **One copy per page per sync**, however many parts conflict. Its id is
  derived from the page and its text (`merge.copyID`), so the device's merge
  and the server's merge of the same input make the same copy, and a repeated
  apply makes no second one.
- **A conflict copy is never public by itself**, also when the page is. It is
  written without `publish` and `slug`, on the device and on the server alike;
  the page keeps its public state and its address. Making the copy public is a
  separate action. A draft that is exported (§3.4) is not public either.
- **A change beats a deletion**, either way round.
- **Two pages at one path** (compared as file systems compare) give the later
  one a numbered name.
- **Files that are not pages** (attachments): the side that changed one wins.
  If both changed it, the server's stays and the device's is kept next to it
  as `<name> (conflict copy <7 hex>)<ext>`.
- **A file and a folder of one name**: on the device the folder keeps the name
  and the file moves aside, also when it is the server's: a page to
  `<name> (conflict copy).md`, with its id but not public, another file as
  above. The server's own rule is another one: it takes no folder in place of a
  file, so what the device has in such a folder stays on the device and is
  shown as not sent. What moved aside stays with it, and follows the server's
  file: there is one copy on the device, however often the server's file is
  edited, and none on the server. A copy that the person edited is a file of
  its own, and is sent.

### 2.2 What is new in the merge

- `engine/merge` already takes the two sides as arguments. Only `Space.Sync` and
  its join need options: which side is "ours", an explicit base tree, and no
  push. E2 keeps the local side as ours. A copy passes the server's tip as
  ours. There is no second merge.
- **A conflict copy records its original.** The copy gets a header field,
  `conflict_of: <id of the original>`. It is added to the reserved keys
  (`publish`, `slug`, `cover_position`), so `PATCH …/props` refuses it. This
  helps E2 too. It costs one header line on copies only. The index already has
  an index over property values, which finds copies by it, so the index version
  does not change and no space is rebuilt. Without the field the web can only
  guess a copy from its title.
- A page whose `conflict_of` names itself, or a page that does not exist, is
  shown as an ordinary page, not as a conflict copy.

### 2.3 How a conflict is shown and resolved (shared web app)

One user interface, in Core's web app, used in the browser, in the account's
window, in the local place and for E2's own-repository sync:

- **The notice.** After a sync with conflicts, the person who synced gets a
  notification of the new kind `sync_conflict` from the server ("2 pages were
  changed on this device and on the server; both versions were kept"), with
  links. The device usually merges before it sends, so the server recognizes
  such conflicts by the new pages with `conflict_of` in the apply as well as by
  its own merges, and sends one notification per apply. In the app and in the local
  place, the sync state of the space says the same.
  Nobody else is notified: others see a new page appear, as for any page.
- **On a conflict copy** (a page with `conflict_of`), a banner says:
  "Conflict copy of *Title*, made on 21 Dec when changes from an offline copy
  were sent." It has three actions:
  - **Compare.** A line-by-line comparison of the original and the copy. This
    is new work: `ConflictDialog` shows two plain texts and has no diff.
  - **Keep the original.** Deletes the copy, after a confirmation. The copy
    stays in history and can be restored.
  - **Use this version.** Writes the copy's header and body to the original,
    with these differences: the original's `id` stays, `conflict_of` is left
    out, and the title loses the " (conflict copy)" suffix unless the person
    has changed the copy's title. The write carries the original's `rev` as
    `baseRev`, so if the original changed meanwhile the person is asked again
    and the copy stays. The copy is deleted only after the write succeeded.
  - Merging by hand is editing either page, then "Keep the original".
- **On the original**, a quiet line: "There is a conflict copy of this page",
  linking to it. The page's answer carries
  `"conflictCopies": [{"id", "title"}]`, left out when there are none. It costs
  one indexed lookup when a page opens.
- **A viewer** sees the banner and the line without the actions.
- **A list.** The space's checks (`GET …/checks`) get the kind
  `conflict_copy`, so all open conflicts of a space are in one place.

Nothing is overwritten and nothing is combined silently. Every resolution is an
ordinary page change, kept in history.

### 2.4 Space settings stay online

Changes under `.petalbook/` (types, views, tag properties, templates,
`space.yml`) are **refused on a copy**. The local engine answers
`403 copy_setting`, and the web app hides those editors in a copy and says
"Space settings are changed online." Reasons: these files change rarely, and a
conflict copy of `space.yml` would be a broken file in `.petalbook/`.
Permissions are not the reason: views and tag properties need only `write` on
the server. The apply refuses these paths too (§1.3).

## 3. What is copied

### 3.1 Which spaces

- **One switch per space, per device**: "Keep on this device".
- **The personal space is kept unless the person turns it off** (owner,
  2026-12-21). Each person has exactly one (`spaces.personal_of`). In the app the
  switch "Keep your personal space on this device" stands on the first view after
  sign-in, **on by default**, with the size (apps.md §6.8). Nothing is copied before
  the person leaves that view. The view is shown once for each account and device
  and the choice is recorded, so once the person has turned the space off it is
  never turned on again by itself, not even after a new sign-in or a new token.
- **The same switch is in Settings.** Turning it off sends unsent changes first,
  then offers to remove the copy.
- **It is not shown** where offline copies are forbidden (§3.4).
- **Every other space is off** until the person turns it on, with its size
  shown first.
- With a personal token and no app there is no such view. The Offline page of the
  local place has the same switch, already on, with the size. Nothing is copied
  before the person confirms it there, nor when the disk is nearly full. This
  works only when the token is bound to the personal home and names the personal
  space. Otherwise nothing is kept by default, and the page says why.
- A copy of the server's personal space never becomes the local engine's own
  "Personal" space.
- For the other spaces the switch is in the space's menu, inside the app only
  (bridge call `copies.set`, §7). In the browser it is hidden. The local place has
  the same switches on its Offline page, which is how they are reached with a token
  and no app.
- Before one of them is turned on, the app shows the size, in three parts:
  - **text**: the quota measurement without its attachments (`usage_bytes` less
    `usage_assets`);
  - **attachments** that come with the copy (§3.2): the last measurement
    (`asset_size`), when they are in the space's repository;
  - **history**: an estimate, what is left of the measured directory
    (`size_bytes`), and labeled as an estimate.

  `sizeBytes` in the API is not used: it is the whole directory, and only
  someone with `manage` sees it. A space that was never measured says "size
  unknown". The first view after sign-in shows the text's size only. The device
  makes no first copy when free disk is under the known size plus 1 GiB, and says
  so.
- A viewer can keep a copy too. It is read-only (§3.5).

### 3.2 Attachments

| Where the space keeps them | What a copy holds |
|---|---|
| In the space's repository (`assets/`) | All of them: they are in the tree and come with the checkout. The size shown before opting in counts them |
| A separate attachment repository, or S3 | On demand through the server, with a bounded cache per account on the device (default 1 GiB, 500 MiB on a phone; the person may choose another limit, or none; least recently used first). "Keep all attachments" per copy fetches every one ahead of time, within free disk |

Files the device does not hold answer `503 not_cached` offline, which the web
already shows. The device fetches through
`POST /api/app/spaces/{space}/files` (up to 100 files or 32 MiB, the server's
own batching). The server reads them from its cache, its partial clone or the
bucket, after the same permission check as `GET …/files/{path}`. The device's
side is a new implementation of the space's attachment interface
(`engine/space/attachments.go`), backed by that route and a bounded cache of
its own, written for the engine (the server's cache is not in Core). No
provider or bucket credential ever reaches a device.

**On a phone** pages and attachments are always apart: `changes` (§8) only lists
attachments, also those in the space's repository, and they come through `files`
into the cache. For one in the repository the copy knows which content is at its
path. After each taking in, a cached file that was changed or deleted on the server
goes.

**A link to a file of a space on the device** is not followed: the page reads the file
from the engine and has the shell save it, as a file the page made, whatever its type.
`503 not_cached` is said as "not on this device, a connection is required". While the server
cannot be reached, a file of a space that is not kept is the one that was opened here before
([apps.md §9.5](../apps.md#95-show-then-renew)), and where there is none the same is said at
once (`web/src/lib/openFile.ts`).

New attachments made offline are kept in the copy and sent with the next
apply (§1.3), which stores them where the space keeps attachments. In a copy
without Git such a file is in the folder of the space until the server has it, and
one over 64 KiB is nowhere else: the record of what is not sent has its id and
size. It is sent from there, in the same change as the page that shows it, after
the changes that have only text. Then it moves into the cache. Its bytes are staged
before that change is written down, so a file that does not get through has only its
own page wait; it is tried again less and less often. A refused file that nothing shows
any more is moved beside the space (`aside`) and does not keep the copy unsent. An open
page that was read from the server gives its files to the device when the connection
goes, and its text goes to the server only after them. The files that
wait count within the limit of the cache, and a new one that would go over it is
refused while the person still has it (api.md, "A picture or a file").

### 3.3 Limits and eviction

- **Text is never evicted** while a copy is kept. A copy is removed only by the
  person, by sign-out, or by the rules of §3.4, §3.6 and §3.7.
- **The attachment cache** is evicted least recently used first, never below
  what unsent changes refer to: while a copy has unsent changes, or texts kept beside it
  (`aside`), or that cannot be found out, all its attachments stay and do not count
  towards the limit. A text beside it may show a file that the restored server lacks.
- **The person chooses the limit** for the account on this device, or none, and after how
  many days without use an attachment goes (never by default). It is kept in the engine's
  database and goes with the account. Old ones are looked for soon after a start and once a
  day, in the list of the cache, not on the disk. Days are counted as for `gone` (§3.4), so
  a wrong date makes nothing old. Above the app's own limit the cache also
  gives way while less than 1 GiB is free on the device.
- **A person can remove all downloaded attachments at once** (Settings, Storage;
  api.md, "The room a device gives"). The same ones stay as for the limit: those of
  a copy with unsent changes or texts beside it, and of one the server does not give any
  more.
- **Nothing with unsent changes is ever removed without asking**, except by
  `remove` (§3.6, §3.7): a lost device, an organization taking its copies back,
  or an account that was deleted. Whoever asks for that is told first that unsent
  changes will be lost.
- **One file that is too large does not hold back the rest.** The server's
  per-file limit is stored with the copy and checked on the device before
  sending. A refused file stays on the device, and so do the changes to pages
  that link to it, so the server never shows a broken link. Everything else is
  sent. The copy's page names the file and the limit.
- **No new server limit** for copies. A space's size is already bounded by
  quotas. If one is ever needed, it is a layered setting, added then.

### 3.4 The organization's switch, and losing access

- **Setting `features.offline`**: a boolean, layers site and tenant, default
  `true`, with allow, restrict and lock as every setting has
  (`internal/settings/registry.go`). The web's 4.1 had it as `offline.copies`;
  the server's settings design renamed it to the `features.*` form. The tenant
  decides within what the site allows. A person's personal space follows the
  site layer.
- **The space list says whether the organization allows copies.** Where it does
  not, an app also keeps no seen pages (apps.md §9.5).
- **When it is off for a space's organization:**
  - heads reports the space as `off`;
  - fetch and files answer `403 feature_off`, and no new copy can be made;
  - `apply` is still accepted, so changes already made reach the server. It
    is an ordinary write the person may make on the web anyway, and refusing
    it would strand their text on the device;
  - the device sends what is unsent, then removes the copy and says why. If
    the send fails, the copy stays read-only with "Send" and "Export unsent
    changes" until it succeeds or the person exports and removes it.
- **Losing access**: fetch, `changes` and apply answer `404`, and heads reports
  `unshared` with a `reason`:
  - **`membership`: the organization ended the membership.** The copy is
    **released**: with no unsent changes the device removes it at once. Otherwise it
    becomes read-only and is marked "No longer shared with you". "Export unsent
    changes" writes the pages and files the device changed (and nothing else) to a
    folder the person chooses, as Markdown. The person then removes the copy.
  - **`space`: this space alone was lost** (removed from it, or no longer shared).
    The copy is readable for 30 days, marked with the date, and takes no more
    writing. Then it is removed; with unsent changes it stays until they are exported
    or it is removed by hand. The 30 days are counted as for `gone` below.
  - **No reason, or an unknown one, is `space`**, the milder rule.
  - What an organization removes is therefore: a copy it asked to be removed (§3.7),
    those of a membership it ended, and all of them when it turns offline use off.
    While a copy is held no new text of others arrives. The settings of the
    organization say so.
  - A held copy of a space that was lost is not the last one: "Don't keep" deletes
    it without the question that a `gone` one asks. When the answer goes from one of
    the two to the other, the 30 days begin again.
- **A space the server does not know** (deleted, or the server was restored from
  a backup older than it): fetch and apply answer `404` too, and heads reports
  `gone`. The copy may be the last one, so it is not removed at once. It is
  **held**: read-only, marked "No longer on the server", with the date until
  which it is kept.
  - **It is removed 30 days after the first such answer**, or at once when the
    person confirms that. With unsent changes it stays after the 30 days too,
    without a date, until the person removes it.
  - **A wrong system date does not shorten the 30 days.** They are added up from
    one `gone` to the next: the time the engine ran between the two, by the
    system's monotonic clock, or else what the date says has passed since the
    latest date of any earlier such answer. Each answer adds at most one day,
    however long ago the last one was. One jump of the date therefore counts for a
    day at most. A date that was too far
    ahead once and was corrected makes it slower, as only running time counts
    then, and a device that is off for long finds the date moved back. Nothing is
    removed by the count alone: that takes one more `gone`, and that no other
    credential of the account reaches the space or fails to answer.
  - **"Export" writes all of it**, not only what is unsent: every page and file,
    drafts, and the attachments that are on the device. Those are not evicted
    while the copy is held, and do not count towards the cache's limit.
  - **The person's own removal and sign-out ask first**, as for unsent changes:
    all of the copy is something the server does not have.
  - **When the server knows the space again**, the copy goes on as before, with
    what was unsent in it and without a new download, and the count starts from
    nothing the next time. If the answer then is `unshared`, `off` or `remove`,
    that rule applies.
  - A credential that ends is another matter: `keep`, `release` and `remove`
    (§3.6) mean for a held copy what they mean for any. But when another
    credential of the account goes on and is told `gone`, `keep` and an answer
    without `copies` hold the copy as here, and count. That is what a server
    restored from an older backup looks like: it knows neither the space nor the
    old token, and the person connects again.
- **`unshared` is said only to a person who has, or had, a copy** (a row in
  `offline_copies`, §5.3). Anyone else who asks gets `gone`, so heads does not
  tell a stranger that a space exists. Where the server cannot tell the two apart
  it says `gone`, which removes nothing at once.
- **`remove` comes before `gone` and `unshared`.** A removal that an organization
  asked for (§3.7) is said in heads, and `PUT …/copies/{space}` answers
  `403 copy_removed`, also when the space was deleted or the access taken away
  since. The row in `offline_copies` outlives both.
- **An archived or evicted space** is not lost: fetch answers `503 restoring`
  with `Retry-After`, and the copy stays as it is.
- **A space an administrator disabled**, or whose organization is disabled, or in
  whose organization the person's membership is suspended: `403 space_disabled`,
  and heads reports `disabled`. The copy stays, read-only, unsent changes
  included, until the space is enabled again or the suspension is lifted. The
  web answers a suspended member `404`; the device routes must not, because the
  copy would then be released. An organization that does not want to leave the copy
  there asks for its removal (§3.7).
- **Made a viewer:** apply answers `403 no_permission`. The copy becomes
  read-only. Unsent changes are kept, with "Export unsent changes", until the
  person exports them or regains `write`.
- **Sign-out on the device** removes every copy of that account on it. If any
  has unsent changes, the app asks first: Send and Sign Out, Save as Files…, Sign
  Out and Discard, Cancel. That is about the copies alone: about text that exists only
  in the window the page has asked before (native-sign-in.md §12.6), and whoever builds
  this joins the two, so that nobody is asked twice. Signing the device out from
  elsewhere is different: it keeps the copies, read-only (§3.6).
- **A file in use delays a removal; it is never passed over.** Windows deletes no
  file that another program has open. A copy that cannot be deleted whole stays
  listed as being removed, its space is not opened, and the server is not told;
  it is tried again while the engine runs and at each start. A copy that goes only
  because nothing in it is unsent is not deleted in part. When only files of the
  account itself are left (§4.1), the sign-out is done, says that some files are
  still there, and they are deleted in the same way.
- **The server cannot delete anything on a device by itself.** Every signal
  here and in §3.6 and §3.7 takes effect at the device's next contact, and the
  settings pages say so. A device that never connects again keeps its files.

### 3.5 Read-only copies

A copy whose person may not write: every write route of the local engine
answers `403 no_permission` for it, as the server would. The web app decides
from the space's permissions; `role` is for display only, because a custom role
can hold any set of permissions.

The engine makes **no writes of its own** on a read-only copy either: no link
repair, no recovery or maintenance commit. Such a commit could never be sent,
and it would make the copy look as if the person had unsent changes. For the
same reason "unsent" compares trees (§1.4), so a viewer's copy is always clean
and is removed at once when it is released.

### 3.6 When a credential ends

This is the one table of credential endings for both designs. A credential is
an API token (§5.1) or an app's sign-in
([native-sign-in.md §6.3](native-sign-in.md#63-what-ending-a-device-does), which
says what else ends with it). The server gives one of three values, `copies`,
in every refusal of a credential it knows:

- **`keep`**: the copies become read-only and stay, unsent changes included,
  until the account is connected again.
- **`release`**: access was lost. A copy without unsent changes is deleted. One
  with unsent changes becomes read-only, with "Export unsent changes".
- **`remove`**: every copy of the account on this device is deleted, unsent
  changes included.

| What ended it | API token | App sign-in | `copies` |
|---|---|---|---|
| Expired | Its end date passed | Not used for `apps.idleDays`, or past its longest age | `keep` |
| Ended by the person or a site administrator | Revoked | "Sign out" in Devices | `keep` |
| The same, with removal asked for | "Also remove the offline copies on this device" | "Sign out and remove data" | `remove` |
| Signed out on the device itself | The device forgets the token | Revoked by the app | `keep`; the device has already asked and removed them (§3.4) |
| All sessions ended by a site administrator | Goes on | Ended | `keep` |
| Temporary password set by an administrator | Revoked | Ended | `keep` |
| Left the organization, or removed from it by its administrator or by SCIM (`DELETE`) | Revoked, when bound to it | Goes on without that organization's proof; its spaces are `unshared` | `release` |
| Membership suspended, by SCIM (`active: false`) or by an administrator | By SCIM: revoked, when bound to it, and not given back when the suspension is lifted. By an administrator: goes on | Goes on; its spaces are `disabled` (§3.4) | `keep` |
| Organization deleted | Already revoked, when bound to it: an organization is deleted only once its members have left. The row goes with it | Goes on; its spaces are `gone`, and their copies are held (§3.4) | `release` |
| Organization merged into another | Revoked when the person is moved, if bound to the one that went. The row goes later, when that organization leaves the recycle bin | Goes on; the spaces are in the target | `keep` for a person who is a member of the target, otherwise `release` |
| Logout sent by the identity provider (SAML) | Goes on | Ended when that provider was the sign-in. Otherwise it goes on without that provider's proof | `keep` |
| Sign-in provider deleted, or Apple reports that the person stopped using it | Goes on | Ended when it was the sign-in | `keep` |
| Signed in again on the same install | Goes on | Replaced by the new sign-in | `keep` |
| Refresh token used twice | Does not apply | Ended | `keep` |
| Own account deletion asked for (7 days) | Revoked | Ended | `keep` |
| Account deleted by an administrator, still restorable | Revoked | Ended | `keep` |
| Account gone for good: the own deletion was carried out (after 7 days or at once), or an administrator purged it | Deleted | Ended | `remove` |

Rules for all rows:

- **An app's sign-in that goes on** has no ending to report. Its copies of the
  spaces that were lost are released through `unshared` in heads with the reason
  `membership`, so the outcome is the one in the last column. A single space that was
  lost ends no credential; its copy is held for 30 days (§3.4). Spaces that were deleted are `gone`, and their
  copies are held first (§3.4).
- **A merge is not a removal.** The server takes each person out of the merged
  organization with the same call as an ordinary removal. The merge passes its own
  value, so that `release` is not written.
- **The strongest value wins** (`remove`, then `release`, then `keep`). A later
  ending also reaches credentials that have already ended, and only raises their
  value: someone suspended and then removed gets `release`. The person may still
  ask for removal after a credential has ended.
- **Refusals that end nothing** also carry `copies`, always `keep`: a disabled
  account, a suspended membership, an organization that asks for its single
  sign-on, tokens or apps turned off. The credential works again when the reason
  is gone. A person changing their own password ends no credential.
- **Single spaces.** The same answers carry `remove: [space ids]`, the copies on
  this install whose removal was asked for and not yet confirmed (§3.7). They
  are removed whatever `copies` says.
- **An unknown credential never causes a deletion.** An answer without `copies`
  (a malformed token, one the server no longer remembers, another server)
  makes the copies read-only and nothing more.
- **Where it is carried.** For a token: in the body of the `401` or `403` on
  every device route. For an app: in the refused refresh, since an app learns
  there that its sign-in ended. There is no other signal, and none is named
  `wipe`.
- After such an answer the device stops its minute timer. It asks again at
  start, on "Sync now", and at most once an hour, so a removal asked for later
  still reaches it.

### 3.7 Removal by an organization

An organization's administrators see which devices hold copies of the
organization's spaces, and can have those copies removed (owner, 2026-12-21).

- **What they see**, on the web's organization console, never in an app: the
  member, the device's name, the space, the last sync, the unsent count last
  reported, and the state. Only the organization's own spaces are listed, never
  personal ones or another organization's. A member who has left, or whose
  credential has ended, stays listed until the copy is confirmed gone. It is a
  list of copies, not of a person's devices or sign-ins.
- **What a removal names**: the person, the install and one or more of the
  organization's spaces. It needs `tenant.users.manage` and re-verification;
  seeing the list needs `tenant.users.read`. Nothing else on the device is
  touched.
- **At once on the server**: that install cannot fetch, read files of, or apply
  to those spaces, through any credential, and cannot register them again
  (`403 copy_removed`), until an administrator chooses "Allow again". The server
  knows the install by the header `PetalBook-Install` on every request of the
  device (§5.2). A request without it, or with an install that is not registered for
  the space, goes by its credential: it is refused only when the removal was asked
  of every install that registered the space with that credential, as the wrong one
  must not delete what it keeps. Git sends no header, so a fetch by Git goes by the
  credential too; the device asks heads before it.
- **At the device's next contact** it deletes those copies, **unsent changes on
  them included**, and confirms. Until then the console says "Waiting for the
  device to connect", and only after the confirmation "Removed on 21 Dec 2026".
- **The dialog says** that unsent changes will be lost, with the count the
  device last reported and when, and that this does not end the person's
  access. The person is notified (`offline_copy_removal`), with the same
  warning.
- **It reaches the device whatever its credential's state**: `remove` in heads
  while the credential works, and beside `copies` when it is refused. A device
  that connected again with a new token or a new sign-in still has the same
  install id, so it is told when it registers the copy. The device registers each copy
  then, also one whose space is answered `404`. One whose credential had ended before it
  started registers one copy once, and the refusal says what is to be removed.
- It is not a way to end access. A person who is still a member can set up
  another install. Ending access means removing the member, or turning
  `features.offline` off.

## 4. The device side

### 4.1 Where the copy lives

In the engine's data directory (local-spaces.md), one account per folder:

```
<data>/
  local.db                       registry rows gain: account, credential, server space, role, copy state,
                                 last shared commit, unsent count, per-file limit
  accounts/<account>/            <account> = first 16 hex of sha256(server origin, person id)
    install                      the install id: random, made once, never a secret
    credentials/<token id>       secretfile (0600 / DACL), one per token; the app keeps its own (§6.1)
    cache/                       the attachment cache of this account
  spaces/<id>/                   a copy is a space like any other: a Git repository
  state/<id>/                    index, journal, sync state
```

- **An account folder holds several credentials.** A token is bound to one
  organization and names at most 100 spaces, so a person in two organizations
  needs two. Heads is called per credential, not per account.
- **The install id** is sent when a copy is registered (§5.2). The server keys
  copies by person, install and space, so a copy keeps its row, and a pending
  removal its target, when the credential is replaced. After connecting with a
  new credential the device first registers every copy it keeps again.
- A copy has a local id of its own. The registry maps
  `(account, server space)` to it. The engine route `GET /api/copies` lists
  copies with both ids. The account view (§4.3) translates between both ids (page
  ids are the same on both sides). On a phone, where only one account is in a folder
  (§8), a copy has the id of its space on the server, and nothing is translated.
- The system folders and what each platform requires are in §10. One change to
  apps.md §6.3 follows from it (made there): on Windows the data directory is
  `%LOCALAPPDATA%\PetalBook`, not `%APPDATA%`. Roaming profiles would copy
  gigabytes of repositories on every sign-in to a domain.
- **Several accounts on one device** each have their own folder, credential
  and copies. Two accounts may copy the same space, and get two copies. Sign-out
  of one never touches another's copies or local spaces.

### 4.2 The sync loop (`client/copies`)

It follows `client/spaces/remote.go`, which keeps E2's spaces connected, with
these differences:

- **Triggers:**
  - when the app starts;
  - every 60 seconds, with some jitter, while the app runs and the account is
    online (one heads call per credential);
  - 10 seconds after the last local commit in a copy (debounced);
  - when the network comes back (a hint from the shell, §7);
  - 6 seconds after the window's last save to the server in the space, 30 seconds after
    the first one at most, and once more 6 seconds later when that brought nothing new.
    The page says so with `POST /device/api/copies/{space}/saved`; storing a draft does
    not count. The server commits 5 seconds after the last write and gives only what is
    committed, so asking earlier would bring nothing. This is one heads call for that
    copy, however often the page saves;
  - before a space returns to the server (§4.3);
  - by hand ("Sync now").
- **A closed copy is synced by heads, not opened.** Heads compares tips in
  memory. Only a copy whose tip moved, or that has unsent commits, is opened
  for the fetch, then closed again by the idle timer.
- **Offline detection** comes from the engine's own requests: a request that
  cannot connect sets the account `offline`, with no probe traffic of its own.
  An answer counts only when it carries `PetalBook-API: 1` (apps.md §9.6), so a
  network's sign-in page is "offline", never releases or removes a copy, and
  does not count towards the 30 days of a held one (§3.4).
  While offline nothing is retried on a timer except a heads call every 60
  seconds. The shell's network events cut that wait short.
- **Backoff** per copy for failures that are not offline (`5xx`, `429`):
  wait one period, then double it, up to 30 minutes. One success resets it,
  and "Sync now" ignores it. Errors the person must fix (`403`, quota,
  validation) stop the timer for that copy until a sync by hand. A `401` stops
  the minute timer of the credential (§3.6).
- **Where requests go.** Only to the account's configured `https` origin. A
  redirect is not followed with a credential.
- **Concurrency:** one sync per copy at a time (`syncer.mu`). At most two
  fetches per account at once.
- **The state per copy** is `ok`, `syncing`, `offline`, `unsent` (with a
  count), `readonly`, `removed`, `error` or `off`. It is kept in the registry,
  so listing opens nothing. The last result (conflicts) is kept in memory, as
  E2 does.

### 4.3 Online and offline in the window

The window does not change place. Connected, the page asks the server. Not
connected, it asks the engine's **account view** under `/device/api`, which answers
for kept spaces with the server's space ids. When the app counts as connected is in
apps.md §9.6.

- **A page with a server draft, or with text typed since its last file version,
  never moves to the copy**. Its text stays in the
  window's storage and goes to the server by the draft path, also after it was
  closed and opened again offline. Otherwise the server would commit the draft, the
  device would commit a longer one on the same base, and the person would get a
  conflict with their own text.
- **What was just written here is there at once** (`web/src/lib/ownTexts.ts`), before the
  device has fetched it. The window keeps the text of a page with a server draft, and
  that of a page the server has just taken into its file, until the copy has that file.
  Without a connection the lists of pages take title and first words from these texts,
  and a page the copy lacks is added to them. The page opens on its text and can be
  edited. When the copy has a newer file, one that the text was not written on and that did
  not come before it, a text the server had in its file goes: the copy's file opens, to be
  edited, and the text is in the page's history. What the server had of a page that is
  deleted goes with it.
  Pages and folders that were deleted or moved on the server from here are noted too
  (`web/src/lib/sinceDevice.ts`) and applied to the device's lists and pages until the
  copy has that: a deleted page is not there, a moved one is in its new place alone. A
  text the server does not have stays on the device when its page is deleted, and is no
  page of a list. Search, favorites, the folder tree and tables with properties read the
  copy alone, so there a new page appears once it was fetched.
- **A space returns to the server** only after
  `POST /device/api/copies/{space}/settle` has committed its drafts, synced and
  found nothing unsent by the check that guards a removal (`unsentIn`). The unsent
  count is not used, because it leaves out drafts.
- **A page never changes sides while it is being typed in.**
- **All windows of an app are on the same side** (`web/src/lib/deviceCopies.ts`). Any of
  them that finds no connection moves the spaces to the copy and tells the others. One
  window leads, and only that one hands a space back; when it closes, the next one leads.
  - It asks the others first: nobody has typed for 3 seconds, and the device has their
    drafts. After `settle` it asks again whether that is so yet, and what is written in
    the space from the second answer on waits until it is told which side it is, also in
    a window that is minimized or closed right then: its storage has the text.
  - A window that does not answer counts as one in which somebody types, unless the lock
    it holds while it is there shows that it is gone.
  - A window that opens asks for the sides before it reads anything of a space. The
    window's storage notes which spaces are with the device, from the move until the
    hand-back. If the engine does not answer as a window opens, these are not read from
    the server, which lacks what was written here: they are read once the engine answers.
  - A window that is alone leads at once, as on a phone. So does each window of a web view
    without `navigator.locks` or `BroadcastChannel`.
- **A quick note does not wait for the connection to be decided.** Before a note is made in a
  space that has a copy, the page asks whether the server is there. When no answer comes
  within 3 seconds, the space goes to the copy and the note is made there, although the
  connection does not count as away yet. Nothing was sent to the server by then, so the note is
  made once. An answer that comes later has the space handed back as ever. No other limit is
  shorter for this: a slow network has the time it had.
- **An engine that was away is no loss of connection.** On a computer it is a process of its
  own, which is started again. The text stays in the window's storage meanwhile, and once
  the engine answers again it is saved without a key being pressed, also in a window that
  is minimized. The app sends `copies.changed` when the engine is there again. One request
  without an answer does not mean that it is away: the page then asks for the list of
  copies, and only if that is not answered either does it count as away. A write that
  fails again and again is therefore tried less and less often.
- **An engine that stays stopped is said.** The app starts it again after 1, 2, 4 and 8
  seconds without a word, and then gives up until a person asks for it. The page hears that
  from `/device/api` (`503` with `stopped`) and says it in the row above the app, in the words
  of this computer's own pages ("PetalBook is not responding"), with Restart
  (`engine.restart`). It does so only where it matters: with a space on the device's side, or
  without a connection. It comes before "Not connected". What was written stays in the
  window's storage and is saved after the restart.
- If the server refuses the changes, the space stays on its copy and says why.
- The last answers for session, settings, preferences and the space list are kept on
  the device, so the app starts without a connection.

What a person can do without a connection, on the desktop, once this is complete:

| Yes | No |
|---|---|
| Start the app | Sign in, sign up, account and security settings |
| Read, write, create, move, delete pages in kept spaces | Open spaces not kept, except pages opened before, which can be read and edited (apps.md §9.5) |
| Search kept spaces | Search others |
| See older versions on the device | Every older version |
| Add pictures and files | Attachments not yet downloaded |
| See, add, tick and remove to-dos of kept spaces and those with no page (docs/api.md, "To-dos") | To-dos of other spaces |
| Use this computer's own pages | Share, invite, publish, import, export |
| Save unsent text as files | Templates, types and views of a kept space (§2.4) |

Everything in the right column says "Available when you are online".

Without the app, with a personal token, the engine serves the copies in the local
place, and the person opens it in the browser.

### 4.4 The index

The device builds its own index from the work tree, as for any local space.
The server's index is never shipped:

- **First copy:** one full build in the background. The space shows
  `restoring` with phase `indexing`, as the server does, and lists and search
  work once the build is done.
- **After a fetch:** only the changed files are indexed, as E2 does.
- **After an app update that changes the index version:** a rebuild from the
  work tree, with no network.
- **Drafts:** a copy's search covers the drafts stored in that copy; those on
  the server are found when online.

## 5. The server side

### 5.1 Who may call these routes

- **Personal API tokens with `access: write`.** A read token is
  refused (`403 token_scope`). Tokens already exist, name their spaces (at most
  100), are bound to one organization, are listed and revocable. This makes the
  device side buildable and testable before native sign-in, and it lets a
  person run `petalbook-engine --data` with server copies and no desktop app,
  which the owner allowed on 2026-12-21 (§12).
- **What else such a token reaches.** The space routes, as any write token
  does, and `GET /api/meta`, `/api/session`, `/api/spaces` and `/api/search`.
  The token page says so: a token kept on a device is worth more than its
  copies.
- **The app's sign-in** ([native-sign-in.md](native-sign-in.md)). S1 accepts it from
  the start. Its access token gets the second audience that apps.md §9.3 names:
  these routes, and only these, besides the window's session and the device routes.
  All of them call one credential interface.
- **How it is sent.** `Authorization: Bearer` on every route, and HTTP Basic on
  the two Git routes only (§1.2). A browser session is refused on all of them.
- **Every request** is held to the person's permission in the space
  (`SpaceRead` for heads, info, fetch and files; `SpaceWrite` for apply) **as a
  member of it**: an administrator's way into spaces they are not a member of
  does not count. It is also held to the organization's gates (single sign-on,
  `features.tokens` for tokens, a disabled account) and the
  minimum client version (apps.md §10, `426 client_too_old`). A space the
  credential does not reach answers `404`. The route table in
  `internal/api/routes.go` names the permission of each route, as for every
  other route.
- **`features.offline` closes only what brings content to a device:** info, fetch,
  files and new copies. With it off, heads still answers (`off`), and staging and
  apply are still accepted, so that changes already made reach the server (§3.4).

### 5.2 Routes

All under `/api/app/`, all needing a credential (§5.1):

| Route | Purpose |
|---|---|
| `GET /api/app/copies` | `{"copies": […]}`: what this credential may copy: id, name, whether it is the personal space, role, permissions, organization, sizes (§3.1), attachment backend, state |
| `POST /api/app/copies/heads` | Body `{"spaces": [{"id", "unsent"}]}`, at most 100. Answer `{"spaces": [{"id", "tip", "role", "state", "reason"}]}`. `tip` may be `null`; `reason` comes with `unshared` (§3.4). The states are below |
| `GET /api/app/copies/{space}` | What opting in needs: name, branch, sizes, the attachment backend, the per-file limit, the role and permissions, the organization |
| `PUT` / `DELETE /api/app/copies/{space}` | The device says it now keeps, or no longer keeps, a copy. `PUT` takes `{"install", "deviceName"}` (§5.3) and answers `403 copy_removed` while a removal holds |
| `POST /api/app/copies/removed` | `{"install", "spaces": […]}`, or `{"install", "all": true}` after `copies: remove`. The device confirms a removal. It is the only route a known credential that has ended or is refused still reaches. Repeating it answers the same. An app whose sign-in has ended confirms with its receipt instead (native-sign-in.md §9.6) |
| `GET …/git/{space}/info/refs`, `POST …/git/{space}/git-upload-pack` | Fetch (§1.2) |
| `PUT` / `HEAD /api/app/blobs/{sha256}` | Stage an attachment (§1.3) |
| `POST /api/app/spaces/{space}/apply` | Write (§1.3) |
| `GET /api/app/spaces/{space}/changes` | What changed since a commit, for a device without Git (§8) |
| `POST /api/app/spaces/{space}/files` | Attachments by path or id, batched (§3.2) |

| State in heads | Meaning | The copy |
|---|---|---|
| `ok` | May be read and written, evicted or not | Syncs |
| `readonly` | May be read, not written | Read-only; still fetches |
| `off` | `features.offline` is off | Sent, then removed (§3.4) |
| `disabled` | The space or its organization is disabled, the person's membership is suspended, or the organization is closed to the credential (its sign-in rules, its terms) | Read-only until that is lifted |
| `restoring` | Archived, or being brought back | Stays; fetches when it is back |
| `unshared` | Access lost; the space is there. Only to a person with a row in `offline_copies` | By the reason: released, or held for 30 days (§3.4) |
| `gone` | The server does not know the space: deleted, or missing after a restore | Held for 30 days, then removed (§3.4) |
| `remove` | An administrator asked for its removal | Deleted and confirmed (§3.7) |

**The tips** come from a map in memory, updated by every commit and pull. After
a restart it fills as spaces are used; for a space not opened since, heads reads
its ref from disk without opening it. An evicted space has no ref to read, so
its `tip` is `null`. `null` means "unknown", never "changed".

For the person and for administrators, by session:

| Route | Purpose |
|---|---|
| `GET /api/account/tokens` | Each row gains `copies`: the spaces kept with it, the last sync, the unsent count and when it was reported |
| `DELETE /api/account/tokens/{id}?copies=remove` | Revokes, and asks for removal. Also accepted for a token that has already ended. With `copies=remove` it answers `reverify_required` unless the session is fresh; a plain revocation asks for nothing, as now |
| `GET /api/admin/offline-copies` | The organization's list (§3.7), paged, filtered by member and space |
| `POST /api/admin/offline-copies/remove` | `{"user", "install", "spaces"}` |
| `POST /api/admin/offline-copies/allow` | The same body: "Allow again" |

**Every request names its install** in the header `PetalBook-Install`, as `PUT` does in
its body. Several installs may use one token, and nothing else tells them apart. It
opens nothing: what may be read is decided by the credential. An install that nobody
registered is judged like a request that names none, so that a made-up id gets round no
removal and a device that lost its id still hears one.

**Heads in parts.** A device with more than 100 copies asks in parts. When the server
refuses a later part, the device does what the answered ones say, and asks for the rest
when `Retry-After` says, not for all of it again. When the rest is refused once more
without anything new, the device waits as after any failure and then begins with the
first part, so that a removal of an answered copy is heard while a later part fails.

The exact forms of heads, `changes` and `apply` are in docs/api.md, "Offline copies:
the routes of a device".

### 5.3 State, in the baseline schema

The schema is edited in place, with no migration (v0 rule), on SQLite and
PostgreSQL:

- **`offline_copies`**, keyed by **`(user, install, space)`**. Its other
  columns are attributes: `tenant` (the space's), `credential_kind` and
  `credential` (a token's id, or an app's device id), `device_name`, `created`,
  `last_fetch`, `unsent` and when it was reported, and the removal (asked for,
  by whom, when, confirmed). An index on the credential serves the refusals of
  §3.6, and one on the tenant serves the organization's list.
  - It is written by `PUT …/copies/{space}`, at most once an hour by a fetch,
    and by heads when the unsent count changed.
  - The row survives a new token, a new sign-in and a new device record: the
    next `PUT` only changes its credential.
  - It follows a space that moves to another organization.
  - **A removal has no time limit of its own.** It holds until an administrator
    chooses "Allow again", and stays pending until the device confirms. A token
    may never expire, and an install may connect again years later with a new one,
    so any limit would let the copy sync again. Only when the account or the space
    is gone for good does the row go, 400 days after that.
  - The space and the organization are not foreign keys, so the row outlives them.
    A purge of the person erases the device name, and the tombstone stays while a
    row names it (native-sign-in.md §10).
- **`api_tokens` gains `end_reason` and `end_copies`**, the reason and the value of
  §3.6. Today a revoked token has only a time, so a removal from an organization
  and a temporary password look the same. Every statement that sets `revoked`
  sets both, and its caller must name the reason. A later ending raises
  `end_copies` on rows that have already ended. A token that only expired has
  neither, and is answered `keep`. Pending removals are not copied here while the
  row exists: they are read from `offline_copies`.
- **`credential_ends`**: `(secret hash, token id, person id, organization, reason, copies,
  ended, until)`. Rows of tokens disappear: the 90-day sweep and the purge of an account
  delete them, and the end of an organization does so by cascade (for a merged one,
  when it leaves the recycle bin). The reason and the value would go with them. So
  a row is copied here, in the same transaction, **before any token row
  disappears**. It has no foreign keys, and nothing about the person but the id,
  which names nobody once the account is gone. The person id lets a later purge
  raise the value; the token id finds the copies that a confirmation is about. It
  keeps the strongest value. Pending removals are not in it: they are read from
  `offline_copies`, whose rows outlive the token's. It is kept for 90 days, or
  for 400 when its value is `remove` or a removal is pending, and in any case while
  a deleted account can still be restored. App sign-ins do not use it: their ended
  rows are kept as long (native-sign-in.md §6.3).
- **Nothing for applies**: the commit is the record (§1.3).

### 5.4 Rate limits (`internal/ratelimit`, string keys)

| What | Limit | Key |
|---|---|---|
| heads | 40 a minute: all the copies a person may have (2,000), twice | credential |
| list; info | 6; 60 a minute | credential |
| register and give up a copy | 300 a minute together | credential |
| confirm a removal; asking with a credential that is refused | 30 a minute | credential |
| files | 30 a minute | credential + space |
| fetch | 30 a minute per space; 2 at once per person; site cap (§1.6) | credential + space; person |
| apply | 10 a minute per space | person + space |
| staging | 1 GiB at once, 4 GiB a day (§1.3) | person |

Beyond a limit: `429 rate_limited` with `Retry-After`. The device's backoff
takes the larger of the two.

**A known credential that has ended does not count as a failed token.** Ten
failed tokens a minute block an address today. One revoked device that keeps
asking would then block everyone behind the same address. Unknown secrets still
count.

### 5.5 Audit and notifications

Audit kinds (`internal/auditlog/kinds.go`):

- `offline_copy_added` and `offline_copy_removed`: `space`, `device` (the name),
  `via` (`person`, `admin`, `access_lost`, `feature_off`).
- `offline_copy_removal_requested`: an organization's administrator asked
  (§3.7); `space`, `device`, `user`.
- `device_wiped`: **the one kind for a completed removal of everything an
  account kept on a device**, whether it was signed in with a token or by the
  app (native-sign-in.md §6.5). It is written when the device confirms, not when
  the removal is asked for, and no row per copy is added. For a token the
  request is the existing `token_revoked` row, with `copies: "remove"`.
- Rows about an organization's space go to that organization's log.
- Applies are not audited: each is a commit with its author, like every write.
  A refused apply is a log line with its reason, not an audit row.

Notification kinds: `sync_conflict` (§2.3) and `offline_copy_removal` (§3.7),
both to the person only.

### 5.6 Quotas and metrics

- **Quotas:** an apply is a write, and is held to the space, person and
  organization quotas and the per-file limit like an upload. Staging does not
  count. A copy costs the server nothing to store.
- **Metrics:** the server counts in memory and writes the counters every minute
  to `tenant_usage_daily` (`internal/usage`). New counters: fetches, fetch
  bytes, `upload-pack` time, applies (fast path and merge path), conflicts,
  refusals by code, `429`s. They are shown with the others in the site's
  overview. Prometheus is not added here.

### 5.7 What this design and native sign-in agree on

The same list is in native-sign-in.md §6.4.

- One removal contract: `copies` for the credential and `remove` for single
  spaces, with the table in §3.6. Apps get both in the refused refresh.
- Copies are keyed by person, install and space. A sign-in or a device record
  may change without losing them.
- One audit kind, `device_wiped`, for a completed removal of a device's data.
- An app's access token reaches `/api/app/copies`, `/git`, `/blobs` and
  `/spaces`; write tokens are accepted there too.
- A credential enters a space only as a member of it.
- The device side does not wait for native sign-in; the server side follows it.

## 6. Security

### 6.1 The credential

- Without the app: a personal token in `accounts/<account>/credentials/`, written by
  `internal/secretfile` (mode 0600, or a DACL on Windows), behind the
  `CredentialStore` interface, scrubbed from logs and errors (as E2's
  credentials are). With the app, the refresh token stays in the shell's
  `safeStorage` (apps.md §8.4). The engine gets only short-lived access tokens
  from the shell over the launch-secret channel and holds them in memory.
- **Scope:** an app's access token reads the spaces the person may read and
  writes by apply, nothing else besides the window's session and its own device. It is
  refused on every other `/api` route, and an OAuth token of another audience is
  refused here. A personal token reaches more (§5.1).

### 6.2 Devices

- **Today** the settings have a Tokens page and a Security page, and no list of
  one's own sessions. The Tokens page gains, per token, the copies kept with it,
  when it last synced and the unsent count it last reported. Native sign-in adds
  Devices to the Security page.
- **Revoke** has one option: "Also remove the offline copies on this device"
  (`copies=remove`, §3.6). It asks for re-verification, as "Sign out and remove
  data" does for an app (native-sign-in.md §6.2): someone at an unlocked browser
  could otherwise destroy unsent work. The dialog first shows the unsent count the
  device last reported, and when.
- **Organization administrators** see and remove copies of their organization's
  spaces (§3.7). They still get no list of a person's devices or sign-ins.

### 6.3 At rest

As decided on 2026-11-23: no encryption by the app. The system's disk
encryption covers the copy (FileVault, BitLocker, LUKS; on phones the
system's file protection, §10). The offline settings page says so, in one
sentence, beside "Remove all offline data". A removal is a request to the
device, not a protection of the files on its disk.

### 6.4 Hostile content

From the server, or from a device:

- **On the device**, every Git process goes through `gitstore`'s runner and
  the allow-list of `safegit.go`: `core.hooksPath=/dev/null`,
  `GIT_CONFIG_NOSYSTEM`, a global configuration of `/dev/null`, and no
  `--upload-pack`, `--exec` or `ext::` transports. A fetched repository's
  `.git/config` is the device's own, never the server's (Git does not
  transfer configuration). Fetched files are checked out by the engine, which
  already refuses paths that escape the space, `.git` entries and case
  clashes (`sync_case`). One addition: names Windows cannot store (`CON`,
  `aux.md`, `a:b`, a trailing dot or space). A copy whose tip holds such
  names is refused when it is made, with the list ("Rename these on the
  web"). When they come later, a device that cannot store them (Windows; macOS
  for names that differ only in case) takes nothing in until they are renamed,
  says so, and still sends what is written on it. The names the engine makes need a fix: `page.FileStem` checks the whole
  stem against the reserved names, so "CON.backup" and "aux.notes" get through,
  and Windows refuses both. E1a corrects it.
- **On the server**, the apply never runs Git on the device's data: files are
  checked as bytes (§1.3), then written by the write path. `upload-pack` runs
  under the same runner, with hidden refs and no lazy fetch. Pack bombs do not
  apply, because no pack is received.
- **Markdown is rendered by the same web app with the same sanitizer and the
  same CSP** everywhere, so a page that came from a device is no more
  dangerous than one typed on the web.

## 7. Bridge additions (apps.md §7.2)

| Name | Kind | Payload | Result | Without it |
|---|---|---|---|---|
| `copies.list` | call | none | `[{space, state, unsent}]` | Hidden |
| `copies.set` | call | `{space, keep: bool, sure?: bool}` | none; rejects with `code: 'unsent'`, and removes nothing, when the copy may be the last one of a change. With `sure` the person was told, and it rejects the same way when something else is there by now (docs/api.md, "What a person has deleted"). Rejects with `code: 'disk_full'` when the engine says so (docs/api.md): the page then asks to free up space. Any other code reads as `failed` | Hidden |
| `copies.changed` | event | `{space, state}`, to every window of the account; without members when it is about the engine itself: it is there again, or stays stopped | | |
| `engine.request` | call | `{method, path, headers, body}`: a write below `/device/api` | `{status, headers, body}`, as the engine answered | The page sends it with `fetch` |
| `account.signOut.export` | listed only | | The shell takes `changes: 'export'` of `account.signOut` | "Save as files" is not offered |
| `account.signOut.cancel` | call | none | none, at once. The `account.signOut` that is under way ends with `code: 'canceled'` and the person stays signed in, or as it would have when something was deleted already | Stop cannot be pressed while the shell signs out |
| `account.signOut.everything` | listed only | | The shell takes `everything` of `account.signOut` (apps.md §7.2) | An account whose database is damaged stays on the device |
| `account.signOut.leave` | listed only | | The shell takes `changes: 'leave'` of `account.signOut` (apps.md §7.2) | Whoever has content of a newer version of the app on the device cannot sign out until the app is updated |
| `engine.restart` | call | none | none, once the engine that stayed stopped is there again; rejects when it is not | The row has no Restart |
| `copies.export` | call | `{space}` | none, once the changes of that space that were not sent, and the texts kept beside it, are saved as files where the person chose; rejects with `code: 'canceled'` when they chose nothing, and with another when it failed | The page says nothing of texts kept beside a space |
| `net.changed` | event | `{online}` | | `navigator.onLine` |

- A page uses the engine, on a phone and on a computer, when the shell lists both
  `copies.set` and `copies.changed`, and the engine answers `GET /device/api/copies` (docs/api.md,
  "Kept spaces on a device"). It asks the engine for the list, not `copies.list`.
- `engine.request` is for a web view that hands the app no body of an intercepted
  request, as Android's. Reads always go with `fetch`.
- `account.signOut` gets `changes` from a page that uses the engine. `send`: nothing is
  left, and the shell rejects with `code: 'unsent'` when something is. `export`: the shell
  saves the changes as files first, and rejects when that was not done. `discard`: the
  person chose to delete them, and the shell rejects with `code: 'unsent'` when something else is
  there by now. After `unsent` the page asks the person again, each time, also when it
  found nothing itself: the app may have texts of a space that is on no list. With a network
  on which nothing moves `send` can take minutes, so the person can end it
  (`account.signOut.cancel`), as they can the sending before it.
- Changes of a kept space cannot stay at a sign-out, as the space goes with it. The question says so and does
  not show "Keep on this device" for them. "Save as files" is there also when other texts were not sent
  (a draft in another space, a quick note, a to-do), if the shell lists `account.signOut.keep`: the page
  then calls with `keep: true` and `changes: 'export'`, and those texts stay on the device.
- Texts kept beside a space (`aside`, docs/api.md) are deleted 30 days after the person was
  told of them, so the page tells of them only where `copies.export` is listed. It reports
  them as told when the message is put away or `copies.export` has answered; an export alone
  does not count, since the person may not have got the files.

They are added calls and events, so the bridge major stays 1. The desktop's account window
lists them all but `engine.request` and `net.changed`. The window does not change place,
so no call hands a page over.

## 8. Phones: what carries over

- **Built on the device side, independent of Git:** the apply (files and
  ids), the blob staging, the heads call, the attachments route, the
  credential handling, conflict display, the bridge calls. A phone engine
  uses them unchanged.
- **Mobile data.** The app tells the engine whether the network is metered
  (`Engine.Metered`), and the engine decides what waits; the app sends every
  request all the same. While it is, the first copy of a space does not begin, one
  that runs stops and later goes on from what it has, and the space says
  `waits_for_wifi`, which is no failure. One with every file here is finished all the
  same, and one with something written that is not sent does not wait. Later syncs send only what changed and go
  on, as does sending what was written. An attachment is fetched only when a
  person opens it, so none has to wait. A person allows mobile data by the app not
  calling the network metered.
- **The engine for phones reads** (`client/phone`); writing on a phone is not built.
  Until an app has it, the phone keeps no copies and does not show the switch, and
  pages opened before can be read and edited (apps.md §9.5).
- **One folder for each account.** On a phone the engine is opened for one signed-in
  person of one server, and everything of theirs is below one folder: the state
  (`local.db`), the spaces, what is not sent, the attachments. Two accounts share no
  file and no search. The desktop keeps one state for all of them, since its window
  shows them together.
  - **Signing out asks about what is not sent.** The app says what the person chose:
    send first, export, or discard. Without a choice, or when something is left that
    the choice does not cover, nothing is deleted and the engine goes on. Pages,
    deletions, drafts, a change without an answer, and files that were taken out of
    the space and kept all count, and what cannot be read counts too. The same holds
    for an account that is not open (`Forget`), but nothing can be sent from it. An
    export needs no network and no access to the space, and goes to a folder outside
    of the accounts. A space whose access was taken away is exported in the same way
    (`Export`) before it is removed.
  - **Then it deletes the folder.** A mark is written in it first, then it gets
    another name, then it goes. A sign-out that is cut off is finished by the next
    start, or by `Forget`. It works without a network; the server is told if it
    answers within three seconds. Until the folder is gone the account cannot be
    opened again, so nothing of a new one goes with the old.
  - **No token is written.** The engine asks the app for one when it sends a request
    and keeps it in memory.
  - **A token is used once the server has said whose it is.** One of another person
    stops the account (`other_person`), and nothing is taken in with it. When a token
    is refused before that, the copies become read-only at most, whatever the refusal
    says of them: it may be about another person's. What is to become of this
    person's the app hears in the refused refresh (§3.6), and passes on.
  - **Every start registers the copies again**, and so does a sign-in that goes on
    after it had ended, or that the app says is new. The engine cannot tell a new
    sign-in from another token of the same one, and a new one is told of a removal
    (§3.7) only for what was registered with it. It is one request for each copy.
    That it is still to be done is written down, so it goes on after a failure or a
    start.
  - **A sign-in that cannot be read yet**, before the first unlock after a start, is
    no end of it: nothing is concluded, and the engine goes on after the unlock.
- **A copy without Git is taken in small steps**: about 1 MiB of text or 200 files at a
  time, each of them whole on the disk before the next. What was taken stays when the
  answer breaks off or the app is stopped, and the next request goes on after it. The
  copy is said to be complete, and pages are taken away, only when the last part is
  there with its last line.
  - When the server does not know the commit of a part any more, the part is begun
    again once. After that it is waited as after any failure.
  - The first copy is a space to open only when it is whole.
  - It needs four times the space's text free, and 1 GiB beside that. Below 64 MB free
    nothing is taken in, and what is here stays readable.
- **In the background** the engine is paused: what is asked is cut off, a step that is
  being written ends, and nothing begins. That is no failure, and adds nothing to the
  time before the next try. Pages can be read meanwhile.
- **The interface reads through `/device/api`.** The app hands the request to the engine;
  nothing listens on the network. Only `GET` and `HEAD` are answered until writing is
  switched on (`Options.Writes`), and neither cookies nor credentials are passed on. The
  routes, what may be written, the state of the copies and `settle` are in docs/api.md,
  "Kept spaces on a device".
- **The read is `GET …/changes`**, because a phone has no Git (decided 2026-12-23).
  The desktop goes on fetching with `upload-pack`.
  - The device says which commit it has and gets the files that differ, with the text
    of pages, in parts of at most 32 MiB. The engine computes it
    (`space.Space.Changes`) from the same commit a fetch is shown: never one the
    provider may still refuse.
  - Every part ends with a line that says so. Without it nothing is taken for
    complete.
  - After the server went back to an older state, `follows` is false, and the device
    compares ids (`contents=none`). The device also asks for the commits of the
    answers to its own changes: a server that lacks one of them went back too, even if
    it still has the commit of the copy. What is replaced then is kept beside the
    copy, since this may be the last device that has it. It is told of once, is in the
    export, and goes 30 days after that, never before it was shown.
  - The phone keeps for each page the commit, path and blob the server had it at, and
    computes blob ids itself (`sha1("blob <n>\0" + bytes)`). That is the `base` of
    each file in `apply` (§1.3), so writing works without Git, and without having all
    of the space from one commit.
  - A phone has no local history; online it shows the server's.
- **Nothing the server refuses holds back the rest of a space.** A phone sends in
  parts, each a change of its own, and what belongs together stays in one part. After a
  refusal it first asks by the change's id whether the change was made. If not, the
  named file is held with its reason and the rest goes; when no file is named, the part
  is halved until the file is found. Without room at the server everything stays and
  only deletions go. An edit whose base the server does not have begins again from what
  the server has (`filestore.Rebase`). docs/api.md has what the page is told.
- So the desktop paints phones into no corner. The protocol never asks a
  device for a Git object, and the merge lives in `engine/merge`, which knows
  no Git.

## 9. Slices and pull requests

Each slice is reviewed before merge and starts with failing tests. State tests
run on SQLite and PostgreSQL. One slice at a time edits the server's schema. The
slices of the sign-in and of the window (A1, A4, A6b, N1, DS4) are in
[native-sign-in.md §15](native-sign-in.md#15-milestones-pull-requests-and-parallel-work).

| | Repository | What | Waits for |
|---|---|---|---|
| **D0** | Core | This design and native-sign-in.md, corrected together | |
| **E1a** | Core | Engine: the `upload-pack` form and its keys, refs advertised under the committer's lock, streamed output, the bitmap form (off), the check for portable names, the `FileStem` fix | |
| **E1b** | Core | Engine: the join options of §2.2, `conflict_of`, `Space.Apply` and `FindApplied`, no service writes on read-only copies | |
| **E2a** | Core | `client/copies` without routes: account folders, install id, several credentials, the sync loop, settle, the attachment cache, export, and a test upstream that serves `upload-pack` and runs `Space.Apply` | D0, E1a, E1b |
| **C1** | Core | The contract: `api.md`, types, fixtures, the notification kinds of both designs, `conflictCopies`, the `conflict_copy` check, the account view and `settle`, whether an organization allows copies | D0, E1b, A1 |
| **E2b** | Core | The local engine's `/api/copies` routes; read-only and `copy_setting` refusals; what the switch of the first view needs (§3.1). Merges with S1's paired change | C1, E2a |
| **E2c** | Core | The engine's account view under `/device/api`, and `settle` (§4.3) | C1, E2a |
| **S1** | Server | Reading, access and removal: the device routes except staging and apply, `offline_copies`, the reason and value on `api_tokens`, `credential_ends`, the organization's list and removal, `features.offline`. Accepts tokens and the app's sign-in | C1, A4 |
| **S2** | Server | Staging and apply | S1 |
| **W1** | Core (web) | The conflict interface of §2.3 and the Offline page of the local place | C1; final check after E2b |
| **W2** | Core (web) | Copies per token, and the organization's Offline copies page | S1, W1, A6b |
| **P2** | Core | The contract for phones: `changes`, a base for every file of `apply` and an answer that names every file, the reason in heads, the number of the form | E1b, E2a |
| **P4** | Core | Phones keep spaces to read: copies without Git, the 30 days for a space that was lost, pause and resume, `client/phone` | P2 |
| **P3** | Server | `changes` beside the reading routes of S1. S2 takes `apply` in the form of P2 | S1, P2 |
| **X1** | both | End to end with real engines, and the measurements that set the caps and decide on bitmaps | S2, E2b, W1, W2 |

- **The device side is built on personal tokens and does not wait for sign-in.** On
  the server, S1 and S2 follow A4. Order there: A2, A3, B1, A4, S1, S2.
- **The app's own use of this** comes with DS4: the switch in the introduction,
  `copies.*` and `net.changed`, and server and copies in one window
  (§4.3).
- **The branches that share files with C1, W1, W2, S1 and S2 are merged**:
  deletion of one's own account and the address-first sign-in (Core #206, Server
  #331), and the to-do reminders (Core #207, Server #333).
- **Lists both repositories compare.** C1 adds setting names and notification
  kinds. The registries, the error codes and their texts change in a small Core
  change paired with each server slice and merged just before it.

The tests that decide whether this is safe to ship: two devices with crossed
edits, one of them without Git; a kill at every stage of §1.4; a device back after nine days with its
apply row swept; a rewound server; every row of §3.6 with and without unsent
changes, asked while the token's row exists and again after it is gone; a
suspension that is lifted; a merge, before and after the recycle bin is purged;
a removal still waiting after 14 months for a token that never expires; a space
the server does not know for 30 days, with a date that jumps, and one it knows
again before that; an
organization's removal confirmed after the account was purged; an apply with
`features.offline` off; the removal of one of two spaces on a credential that
has expired, was revoked or is refused, and after connecting again with a new
one. Two more for the window (§4.3):

- type, wait until the draft is stored, cut the network, type on the same line, wait
  3 minutes, reconnect: one page, no conflict copy;
- type offline, reconnect within a minute, open the page at once: the new text is
  there.

## 10. Platform and store requirements

What each platform's rules mean for copies. Sources marked *read 2026-12-21*
were read on that day. The others are cited from their documentation and are
**to verify** when that platform's shell is built.

| | Where copies live | Backups | Background sync | When the app is removed |
|---|---|---|---|---|
| **macOS** | `~/Library/Application Support/PetalBook`. If shipped through the Mac App Store, App Sandbox is required (guideline 2.4.5(i), *read 2026-12-21*), and the same API path resolves inside the app's container `~/Library/Containers/<bundle id>/Data/…`. The bundled `git` must then be a signed helper that inherits the sandbox (**to verify**). The first release is Developer ID and notarized (apps.md S3), with no sandbox required | Time Machine backs it up like the person's other files; not excluded | Only while the app runs (no launch agent) | Not removed by dragging to the Trash. "Remove all offline data" in the app |
| **Windows** | `%LOCALAPPDATA%\PetalBook` (§4.1), never Roaming. In an MSIX package (Microsoft Store), new files under AppData are written to a private per-package location and **removed on uninstall** (Microsoft, "Understanding how packaged desktop apps run on Windows", *read 2026-12-21*) | File History as the system has it | Only while the app runs | NSIS: the uninstaller offers to delete the data; MSIX: removed by the system |
| **Linux** | Data `$XDG_DATA_HOME/petalbook` (`~/.local/share`), the attachment cache `$XDG_CACHE_HOME/petalbook` (`~/.cache`), per the XDG Base Directory specification. Flatpak or Snap later map these into their sandboxes | The person's own | Only while the app runs | `.deb` and AppImage never touch home folders. "Remove all offline data" in the app |
| **iOS / iPadOS** (later) | The app's container, `Library/Application Support` | Copies and unsent changes are marked `isExcludedFromBackup`, again at every start (decided 2026-12-23: no backup of either). The cost, said plainly: a phone lost before it was online takes its unsent changes along, so their number stays visible | `BGAppRefreshTask` for heads and small applies, `BGProcessingTask` for larger work; the system decides when, and gives about 30 seconds to the first (**to verify**). App Store guideline 2.5.4 limits background services to their purposes (*read 2026-12-21*). Sync mostly at launch and in the foreground | Removed with the app |
| **Android** (later) | `getNoBackupFilesDir()` for copies and unsent changes, `getCacheDir()` for attachments | Excluded from Auto Backup by those folders, which also avoids its 25 MB per-app limit (Android, "Back up user data with Auto Backup", *read 2026-12-21*) | `WorkManager` with a network constraint. Doze defers it to maintenance windows and suspends network access. No request for a battery-optimization exemption, which Google Play forbids unless the app's core function needs it (Android, "Optimize for Doze and App Standby", *read 2026-12-21*) | Removed with the app |

**Storage disclosure.** The offline settings page shows each copy's size, the
attachment cache, and the total, with "Remove" per copy and "Remove all
offline data". Store privacy labels (Apple's privacy details, Google Play's
Data safety form) say that content is stored on the device and synced to the
official server.

**Deletion.** Account deletion in the app is required by App Store guideline
5.1.1(v) and by Google Play's account deletion policy (in the app and on the
web; *read 2026-12-21*). When an account is deleted:

- when the person chooses "Delete now" on a device, that device warns about
  unsent changes first and removes the account's copies at once;
- other devices remove theirs at their next contact (`copies: remove`, §3.6).
  During the 7 days in which the deletion can still be canceled, they keep them
  read-only;
- signing out on the device removes the account's copies (§3.4).

**Files on phones.** iOS Data Protection: copies use "complete until first
user authentication", so that background sync can read them while the phone
is locked after its first unlock (**to verify**). Android's file-based
encryption covers app storage by default.

Sources:
[App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/);
[Optimizing your app's data for iCloud backup](https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup);
[BGTaskScheduler](https://developer.apple.com/documentation/backgroundtasks/bgtaskscheduler);
[MSIX: how packaged desktop apps run](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes);
[XDG Base Directory specification](https://specifications.freedesktop.org/basedir-spec/latest/);
[Android Auto Backup](https://developer.android.com/identity/data/autobackup);
[Doze and App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby);
[Google Play: account deletion](https://support.google.com/googleplay/android-developer/answer/13327111).

## 11. To verify while building

- That the Git in the shipped image honours `GIT_NO_LAZY_FETCH` in
  `upload-pack`, and the error a device gets for a missing old blob (E1a).
- Protocol v2 `fetch` with `allowAnySHA1InWant` and hidden refs: that hidden
  refs are not advertised, and that lazy fetches by blob id work (E1a).
- The cost of the first copy of a 50,000-page space, with and without
  bitmaps, and of many first copies at once (X1).
- How long a large apply holds the space's lock (X1).
- macOS App Sandbox and a bundled `git` helper; iOS backup exclusion and file
  protection; `BGAppRefreshTask` time (each with its platform's shell).

## 12. The owner's answers

Given on 2026-12-21. Nothing here is open.

1. **Which spaces a new device keeps:** the personal space, through a switch on the
   first view after sign-in that is on by default and shows the size, and all others
   chosen per device, with the size shown first (§3.1). The personal space is the
   one most used offline, but a large one must not use data and disk unasked.
   Organization spaces may be large, and are the organization's data.
2. **Organization administrators** may see which devices hold copies of the
   organization's spaces and have those copies removed (§3.7). Only the
   organization's copies are removed, never the person's other data. Unsent
   changes on them are lost, and the dialog says so.
3. **A personal API token may be used to keep server spaces offline without the
   app** (`petalbook-engine` alone, a script, a machine without a screen), for
   tokens with `write` on the spaces they name, under the same switch and limits
   (§5.1). The app's own sign-in stays the way the app works.
