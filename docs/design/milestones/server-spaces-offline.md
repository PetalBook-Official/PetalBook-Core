# Server spaces offline: the build design

English | [简体中文](server-spaces-offline.zh-CN.md)

Status: proposal, 2026-12-21. Nothing here is built. This document turns
[apps.md §9.3](../apps.md#93-then-after-s-server-spaces-offline-on-desktop)
into a buildable plan. It is step 2 of the owner's app order of 2026-12-20:
(1) merge the open pull requests and cut a Core release, (2) offline copies
of server spaces, (3) sign-in for native apps, (4) the desktop shell. It
keeps every decision of apps.md and changes one detail of §9.3, for reasons
given in §1: the write is a set of files, not a Git bundle.

What it relies on, already built: the client-only engine (E1), several spaces
in one engine (local-spaces.md), two-way sync with a person's own repository
(`Space.Sync`, `engine/space/sync.go`), the per-page three-way merge
(`engine/merge`), the `gitstore.Store` interface, partial clones and the
attachment cache (storage-and-sync.md §4.5), and `--app-launch` and `--git`.

Decided by the owner and taken as given here:

- Server spaces in the app must work offline (apps.md §13, 2026-12-03).
- Offline is for the apps only; the web keeps no copies (apps.md §1).
- Offline data is not encrypted by the app, it is cleared on sign-out, and an
  administrator can allow or forbid offline copies per organization
  (2026-11-23).
- Apps carry no administration. Crash reports are sent only when the person
  presses a button. Linux is in the first release.
- Every platform meets its store and OS rules (2026-12-21; §10 here).

Words used below: a **copy** is a server space kept on a device. The
**server** is the official server. The **device** is the engine on the
person's machine. The **tip** is the commit the space's branch points to on
the server.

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
   join step), so in the common case the server only writes. The server
   merges only when its tip moved between the device's fetch and the apply.
   It merges under the space lock, so the apply never loses a race. On both
   sides the server's version is "ours" (§2).

D is kept as a reserved route for phones without Git (§8). It is not built.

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
- `git-receive-pack` answers `403 read_only_transport`. There is no other
  write over Git.
- **Authentication.** Git sends HTTP Basic after a `401` challenge. The
  password is the credential (§5.1); the user name is ignored. The engine
  already passes https tokens to Git through the environment
  (`gitstore/cred.go`), so no new credential code is needed on the device.
  The server judges each request as it judges a bearer token on `/api`.
  Every request is held to the person's `SpaceRead` in the space and to the
  organization's switch (§3.4).
- **Partial clone.** The device clones with `--filter=blob:none` and gets
  the tip's blobs at checkout (one batched fetch). Old versions come on demand
  while online. While offline, history shows only the versions whose contents
  are on the device. Online, the window shows the server's own web app, which
  has the full history, so this costs little.
- **The server's own clone may be partial** (3.1): its tip is always complete,
  but old blobs may be missing. Its `upload-pack` must never fetch lazily from
  the provider on a device's behalf. It runs with `GIT_NO_LAZY_FETCH=1`
  (**to verify** against the Git the server ships, and that a missing object
  gives a clean error). The device then gets a fetch error for that old
  version only, which it reports as `not_cached`, as the server does.
- **Space-level permissions only.** A Git fetch cannot filter inside a tree.
  A copy therefore relies on read permission being per space, which it is
  today. If permissions per folder or page are ever added, copies of such
  spaces must be refused. This is recorded as a constraint on that future
  design.

### 1.3 Write: `apply`

Two requests, so that large attachments can be retried without resending
text:

1. **`PUT /api/app/blobs/{sha256}`**: the bytes of one new or changed file
   that is not a page (an attachment), at most the organization's per-file
   limit. The server keeps it in `DATA/staging/<person>/` for 24 hours. The
   call is idempotent, so a repeat answers `200` without a body, and `HEAD`
   says whether a blob is already staged. Staging is capped per person
   (1 GiB at a time) and does not count toward quotas until applied. A sweep
   removes what is older than 24 hours.
2. **`POST /api/app/spaces/{space}/apply`**:

```json
{"change": "01JG…", "base": "9c41…40 hex", "files": [
  {"path": "Tang/暮雪.md", "id": "01JD3K8Q7Z", "baseBlob": "3b18…", "data": "---\nid: 01JD3K8Q7Z\n…"},
  {"path": "assets/01JD3K8Q7Z/photo.jpg", "sha256": "…"},
  {"path": "Old/note.md", "delete": true, "baseBlob": "77aa…"}]}
```

- `change` is an id the device makes per apply. The server records
  `(space, person, change) → answer` for 7 days (table `app_applies`). A
  repeated `change` gets the recorded answer and writes nothing, so a lost
  response never applies twice.
- `base` is the tip the device merged with: a commit the server served. It
  must be an ancestor of the current tip (`IsAncestor`), or the answer is
  `409 base_unknown`. The device then fetches and merges again.
- Pages are sent whole, as text, so the server never reads the device's
  objects. `baseBlob` is the Git blob id the file had at `base`. The server
  checks it against `BlobIDAt(base, path)`, which costs no contents, so a
  device cannot claim a base it did not have.
- **Fast path:** when the tip is still `base`, the files are written as they
  are.
- **Merge path:** when the tip moved, the server does a three-way merge of the
  pages in the request with `engine/merge`. The base is the file at `base`,
  ours is the tip and theirs is the device's version. Base contents that the
  server's partial clone lacks are fetched in one `EnsureBlobs` call. If that
  fetch fails, the answer is `503 unavailable` and nothing is written.
  Conflict copies are made as in §2.
- **One commit per apply**, made before the answer: author the person,
  committer the service, as every write. The subject is `Offline changes`
  with the usual list of changed pages, plus one trailer,
  `PetalBook-Via: offline`. The trailer carries no device name, because the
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
  - pages are valid UTF-8 and have an `id` that matches `id`;
  - no two paths differ only by case;
  - every file is within the per-file limit;
  - the whole apply is within the space, person and organization quotas
    (`internal/quota`);
  - at most 10,000 files and 64 MiB of page text per apply (the device splits
    larger change sets into several applies, each atomic).
- **Answer:** `200 {"tip": "…", "conflicts": [Conflict…], "written": n}`. A
  conflict has the shape of the engine's sync `result` (docs/api.md, "Your
  own repository"), so the web app shows one notice for both kinds of sync.
- **Drafts on the server are never touched.** A server draft of a page that
  the apply changes becomes stale, as after any save, and the person sees
  both versions when they open the page ("never implicitly drop a draft").

### 1.4 One sync, step by step (device)

1. **Flush.** Commit what is pending in the copy, including the person's local
   drafts of it (on a copy the device holds only this person's drafts).
2. **Heads.** One call per account says whether any copy's tip moved (§5.2).
3. **Fetch** the tip `T` of each copy that moved (protocol v2, filtered).
4. **Join.** If there are no local changes, fast-forward the work tree and
   the index for the files that differ. If there are local changes, merge them
   with `T` (E2's join), keeping the server's version where both sides changed
   the same part (§2). The merged local tip is `L`.
5. **Apply** `diff(T, L)`, with `base = T`: blobs first, then the apply.
6. **Settle.** Fetch the answer's tip `T'`. If nothing was written locally
   since the cut, the tree of `T'` equals the tree of `L` (on the fast path)
   or extends it (merge path). The branch moves to `T'`. Edits made after the
   cut are carried over with a merge whose base is `L`, ours `T'`, theirs the
   local tip. The local commits that were sent become unreachable. They are
   small (text), and no `gc` is run; a copy that is cloned again is compact.
7. **Answer refused** (quota, permission, validation): the copy keeps `L`,
   which already holds the server's changes. It marks the space "Changes not
   sent" with the reason and tries again only when something changes or by
   hand.

The device's history is therefore the server's history plus at most the local
commits not yet sent. Commit ids agree with the server, so `base` is always a
real shared commit.

### 1.5 Fit with the server's model

- **Commits.** Applies are ordinary writes. The journal, the background
  committer, group commits and packing (`Maintain`) are unchanged.
- **`baseRev`.** A page's `rev` is its blob id. `baseBlob` is the same value,
  so the apply is the multi-page form of the `baseRev` rule. Where the web
  answers `409 conflict` and lets the person choose, the apply merges and
  keeps both versions, because nobody is at the screen.
- **Link rewrites.** A rename on the device already rewrote links in the
  device's copy, with the same engine code. The server does not rewrite the
  applied text again. It rewrites only links in pages the apply did not send
  that point to a page the apply renamed, as a rename on the web does.

### 1.6 Scale and the server's load

- **Many devices per person.** The steady cost per device is one heads call a
  minute while the app is open (one state-database query for the person's
  memberships, the tips from memory). Fetches happen only for copies whose tip
  moved, and cost what changed.
- **The first copy of a large space** (50,000 pages, about 192 MB of text) is
  the expensive request: `upload-pack` counts every object of the tip and its
  history's trees. The server has no reachability bitmaps today. Measure in
  O2 on Openlab (Slurm, a 50,000-page space) with and without
  `repack --geometric=2 -d --write-midx --write-bitmap-index`. Allow that form
  in `safegit.go` only if the bitmap halves the time or better. Until then a
  site-wide cap of concurrent `upload-pack` processes applies (default: half
  the cores, at least 2), plus 2 per person. Beyond the cap the answer is
  `429` with `Retry-After`, never a queue that holds memory.
- **Evicted spaces.** Heads never opens or restores a space. A fetch of an
  evicted space starts its restore and answers `503 restoring` with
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
- **A change beats a deletion**, either way round.
- **Two pages at one path** (compared as file systems compare) give the later
  one a numbered name.
- **Files that are not pages** (attachments): the side that changed one wins.
  If both changed it, the server's stays and the device's is kept next to it
  as `<name> (conflict copy <7 hex>)<ext>`.

### 2.2 What is new in the merge

- `engine/merge` and `Space.Sync` get the choice of which side is "ours". E2
  keeps the local side. A copy passes the server's tip as ours. One option, no
  second merge.
- **A conflict copy records its original.** The copy gets a header field,
  `conflict_of: <id of the original>`. It is added to the reserved keys
  (`publish`, `slug`, `cover_position`), so `PATCH …/props` refuses it. This
  helps E2 too. It costs one header line on copies only and nothing in the
  index beyond the field's row. Without it the web can only guess a copy from
  its title.

### 2.3 How a conflict is shown and resolved (shared web app)

One user interface, in Core's web app, used by the server's web, the local
place and E2's own-repository sync:

- **The notice.** After a sync with conflicts, the person who synced gets a
  notification of the new kind `sync_conflict` from the server ("2 pages were
  changed on this device and on the server; both versions were kept"), with
  links. In the local place, the sync state of the space says the same.
  Nobody else is notified: others see a new page appear, as for any page.
- **On a conflict copy** (a page with `conflict_of`), a banner says:
  "Conflict copy of *Title*, made on 21 Dec when changes from an offline copy
  were sent." It has three actions:
  - **Compare.** A side-by-side view of the original and the copy, built from
    `ConflictDialog`'s diff, which already shows a stale draft against the
    file.
  - **Keep the original.** Deletes the copy, after a confirmation. The copy
    stays in history and can be restored.
  - **Use this version.** Writes the copy's header and body to the original
    with the original's `rev` as `baseRev`, so a later change still conflicts
    in the usual way. Then it deletes the copy. One commit.
  - Merging by hand is editing either page, then "Keep the original".
- **On the original**, a quiet line: "There is a conflict copy of this page",
  linking to it. It is found through `conflict_of` in the index (one indexed
  lookup when a page opens).
- **A list.** The space's checks (`GET …/checks`) get the kind
  `conflict_copy`, so all open conflicts of a space are in one place.

Nothing is overwritten and nothing is combined silently. Every resolution is an
ordinary page change, kept in history.

### 2.4 Space settings stay online

Changes under `.petalbook/` (types, views, tag properties, templates,
`space.yml`) are **refused on a copy**. The local engine answers
`403 copy_setting`, and the web app hides those editors in a copy and says
"Space settings are changed online." Reasons: these files change rarely; they
need permissions beyond `write` on the server; and a conflict copy of
`space.yml` would be a broken file in `.petalbook/`. The apply refuses these
paths too (§1.3).

## 3. What is copied

### 3.1 Which spaces

- **One switch per space, per device**: "Keep on this device". Copies are made
  only by opting in. The default set for a new device is owner question 1
  (§12).
- The switch is in the space's menu in the server's web app, shown inside the
  shell only (bridge call `copies.set`, §7). In the browser it is hidden.
- Before turning it on, the app shows the size: the tip's text, the
  attachments that come with it (§3.2) and the history. The server gives these
  from what it already measures (`sizeBytes`, the attachment table). The
  device refuses when free disk is under that size plus 1 GiB.
- A viewer can keep a copy too. It is read-only (§3.5).

### 3.2 Attachments

| Where the space keeps them | What a copy holds |
|---|---|
| In the space's repository (`assets/`) | All of them: they are in the tree and come with the checkout. The size shown before opting in counts them |
| A separate attachment repository, or S3 | On demand through the server, with a bounded cache per account on the device (default 1 GiB, least recently used first). "Keep all attachments" per copy fetches every one ahead of time, within free disk |

Files the device does not hold answer `503 not_cached` offline, which the web
already shows. The device fetches through
`POST /api/app/spaces/{space}/files` (up to 100 files or 32 MiB, the server's
own batching). The server reads them from its cache, its partial clone or the
bucket, after the same permission check as `GET …/files/{path}`. The device's
side is a new implementation of the space's attachment interface
(`engine/space/attachments.go`), backed by that route and the cache. No
provider or bucket credential ever reaches a device.

New attachments made offline are kept in the copy and sent with the next
apply (§1.3), which stores them where the space keeps attachments.

### 3.3 Limits and eviction

- **Text is never evicted** while a copy is kept. A copy is removed only by the
  person, by sign-out, or by the rules of §3.4.
- **The attachment cache** is evicted least recently used first, never below
  what unsent changes refer to.
- **Nothing with unsent changes is ever removed without asking**, except the
  "remove copies" signal of a lost device (§3.4). That is its purpose.
- **No new server limit** for copies. A space's size is already bounded by
  quotas. If one is ever needed, it is a layered setting, added then.

### 3.4 The organization's switch, and losing access

- **Setting `offline.copies`**: a boolean, layers site and tenant, default
  `true`, with allow, restrict and lock as every setting has
  (`internal/settings/registry.go`). It is the same key the web's 4.1 had,
  which was removed with the web's offline store. The tenant decides within
  what the site allows. A person's personal space follows the site layer.
- **When it is off for a space's organization:**
  - heads reports the space as `off`;
  - fetch answers `403 feature_off`;
  - `apply` is still accepted, so changes already made reach the server. It
    is an ordinary write the person may make on the web anyway, and refusing
    it would strand their text on the device;
  - the device sends what is unsent, then removes the copy and says why. If
    the send fails, the copy stays read-only with "Send" and "Export unsent
    changes" until it succeeds or the person exports and removes it.
- **Losing access** (removed from the space, the space deleted or archived,
  removed from the organization): fetch and apply answer `404`. The copy
  becomes read-only and is marked "No longer shared with you". If it has
  unsent changes, "Export unsent changes" writes the pages and files the
  device changed (and nothing else) to a folder the person chooses, as
  Markdown. The person then removes the copy. With no unsent changes the
  device removes it at once.
- **Made a viewer:** apply answers `403 no_permission`. The copy becomes
  read-only. Unsent changes are kept, with "Export unsent changes", until the
  person exports them or regains `write`.
- **Sign-out** removes every copy of that account on the device. If any has
  unsent changes, the app asks first: "Send and sign out", "Export and sign
  out", "Sign out and discard", "Cancel". This is the 4.1 rule ("after 4.2,
  ask first if there are pending changes").
- **A lost device** (§6.2): revoking the device's credential with "Remove
  offline copies" makes its next call answer `401` with `"wipe": true`. The
  device then removes every copy of that account, unsent changes included.
- **Account deleted or disabled**: the next call answers `401
  account_deleted` or `401 account_disabled`. Deleted: copies are removed. The
  in-app deletion flow warns first if this device has unsent changes (§10).
  Disabled: copies are kept read-only and signed out, as for a revoked session
  without wipe.
- **The server cannot delete anything on a device by itself.** Every signal
  above takes effect at the device's next contact, and the settings page says
  so.

### 3.5 Read-only copies

A copy whose person may not write: every write route of the local engine
answers `403 no_permission` for it, as the server would. The web app shows
the space read-only, from the space's `role` (the field the server's Space
already has).

## 4. The device side

### 4.1 Where the copy lives

In the engine's data directory (local-spaces.md), one account per folder:

```
<data>/
  local.db                       registry rows gain: account, server space, role, copy state
  accounts/<account>/            <account> = first 16 hex of sha256(server origin, person id)
    credential                   secretfile (0600 / DACL); step 2 only, the app keeps its own (§5.1)
    cache/                       the attachment cache of this account
  spaces/<id>/                   a copy is a space like any other: a Git repository
  state/<id>/                    index, journal, sync state
```

- A copy has a local id of its own. The registry maps
  `(account, server space)` to it. The engine route `GET /api/copies` lists
  copies with both ids, so the shell can translate `/s/{server space}/p/{page}`
  into `/s/{local id}/p/{page}` when the window changes place (page ids are
  the same on both sides).
- The system folders and what each platform requires are in §10. One change to
  apps.md §6.3 follows from it: on Windows the data directory is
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
  - every 60 seconds while the app runs and the account is online (one heads
    call for all of the account's copies);
  - 10 seconds after the last local commit in a copy (debounced);
  - when the network comes back (a hint from the shell, §7);
  - when the window switches back to the server (§4.3);
  - by hand ("Sync now").
- **A closed copy is synced by heads, not opened.** Heads compares tips in
  memory. Only a copy whose tip moved, or that has unsent commits, is opened
  for the fetch, then closed again by the idle timer.
- **Offline detection** comes from the engine's own requests: a request that
  cannot connect sets the account `offline`, with no probe traffic of its own.
  While offline nothing is retried on a timer except a heads call every 60
  seconds. The shell's network events cut that wait short.
- **Backoff** per copy for failures that are not offline (`5xx`, `429`):
  wait one period, then double it, up to 30 minutes. One success resets it,
  and "Sync now" ignores it. Errors the person must fix (`401` without wipe,
  `403`, quota, validation) stop the timer for that copy until a sync by hand.
- **Concurrency:** one sync per copy at a time (`syncer.mu`). At most two
  fetches per account at once.
- **The state per copy** is `ok`, `syncing`, `offline`, `unsent` (with a
  count), `readonly`, `error` or `off`. It is kept in the registry, so listing
  opens nothing. The last result (conflicts) is kept in memory, as E2 does.

### 4.3 Online and offline in the window

apps.md §13 decided that server spaces show the server's live web app when
online and the local copy when offline:

- **To the copy:** when a request of the server's web fails for lack of
  network, or the shell sees the network go, the web calls `copies.handoff`
  with the open page and any unsaved typing: `{space, page, baseRev, meta,
  body}`. The engine stores this as a local draft in the copy, based on the
  page's `rev`. The shell then opens the same page in the local place. Typing
  survives the switch, and a later sync turns the draft into an ordinary
  change against that `rev`.
- **Back to the server:** after the copy's next sync succeeds, the local place
  shows "Back online, changes sent. Open the live space" and switches when the
  person clicks, or by itself at the next navigation, so that nobody is
  switched in the middle of typing.
- A space without a copy shows the server's "You are offline" page, as today.

### 4.4 The index

The device builds its own index from the work tree, as for any local space.
The server's index is never shipped:

- **First copy:** one full build in the background. The space shows
  `restoring` with phase `indexing`, as the server does, and lists and search
  work once the build is done.
- **After a fetch:** only the changed files are indexed, as E2 does.
- **After an app update that changes the index version:** a rebuild from the
  work tree, with no network.

## 5. The server side

### 5.1 Who may call these routes

- **Now (step 2): personal API tokens** with `access: write` or `read`. They
  already exist, name their spaces, are bound to one organization, are listed
  and revocable, and reach space routes only. A copy needs a token that names
  its space. This makes the whole design buildable and testable before native
  sign-in. It also lets a person run `petalbook-engine --data` with server
  copies and no desktop shell. Whether to offer this to people, or keep it for
  the team, is owner question 3 (§12).
- **With step 3: the `app` grant.** Its access token gets the second audience
  that apps.md §9.3 names: these routes, and only these, besides the handoff.
  The routes call one authenticator interface. Step 3 adds the grant to it,
  and nothing here changes.
- **Every request** is held to the person's permission in the space (`SpaceRead`
  for heads, info, fetch and files; `SpaceWrite` for apply), the
  organization's gates (single sign-on, `offline.copies`, a disabled account),
  and the minimum client version (apps.md §10, `426 client_too_old`). The
  route table in `internal/api/routes.go` names the permission of each route,
  as for every other route.

### 5.2 Routes

All under `/api/app/`, all needing a credential (§5.1):

| Route | Purpose |
|---|---|
| `GET /api/app/copies/heads?spaces=a,b,…` (at most 100) | `{"spaces": [{"id", "tip", "state": "ok\|off\|gone\|readonly\|restoring", "role"}]}`. Tips come from a map in memory, updated by every commit and pull. No space is opened. One query reads the person's roles |
| `GET /api/app/copies/{space}` | What opting in needs: name, branch, sizes (text, attachments in the tree, history), the attachment backend, the per-file limit, the role, the organization |
| `PUT` / `DELETE /api/app/copies/{space}` | The device says it now keeps or no longer keeps a copy (§5.3) |
| `GET …/git/{space}/info/refs`, `POST …/git/{space}/git-upload-pack` | Fetch (§1.2) |
| `PUT` / `HEAD /api/app/blobs/{sha256}` | Stage an attachment (§1.3) |
| `POST /api/app/spaces/{space}/apply` | Write (§1.3) |
| `POST /api/app/spaces/{space}/files` | Attachments by path or id, batched (§3.2) |

Reserved, not built (§8): `GET /api/app/spaces/{space}/changes?since=<commit>`.

### 5.3 State, in the baseline schema

The schema is edited in place, with no migration (v0 rule), on SQLite and
PostgreSQL:

- **`offline_copies(credential, space, person, created, last_fetch)`**, keyed
  by `(credential, space)`. `credential` is a token id now and a grant id with
  step 3. It is upserted by `PUT …/copies/{space}` and at most once an hour by
  a fetch, as tokens write `lastUsed`. It is what the person's device list
  shows, and the answer to owner question 2. Rows go with the credential.
- **`app_applies(space, person, change, answer, at)`**, keyed by
  `(space, person, change)`, for idempotency. Rows older than 7 days are
  removed by the existing sweeper.
- **Revoked credentials remember `wipe`**: one boolean on tokens (and on app
  grants with step 3). The 90 days that revoked tokens are kept already cover
  a device that comes back late.

### 5.4 Rate limits (`internal/ratelimit`, string keys)

| What | Limit | Key |
|---|---|---|
| heads | 6 a minute | credential |
| fetch | 30 a minute per space; 2 at once per person; site cap (§1.6) | credential + space; person |
| apply | 10 a minute per space | person + space |
| staging | 1 GiB at once, 4 GiB a day | person |

Beyond a limit: `429 rate_limited` with `Retry-After`. The device's backoff
takes the larger of the two.

### 5.5 Audit (`internal/auditlog/kinds.go`)

- `offline_copy_added` and `offline_copy_removed`: `space`, `device` (the
  credential's name), `via` (`person`, `wipe`, `access_lost`, `feature_off`).
- `device_wiped`: a credential was revoked with "Remove offline copies";
  `device`.
- Applies are not audited: each is a commit with its author, like every write.
  A refused apply is a log line with its reason, not an audit row.

### 5.6 Quotas and metrics

- **Quotas:** an apply is a write, and is held to the space, person and
  organization quotas and the per-file limit like an upload. Staging does not
  count. A copy costs the server nothing to store.
- **Metrics:** the server has in-memory counters only (`internal/usage`).
  New counters: fetches, fetch bytes, `upload-pack` time, applies (fast path
  and merge path), conflicts, refusals by code, `429`s. They are shown with
  the others in the site's overview. Prometheus is not added here.

## 6. Security

### 6.1 The credential

- Step 2: a personal token in `accounts/<account>/credential`, written by
  `internal/secretfile` (mode 0600, or a DACL on Windows), behind the
  `CredentialStore` interface, scrubbed from logs and errors (as E2's
  credentials are). With the app, the refresh token stays in the shell's
  `safeStorage` (apps.md §8.4). The engine gets only short-lived access tokens
  from the shell over the launch-secret channel and holds them in memory.
- **Scope:** read the spaces the person may read, write by apply. Nothing
  else. An app token is refused on every other `/api` route, and a token from
  elsewhere is refused here, by audience.

### 6.2 Devices

- **The device list** is the person's sessions and tokens page, which gains,
  per credential, the copies it holds (`offline_copies`) and when it last
  synced.
- **Revoke** has one option: "Also remove the offline copies on this device".
  It sets `wipe`.
- Whether administrators see the devices that hold their organization's spaces
  is owner question 2.

### 6.3 At rest

As decided on 2026-11-23: no encryption by the app. The system's disk
encryption covers the copy (FileVault, BitLocker, LUKS; on phones the
system's file protection, §10). The offline settings page says so, in one
sentence, beside "Remove all offline data".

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
  web"). New names the engine makes are already safe on all three systems
  (`page.FileStem`; to confirm with a test).
- **On the server**, the apply never runs Git on the device's data: files are
  checked as bytes (§1.3), then written by the write path. `upload-pack` runs
  under the same runner, with hidden refs and no lazy fetch. Pack bombs do not
  apply, because no pack is received.
- **Markdown is rendered by the same web app with the same sanitizer and the
  same CSP** in both places, so a page that came from a device is no more
  dangerous than one typed on the web.

## 7. Bridge additions (apps.md §7.2)

| Name | Kind | Payload | Result | Without it |
|---|---|---|---|---|
| `copies.list` | call | none | `[{space, state, unsent}]` | Hidden |
| `copies.set` | call | `{space, keep: bool}` | none | Hidden |
| `copies.handoff` | call | `{space, page, baseRev, meta, body}` | `{ok}` | The web's offline page |
| `copies.changed` | event | `{space, state}` | | |
| `net.changed` | event | `{online}` | | `navigator.onLine` |

They are added calls and events, so the bridge major stays 1.

## 8. Phones: what carries over

- **Built on the device side, independent of Git:** the apply (files and
  ids), the blob staging, the heads call, the attachments route, the
  credential handling, conflict display, the bridge calls. A phone engine
  uses them unchanged.
- **The one Git-bound part is the read.** Every Git process on the device sits
  behind `gitstore.Store` (and `PartialStore`). The read goes through a
  `copies.Upstream` interface, `{Heads, Fetch(since) → tip + changed files,
  Apply}`. Desktop implements `Fetch` with `upload-pack`. If the pure-Go Git
  measured on a real phone (apps.md §9.4) is good enough, phones use it behind
  the same interfaces, and the same tests run against both. If it is not:
  - the reserved `GET …/changes?since=<commit>` answers the files that
    differ between that commit and the tip (paths, blob ids, contents in one
    stream, at most 32 MiB a page). The server computes it with `DiffRaw` and
    `ReadBlobsByID`;
  - the phone's store keeps the tip's files and the last shared commit id as
    an opaque string, and computes blob ids itself (`sha1("blob <n>\0" +
    bytes)`), so the apply works without Git;
  - a phone without Git has no local history; online it shows the server's.
- So the desktop paints phones into no corner. The protocol never asks a
  device for a Git object, and the merge lives in `engine/merge`, which knows
  no Git.

## 9. Milestones and pull requests

One pull request per milestone (squashed), each reviewed before merge, each
starting with failing tests. Core changes land and are released before the
server raises its pinned Core version.

| | Repository | What | Tests |
|---|---|---|---|
| **O1** | Core | Engine. The "ours" option in `engine/merge` and `Space.Sync`; `conflict_of` (reserved key, set on copies, indexed); `Space.Apply(by, base, files)`, the server's half of §1.3, in `engine/space` so it is shared; the check for names Windows cannot store; the `upload-pack` form and config keys in `safegit.go` | merge: ours either way, `conflict_of`, same input gives the same copy id. Apply: fast path, merge path, change beats deletion, both renamed, `base` not an ancestor, `baseBlob` lie, `.petalbook/` refused, case clash, mode, size, atomic failure. safegit: the new forms allowed, receive-pack and other options refused. Names: a table of names refused or allowed on every system |
| **O2** | Core | `client/copies`: registry columns, account folders, credential, `Upstream` for Git, the sync loop, read-only and `copy_setting`, the attachment backend through the server, `/api/copies` routes, export of unsent changes. A test upstream in Go that serves `upload-pack` from a repository and runs `Space.Apply`, which is the server's logic without the server | **Two devices** against the test upstream: edit, delete and rename crossed; both offline then both online; a device offline for 500 commits; an apply whose answer is lost (repeat gives one commit); the tip moving during an apply; quota refused, then sent; `wipe`; `feature_off` with and without unsent changes; viewer; access lost with export; two accounts on one device; kill during settle (the journal replays, nothing lost); Windows paths and case folding (the casefold job). 50,000-page copy: time and memory of the first copy and of a one-page sync, recorded in the PR |
| **O3** | Server | Routes of §5.2, authentication by token, permission and gate checks, `offline.copies`, rate limits, audit kinds, usage counters, `offline_copies`, `app_applies`, `wipe`, staging and its sweep, the tip map for heads, `GIT_NO_LAZY_FETCH`. Raises Core to the O1+O2 release | Each route on **SQLite and PostgreSQL** (`make test-postgres`): member, viewer, non-member (404), other organization, `feature_off` (fetch refused, apply allowed), disabled owner, single sign-on gate, revoked with and without wipe, `429`. End to end: the real engine (`petalbook-engine --data`) with two data directories against `petalbook serve --data`, in Go tests, crossing edits and a conflict. Measurement of the first copy of a 50,000-page space on Openlab, with and without bitmaps |
| **O4** | Core (web) | The shared conflict UI of §2.3, the `conflict_copy` check, the `sync_conflict` notification's rendering, copy banners and states in the local place, hidden settings editors on copies, the offline settings page (sizes, cache, remove), the bridge wrappers of §7 with their fallbacks | Web tests with the fake bridge and fixtures; the 375 px and 768 px layouts |
| **O5** | Server + Core + Desktop | After step 3's sign-in: the `app` audience on these routes, the device list with copies, revoke with wipe; in the shell, `copies.*`, `net.changed` and the window switch of §4.3 | As in S2, plus the switch checklist run by hand once per system |

O1 and O2 are Core only. The parts after step 2 (O5) wait for steps 3 and 4,
as the owner's order says.

**In parallel with the to-do reminders.** O1 and O2 touch only
`engine/merge`, `engine/space`, `engine/gitstore` and the new `client/copies`,
none of which the reminders touch, so they run alongside. O3, O4 and the
reminders share files: the server's `internal/store/schema.sql`,
`internal/settings/registry.go`, `internal/auditlog/kinds.go`,
`internal/api/routes.go`, the notification kinds, and Core's `docs/api.md`
and notifications list in the web. Those milestones are sequenced, not
overlapped. Whichever is ready first merges. The other merges main right before
its own merge and checks that the other's rows survived. Two branches never
edit `schema.sql` at the same time.

## 10. Platform and store requirements

What each platform's rules mean for copies. Sources marked *read 2026-12-21*
were read on that day. The others are cited from their documentation and are
**to verify** when that platform's shell is built.

| | Where copies live | Backups | Background sync | When the app is removed |
|---|---|---|---|---|
| **macOS** | `~/Library/Application Support/PetalBook`. If shipped through the Mac App Store, App Sandbox is required (guideline 2.4.5(i), *read 2026-12-21*), and the same API path resolves inside the app's container `~/Library/Containers/<bundle id>/Data/…`. The bundled `git` must then be a signed helper that inherits the sandbox (**to verify**). The first release is Developer ID and notarized (apps.md S3), with no sandbox required | Time Machine backs it up like the person's other files; not excluded | Only while the app runs (no launch agent) | Not removed by dragging to the Trash. "Remove all offline data" in the app |
| **Windows** | `%LOCALAPPDATA%\PetalBook` (§4.1), never Roaming. In an MSIX package (Microsoft Store), new files under AppData are written to a private per-package location and **removed on uninstall** (Microsoft, "Understanding how packaged desktop apps run on Windows", *read 2026-12-21*) | File History as the system has it | Only while the app runs | NSIS: the uninstaller offers to delete the data; MSIX: removed by the system |
| **Linux** | Data `$XDG_DATA_HOME/petalbook` (`~/.local/share`), the attachment cache `$XDG_CACHE_HOME/petalbook` (`~/.cache`), per the XDG Base Directory specification. Flatpak or Snap later map these into their sandboxes | The person's own | Only while the app runs | `.deb` and AppImage never touch home folders. "Remove all offline data" in the app |
| **iOS / iPadOS** (later) | The app's container, `Library/Application Support` | Copies are re-downloadable, so they are marked `isExcludedFromBackup` per Apple's guidance on iCloud backup (**to verify**). The cost, said plainly: unsent changes are not in a device backup | `BGAppRefreshTask` for heads and small applies, `BGProcessingTask` for larger work; the system decides when, and gives about 30 seconds to the first (**to verify**). App Store guideline 2.5.4 limits background services to their purposes (*read 2026-12-21*). Sync mostly at launch and in the foreground | Removed with the app |
| **Android** (later) | `getNoBackupFilesDir()` for copies, `getCacheDir()` for attachments | Excluded from Auto Backup by those folders, which also avoids its 25 MB per-app limit (Android, "Back up user data with Auto Backup", *read 2026-12-21*) | `WorkManager` with a network constraint. Doze defers it to maintenance windows and suspends network access. No request for a battery-optimization exemption, which Google Play forbids unless the app's core function needs it (Android, "Optimize for Doze and App Standby", *read 2026-12-21*) | Removed with the app |

**Storage disclosure.** The offline settings page shows each copy's size, the
attachment cache, and the total, with "Remove" per copy and "Remove all
offline data". Store privacy labels (Apple's privacy details, Google Play's
Data safety form) say that content is stored on the device and synced to the
official server.

**Deletion.** Account deletion in the app is required by App Store guideline
5.1.1(v) and by Google Play's account deletion policy (in the app and on the
web; *read 2026-12-21*). When an account is deleted:

- the device that deleted it removes that account's copies at once, after
  warning about unsent changes;
- other devices remove theirs at their next contact (`401 account_deleted`,
  §3.4);
- sign-out removes the account's copies (§3.4).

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

- `GIT_NO_LAZY_FETCH` in the server's `upload-pack`: the Git version that
  honours it, and the error a device gets for a missing old blob (O3).
- Protocol v2 `fetch` with `allowAnySHA1InWant` and hidden refs: that hidden
  refs are not advertised, and that lazy fetches by blob id work (O1).
- The cost of the first copy of a 50,000-page space, with and without
  bitmaps (O3, Openlab).
- `page.FileStem` makes names that all three systems accept (O1).
- macOS App Sandbox and a bundled `git` helper; iOS backup exclusion and file
  protection; `BGAppRefreshTask` time (each with its platform's shell).

## 12. Owner questions

1. **Which spaces does a new device keep offline by default?**
   - (a) none: the person turns on each space;
   - (b) the person's personal space at once, others when turned on;
   - (c) every space up to a total size.

   *Recommended: (b).* The personal space is the one most used offline, and
   it is small. Organization spaces may be large, and are the organization's
   data.
2. **May organization administrators see which members' devices hold copies
   of the organization's spaces, and remove the organization's copies from a
   device?** The removal takes effect at the device's next contact and is
   audited. *Recommended: yes.* The switch already lets an organization stop
   copies. Seeing where they are, and removing them from one person's lost or
   departed device, is what an organization needs when someone leaves. Only
   the organization's copies are removed, never the person's other data. It
   is shown in the organization console on the web, not in apps.
3. **May people use a personal API token to keep server spaces offline
   without the app** (`petalbook-engine` alone, a script, a headless
   machine)? *Recommended: yes*, for tokens with `write` on the spaces they
   name, under the same switch and limits. The routes need it before native
   sign-in exists anyway, and the token page already lists, limits and revokes
   tokens. The app's own sign-in stays the way the app works.
