# Storage and sync

## 4. Storage and sync

### 4.1 Two modes (chosen per space)

1. **Local only**: the repository exists only on the server.
2. **Remote is authoritative**: copied from Rackbook. The server holds one
   clone, fetches on a schedule and fast-forwards; each write is fetch, reset
   to the remote, commit, push, and retry if rejected. Never force push.
   If it detects that the remote history was rewritten, it switches to
   read-only and waits for an admin to confirm. If the local clone is lost, it
   can be pulled again.

An optional second remote is only a "push only, never pull" mirror and takes no
part in conflict decisions.

### 4.2 Creating a space

- The server runs `git init` itself and writes `.petalbook/space.yml`; no
  template repository is needed.
- When a remote is chosen, it automatically creates the repository according to
  the credential type, or uses the address the user gave.

### 4.3 Remote credentials (chosen per space)

| Method | Used for | Source |
|---|---|---|
| SSH deploy key | Any Git service | Already in Rackbook |
| GitHub App | Creating repositories automatically under an organization | Already in Rackbook, needs to be extended to create repositories; permissions below |
| HTTPS access token | GitHub, Gitea, GitLab | New, reuses the way the GitHub App passes tokens |
| GitHub user authorization | Creating repositories under a personal account | New |

The permissions needed to create repositories (checked in GitHub's official
documentation on 2026-11-21):

- Under an organization, creating a repository is `POST /orgs/{org}/repos`;
  under a personal account it is `POST /user/repos`. The permissions table lists
  both at the write level of Administration, and notes that both installation
  tokens and user tokens can be used.
- A user token is obtained through web authorization or the device code flow. By
  default it expires in 8 hours, and the refresh token expires in 6 months, so
  the refresh token must be stored and renewed automatically. The permissions of
  a user token are the intersection of "what the user has" and "what the App
  has".
- Two points that the documentation does not state were tested on real GitHub on
  2026-11-23, with the following conclusions (these were measured, not derived
  from the documentation):
  - **Administration as a repository-level permission is enough**: if the App is
    given only the repository-level Administration write permission, an
    installation token with `POST /orgs/{org}/repos` can create a repository
    under the organization; the organization-level permission is not needed.
  - **When the installation scope is "all repositories", a new repository
    created by the App is accessible immediately**.
  - **When the installation scope is "selected repositories only", a new
    repository created by the App is not accessible**, because GitHub does not
    add it to the installation automatically. The server uses the user token to
    call `PUT /user/installations/{id}/repositories/{repoId}` to add it, and
    after that it is accessible; without a user token it answers
    `409 repo_not_in_installation` and leaves an "empty repository reminder",
    consistent with the design.
  - **User web authorization with PKCE works**.
  - **Creating a repository under a personal account fails if the App is not
    installed on that personal account**: GitHub answers
    `403 Resource not accessible by integration`. The user-to-server token can
    only be used on accounts the App is already installed on, and the
    permission is the intersection of three things: "what the user has", "what
    the App has" and "the account installed on". So authorizing without
    installing cannot create a repository under a personal account. To make
    personal accounts usable, the App must be installable on any account ("Any
    account", that is, public), and the user must install it once on their own
    account.
- The approach decided from this (2.7 patch):
  - "Connect GitHub" takes the person to the App's installation page and ticks
    "request user authorization during installation"
    (`request_oauth_on_install`), so installation and authorization finish in
    one flow on GitHub; the callback handles both `setup_action=install` and
    plain authorization.
  - When the user has authorized but the App is not installed on their own
    account, creating a repository under the personal account answers
    `409 app_not_installed` (with the installation address), and no longer
    passes GitHub's 403 straight on to the person.
  - The admin page must show a notice that "an App can only be installed on one
    account", because the personal account flow needs "Any account"; the admin
    page can also create such an App in one click with the App Manifest flow.
  - The admin page has a "Create the App on GitHub" button, which goes through
    GitHub's App Manifest flow: the server gives out the manifest (name, `url`
    as the public address, `callback_urls` as the authorization callback,
    `redirect_url` and `setup_url` as the manifest return address, `public` true,
    `request_oauth_on_install` true, permissions administration write /
    contents write / metadata read, no webhook), the browser POSTs the manifest
    to `https://github.com/settings/apps/new` (when an organization is given, to
    `/organizations/{org}/settings/apps/new`), GitHub returns with a `code` to
    `/api/connections/github/manifest/callback`, and the server exchanges it with
    `POST /app-manifests/{code}/conversions` for the App's ID, slug, client id,
    client secret, private key and webhook secret, and saves them encrypted just
    like a hand-filled App. `state` is bound to the admin's session and browser,
    can be used only once, and expires in 10 minutes. Filling in by hand is still
    kept.
  - The permissions on the admin page are no longer just a snapshot from when
    they were saved: a "Check again" button (which can also be triggered
    automatically by a rejected token request, at most once a minute) reads the
    App's and each installation's permissions from GitHub again, and lists the
    installations that have not yet accepted the new permissions.
  - When a call to GitHub fails, the log records the status code, GitHub's own
    words and the request type, and does not record tokens, private keys or
    authorization codes.
  - An App missing a permission and a repository not being in the installation
    scope are two different things, with separate error codes
    (`app_missing_permission` with the name of the missing permission, versus
    `repo_not_in_installation`).

Credentials are stored in the database, encrypted with the server key. Tokens
are passed to `git` only through environment variables, and do not appear on the
command line, in the remote address, in `.git/config` or in logs.

### 4.4 Drafts and commits

- While editing, the content is continuously saved as a draft (in the database,
  per page and user). The draft records the version it is based on.
- When it is merged into a commit: 2 minutes after the writer stops, when the
  user leaves the page, when the user clicks "Save version", or when more than
  10 minutes have passed since the last commit.
- The commit's author is the editor, and the committer is the service.

**How much typing can be lost.** The page writes to two places, each after a
short pause and, when no pause comes, after a longest wait counted from the
first edit that is not there yet:

| Where | Pause | Longest wait |
|---|---|---|
| The draft on the server | 1.5 s | 5 s; 20 times the page's work for the last store when that is more; never over 30 s |
| The copy in the browser's storage | 0.7 s | 2 s |

A pause alone is not enough: somebody who types steadily would store nothing.
When the browser or the whole app is killed, what is lost is the typing since
the last store, about 5 seconds, and the request that was out. The browser's
copy does not help there: a browser writes its storage to disk some seconds
late. It covers a page that crashed (about 2 seconds are lost), a closed tab, a
network that is down and a session that ended. The cost for a server is one
store per 5 seconds for each person who types without a pause, fewer than
somebody who pauses often already makes. The factor of 20 keeps the conversion
to Markdown, half a second for 200,000 characters, under a twentieth of the
page's time.

**When a store fails** (`web/src/editor/saveController.ts`). A refusal that another
try does not change (401, 403, 404, 413, 501, 505, 507; a 409 is a question to the
person) is said and not repeated. No answer, 408, 429 and every other 5xx are tried
again while the page is open:

- after 1 second, then 2, 4, 8 … up to 60, each up to half longer at random, and
  not before the time in `Retry-After`, in seconds or as a date, whoever names it, the
  server or a proxy before it, but for 2 minutes at most and up to a quarter more at
  random. That the server can be reached again, or "Try now", ends the wait at once,
  and so does a look at the window, once: another look does it again only when the
  time of that wait is over, so that looks that follow each other are not each a
  request. The waits are counted by a clock that is never set back
  (`web/src/lib/clock.ts`). The client repeats a question that met a fault once by
  itself, so a try can be two requests;
- one try at a time and one timer, the one typing uses, so typing makes no more
  tries;
- not while the server cannot be reached ([connection.md](connection.md)): it goes on
  when it can; not in a window hidden for more than 5 minutes: it goes on when it is
  looked at; not after the page was left, which sends once more as always;
- each try first asks what the server holds, since the failed one may have landed,
  and then stores the text as it is by then on the base it has by then. Whatever is
  newer there is met as at any store;
- a version ("Save version") that failed is tried in the same way, unless the remote
  is away (`unavailable`): the server has the draft and writes it later. It holds back
  no draft: what is typed while it is out or after it is stored at the usual pace, and
  ends its tries. That is said, "Version not saved", with "Try again", which stores
  the text and then makes the version. It stays until a version is made or the person
  puts it away; it makes room for the question of a conflict, and is back after it
  when the person kept their own text, which is stored as a draft;
- leaving the page, also by signing out or for another organization, asks in that
  time, also while a try is out (`notSafe`), only when the text is not on this device
  ("Leaving a page", below).

The browser's copy stays until the server has the text. After a reload the page opens
with it and stores it.

**Which of two texts is newer.** On opening a page there may be the file, the
draft on the server and the copy in the browser, and after a crash the copy may
be from before stores the server has. Clocks do not decide it, since they differ
between machines; nor does one text beginning with the other, since the shorter
one may be the result of a deletion; nor that one draft replaced another, since
the copy may hold words that were never sent. Every text carries a mark of the
edits it contains instead (`mark`, in the "Drafts" section of `docs/api.md`):

| The browser's copy | The server | What is shown |
|---|---|---|
| is contained in the draft | a draft on the current file | the draft; the copy goes |
| is contained in the draft | a draft the file has moved on from | the draft beside the file, as without a copy |
| is contained in the draft the file was made of | no draft | the file; the copy goes |
| was typed on top of the draft or the file there | the file has not moved on | the copy, stored next |
| has edits the draft lacks, and is not typed on top of it | any draft | both, neither suggested |
| was once stored, and its draft is gone | the file has moved on | both, the file suggested |
| was never stored | the file has moved on | both, neither suggested |

The proof through the file is kept in the server's memory (`committed`), so an
engine that has restarted asks in the cases of the last two rows. Text undone
back to the file's just before a crash can come back: its draft was deleted,
and nothing on the server remembers it. Nothing is lost by that.

**How long the browser's copy stays.** A copy the server confirmed goes after 30
days, and earlier, oldest first, when the browser's storage is full. A text no
server confirmed goes only when the server is found to have it, or when the
person decides: neither its age nor the clock nor a full storage removes it, nor
another person's use of the same browser. There is one exception: in an app, the
person signed in can delete what other accounts left on the device, their unsent
texts included, from the Storage page and after a question that says so
([apps.md §9.5](apps.md#95-show-then-renew)). When such texts alone fill the storage,
a new copy is refused; the editor then says that the text is on the open page
only, and shows it to copy if the page is left before the server has it.

**Two tabs on one page.** A page has one copy of its own, that of the tab that
wrote last. A tab that finds there an unsent text whose edits its own does not
contain (by the marks) first puts it beside the page's copy, under a key of its
own; without room for that the new copy is refused. So a text that was left in
one tab is not lost when another goes on typing. Each tab has one text stored at
most, and the one put aside goes when that tab writes again or the server has it.
When the page is opened and its own copy is none or is on the server, the latest
text put aside is taken for the copy, with the rules above: a text that met a
conflict is asked about again. The others, or all of them while the page's own
copy is unsent, are shown to copy or to discard.

**Leaving a page.** Text that is on this device holds nobody back: a page left
inside the app asks nothing, whether its save failed, waits for the server or met
a conflict, and a message says where the text is. (In an app the notice at the top says
that there is no connection, and the lists mark the page: no message then.) It asks only when the browser
could not keep the text, from a save that failed until the text is stored or while
the server cannot be reached, and for source text whose header does not read when
that cannot be set aside. The question is the app's own
(`components/layout/LeaveQuestion.tsx`), says why, and goes by itself once the text is
stored. One function decides it for buttons, the system's swipe, links, signing out
and another organization (`editor/leaveRule.ts`, `losesText`), after writing the text
once more. Signing out sends what it can first, and asks what is to become of the rest
("Signing out", below). Closing the window still asks about everything the server does not
have. A text that was left like this is sent by itself once the server can be reached,
or when its page is opened again.

**Sent by itself.** While somebody is signed in, the app sends their texts that no
editor stored (`editor/draftSender.ts`): after it has started, when the server is back,
and when its window is shown again. It writes what the editor would have written, a
draft and no version.

- **Nothing is decided there.** The page is read first, and the table above says which
  text wins. Only a text that is typed on top of what the server has goes up; one the
  server has already is removed here. In every other case the copy stays as it is until
  the page is opened: the page has another version, or a draft this copy does not know;
  it is gone; the person may no longer write it; the space is archived, switched off, or
  read only over a quota. An archived space is not restored for this.
- **Stored is not yet in the page.** When the page moved on and the server cannot merge
  the text, it keeps the draft beside the page (`stale`) and never writes it into the
  page by itself. The copy stays then too, and the page is marked until somebody opens
  it and chooses.
- **What was taken out stays out.** The table lets a text go up on a file that has not
  moved on, also when the draft it was typed after is gone. When a page is opened that
  happens in front of the person. Here nobody looks, so the copy also names the draft
  the server had (`held`) and a store that was never answered (`lost`), and the rule of
  an open editor applies (`editor/reconcile.ts`): if that draft is gone and the file does
  not say what it said, it was discarded on another device, or made a version that
  somebody took back, and the copy waits for the person.
- **Whose.** Only the texts of the person signed in now, which is checked again before
  each request; each request is bound to them as well. A text put aside is never sent.
- **Once.** A store names the draft it replaces (`prev`), so the server takes one of two
  that name the same. The copy goes after the server confirmed, and only when it is still
  the text that was sent; before a store it notes what goes out. When the window ends
  between the two, the next look finds the text on the server by its mark, and sends
  nothing.
- **Beside other windows** (`editor/pageLock.ts`). An open editor shares its page's lock,
  the sender takes it alone and leaves the page when it cannot; one window sends for all.
  An editor that opens waits up to 4 seconds for a text on its way. With
  `navigator.locks` the browser lets go of the locks of a window that was killed. Without
  them (no https, an old web view) each window leaves a note in the storage every 20
  seconds, which counts for two and a half minutes. A window that is frozen with a lock
  delays a text and loses none: opening the page sends it whoever has the lock. The locks
  spare requests and questions; `prev` and the mark are what the text relies on.
- **Pace.** One page at a time. The first goes 1 to 3 seconds after the connection is
  back, or 3 to 20 when the server had been away for everybody. After a failure of the
  server it waits 5 seconds, twice as long each time up to 5 minutes, up to half longer
  at random, and never less than `Retry-After`. A refusal concerns one text, and the
  next goes on. Saving data does not hold it back: it is text only.
- **Not covered.** A page that is shared with somebody outside its space has an editor
  and a store of its own; its text goes when that page is opened. A page that itself
  lets somebody edit, in a space they only read, is covered. In the apps that hold
  spaces on the device it is the same code: their engines send the files they hold, and
  not what a window keeps in its storage.

**Signing out.** With texts on this device that the server does not have, signing out asks
first (`components/layout/useSignOut.ts`, `SignOutQuestion.tsx`): send them first, keep
them on this device, or delete them. Closing the question means that nobody signs out;
with nothing unsent nothing is asked. Every button that signs out does this, also those of
the pages a held session stops at, where nothing can be sent, and "Sign in again" when an
action asks the person to verify. A session that ended by
itself, and signing out other devices, ask nothing.

- **What counts** (`editor/unsentOf.ts`), whatever its age: a page's draft without
  `confirmed`, one put aside, one of a page that is shared on its own, source text whose
  header does not read, a quick note, a template that met a newer version. Of the person
  who signs out alone. A draft in a format this version cannot read is neither counted nor
  deleted, since nothing says whether it was sent; only an app that cannot keep texts would
  take it away, so there it counts. Open text that neither the server took within 4 seconds
  nor this device can store is asked about by its page, as when that page is left
  (`onceSavesHadTheirTime` in `editor/leaveRule.ts`). What is only half filled in (a report,
  feedback) is not stored, and goes as it always has.
- **Send first** (`sendNow` in `editor/draftSender.ts`) follows the rules of "Sent by
  itself", for drafts and quick notes; a quick note becomes a page in the inbox by the
  ordinary `POST /pages`. The id of that request is kept beside the note
  (`pb.note-sent.<person>.<space>`, `makeNote` in `lib/capture.ts`) until the note is gone,
  for whichever window sends it next. While the server surely remembers the id (10 minutes,
  the same `PetalBook-Instance`), sending again makes no second page. After that the note is
  not sent: the question says that it may already be saved. The note's own Save says so too,
  once, and then saves it. The other kinds need the person: the question says that they stay. If something that can be sent
  was not, nobody is signed out, and the question comes back with the reasons.
- **Delete** removes exactly the texts that were counted, after the server ended the
  session: when that fails nothing is gone. A text is known by its token or its mark, so
  what was typed since stays. A window that still shows a deleted text would write it once
  more as it goes; a note (`pb.letgo.<page>`, 30 days) keeps it from that, for that very
  text only (`editor/letGo.ts`).
- **What stays** after any sign-out is the text no server has, the answers that are
  asked once, and what is the device's own. Copies of text the
  server has, and all else of the person, go once the sign-out is certain
  (`lib/leftBehind.ts`; [apps.md §7.2](apps.md#72-calls-and-events-version-1)).
- **In an app** the page says whether anything stays (`textsStay` in `editor/unsentOf.ts`):
  any text on this device that is on no server, whoever typed it and in whatever format.
  Otherwise one person's sign-out would take away what another was told is kept. The same
  holds when a sign-in that failed is begun again, where nothing is asked.
- **Without a connection** sending is not offered. Signing out itself needs the server in a
  browser, so there the person stays signed in, with every text.

**The marks.** In the lists, on the home page and in the favorites a page whose text the
server does not have says "Not sent", or "Needs attention" when it does not go by itself
(`components/files/UnsentMark.tsx`). Text counts once nothing of the page reached the
server for 10 seconds, at once while the server cannot be reached. A text put aside
counts as one that needs attention. What was found out about a text is looked at again
after half an hour, or when it changes.

A page that is still there offers an unsent text when it is opened. When the page
or its space is gone, the person may only read it now, or this version cannot
read the text's format, nothing would offer it.
So at the start the app asks the server about the person's own unsent texts that
are a day old, one request each, removes those the server has, and shows those
left over to copy or to discard. A text that cannot be checked is left for the
next start and does not hold up the others. A page opens without a draft whose
format it cannot read and offers its words at once; typing there puts that draft
under a key of its own first, in the same way. They are never shown to anybody
else. The texts of a person who does not come back to this browser stay in it.

**Searching drafts.** A person's search also finds what only their own draft
says (`docs/api.md`, "Drafts: in search"). The drafts are matched when the
search is made, in a throwaway FTS5 table in memory with the folding, tokenizer
and expression of the page index, so that a text matches the same before and
after it is saved, and the same over SQLite and PostgreSQL state.

- **No index of drafts is kept.** It would add 5.5 ms (a 10 KB draft) to 35 ms
  (100 KB) to every store, and commit, discard and replace would each have to
  keep it up to date. Matching when asked costs a few milliseconds, only to
  somebody who has drafts and searches. Neither schema changes.
- **The hits are a list of their own**, only of pages whose files do not match.
  The saved results, their order and cursors are what they are without a draft,
  nothing moves because a draft was committed, and a word deleted in the draft
  still finds the file that has it. Which text is newer need not be asked, since
  no file hit is ever hidden.
- **The reads** are the drafts, then which of their pages the files do not
  match, then the listing. A commit writes the file and its index row before it
  deletes the draft, so a commit between two of them can give a page twice,
  which the last step drops, and never not at all.
- **Draft texts are chosen by size first** and read one at a time by their key.
  A query ordered by time would load every body to sort them, and one long read
  would hold the local engine's single connection to its state. `meta` and `body`
  are the last columns of `drafts`: SQLite goes through a long text to reach a
  column stored after it. With `updated` behind the body, the query for the sizes
  took 0.1 to 0.5 s for 200 drafts of 1 MB; without that it takes 0.3 ms.
- **Labels and excerpts are worked out only for the drafts that match**, since
  each reads the whole body again. The bodies read, 2 MiB at most, are held until
  the matches are known.
- **Memory only**: the table is `:memory:` with `temp_store=MEMORY`, so a draft's
  text reaches no temporary file. The text searched for, a draft and an excerpt
  are never logged.

### 4.5 When local space is not enough: partial cache

What takes up space is mainly attachments and Git history, not text: the text of
50,000 pages and 62.2 million characters is only 192 MB, and the index is
166 MB to 305 MB (the full-text index is most of it). So the text and the index
always stay complete locally, and the rest can be fetched on demand. The index
is large, but what every open reads of it is not: the table a sync scans holds no
excerpts and has a covering index of its own (see §5.2 of the server's database design document):

- **Attachments**: when a separate attachment repository or an S3 backend is
  used, only a cache with a size limit is kept locally; recently used ones are
  kept, and the others are fetched when the page is opened. The attachment
  repository is implemented with Git's partial clone (file contents are not
  downloaded in advance). A separate attachment repository is the default for
  a new space on a provider (the layered setting `storage.assets`: site lock >
  site lock for one tenant > site default > tenant default > the space's
  owner); a space with no remote keeps its attachments on
  the server's disk, §4.14, until an attachment repository is connected, and a
  default that cannot get a second repository falls back to the space without
  an error. See "Where attachments go" in the server's phase 3 tenants milestone document.
  Network requests are kept to one per need: bringing the table of files up
  to date (a pull) is one filtered fetch, with no ls-remote before it (a
  branch the remote does not have is what the fetch's own error says); the
  reads of files that are not cached and arrive together (the images of a
  page, within 10 ms or while the space waits for a fetch slot) are fetched by
  their ids in one request, and readers of the same file share one fetch. A
  batch takes at most 100 files, and stops at 32 MiB of the sizes the table
  knows, because one request has one network timeout for all its files. A
  batch that runs out of that time is fetched again one file at a time, each
  with the timeout of its own, each cached and its readers woken as soon as
  it arrives, so that a batch that runs past its 30-minute limit keeps what it
  fetched. A single file that runs out of its time fails only its own read
  (it may only be too large for the link) and the others are still fetched;
  the repository is marked unreachable unless some file of the request
  arrived, so a dead remote costs one timeout per file, up to that limit. A
  request the remote refuses because some contents are gone is split in
  halves, so the missing file alone answers `not_cached`; a file that the rest
  of its request pushed out of a cache smaller than them together is fetched
  again on its own. An upload is three requests: fetch, push, fetch.
- **Git history**: a space repository can keep only the recent history, and
  earlier versions are fetched from the remote when the history is viewed.
- **A future offline client**: it can choose which spaces to sync; text is synced
  in full, and attachments are downloaded on demand with a cache limit.

Limits: a local-only space has no other copy, so it cannot use a partial cache;
when the remote cannot be reached, attachments and old versions that were not
cached cannot be viewed, and the UI must say so clearly. Partial clone requires
loosening the commands the restricted git executor allows; this is pending
verification (to be verified when the attachment cache is built, not in the
scope of phase 0).

The owner stated clearly on 2026-11-22: once there are many users, local disk
will certainly not be enough, so **we cannot require every space to have a full
clone locally**. In order of benefit, from largest to smallest, in four steps
(all of them hold only for spaces that follow a remote, because the remote is
the real copy; a local-only space is the only copy, and can rely only on quotas
or on putting attachments in object storage):

1. **An idle space is deleted from local disk entirely** and fetched back the
   next time it is opened. Now idle only means closed, and the clone is still
   kept. For a space that follows a remote, every change has already been
   pushed, so there is nothing unique locally and deleting is safe; the index
   can be kept (it is small), so the list and search do not wait for the fetch.
2. **Fetch only the recent history** (shallow clone), and when history is viewed
   ask the remote for earlier commits on demand.
3. **Do not fetch the contents of large files** (Git's partial clone,
   `--filter=blob:none` or by size); attachments are fetched only when someone
   opens the page, and locally only a cache with a limit is kept.
4. **Even the body text is fetched on demand**: locally there is only the index
   and the recently opened pages.

**A lost repository is fetched again.** A space that follows a
remote and has its directory but not its `.git` is the case that steps 1 and 3
make ordinary: the remote is the real copy, so the server's copy can be made
again. The directory is not trusted and not repaired. It is moved aside whole
(`DATA/lost-git/<id>/<name>`, one rename), the space is cloned again exactly at
the remote's tip as in step 1, and what the old tree has that the tip does not
is committed only into a ref (`refs/petalbook/unpushed/<name>`), as added or
changed files, never as a deletion, and never pushed or applied to the new work
tree. The order is: set aside, record `evicted`, clone, keep, clear the journal,
rename into place (the commit point), tell the owners and record the state,
remove the aside tree once its ref resolves. A tree that kept nothing is
removed once it is found again to hold nothing to keep (the start runs the
keeping again against the clone in place; it is idempotent by name). An entry
that cannot be read or placed does not stop the restore: the rest is kept, the
entry is reported in the rescued state and the audit row, and the aside tree
stays, as its only copy. The owners are told once per aside tree, decided by
the audit row that names it; a tree that row says holds such entries is not
looked at again. A stop after any step ends the
same way at the next start. When the remote cannot be reached the tree stays
aside and the restore backs off. The journal is cleared because it records
changes of the clone that is gone; it is cleared in every restore. Attachments
are not affected: the attachment repository's clone holds no contents and is
made again when it is missing. Single-user mode and spaces with no remote keep
refusing such a directory, because there is nothing to fetch from.

Known limits. `DATA/spaces` and `DATA/lost-git` must be on one filesystem: the
tree is set aside by a rename, and when the rename fails the space is refused
as before. What was kept lives in the new clone, so losing `.git` a second time
before anyone acts on it loses the first rescue (an aside tree that stayed
because of entries it could not keep is kept again into the next clone).

Steps 3 and 4 need the remote to support partial clone (GitHub and GitLab do),
and also need the commands allowed by the restricted git executor to be loosened;
neither has been verified. Verify them once on their own before doing it.
Opening a deleted space has to wait for one network round trip, and when the
remote cannot be reached this space cannot be opened; the UI has to say so
clearly.

The 3.1 trade-offs (do steps 1 and 3, do not do steps 2 and 4; use
`--filter=blob:none` rather than a shallow clone; the attachment cache only for
a separate attachment repository) are in the 3.1 contract in
the server's phase 3 milestone document.

### 4.6 External changes and conflicts

- After a fetch brings new commits, rebuild the index of the affected pages and
  run validation.
- When a draft is committed (or a page saved) and the version it is based on is
  no longer the latest: first do a three-way text merge; if a person has to look,
  the draft is kept and they are shown both versions.
- The same rules are used for: a direct edit on GitHub and another browser tab.
  Two devices on one repository merge as in 4.7.

**Merging on save** (`docs/api.md`; `engine/merge/text.go`, `engine/space/mergesave.go`).

- **When.** In `Space.Save`, only where the answer would be a conflict: a save on
  the current version does nothing new.
- **Stricter than 4.7.** Both match lines the same way. Two devices cannot ask
  anyone, so there one version stays and the other becomes a copy; a save has a
  person in front of it, so whatever is in doubt is a conflict. Two edits may
  touch (two items of a list, a paragraph added below one that was edited) when
  their order is clear. The result is then read as Markdown: every block must be
  one that one of the two texts has, in the same kind of place. That catches the
  same paragraph on two lines, a code block opened around text. The place of a
  table row is its table's head, so a row never comes to stand under a head its
  writer did not see. Text that both moved, or one moved and one deleted, is found by
  its lines, so that nothing is there twice or comes back.
- **Cost.** The base is read and the merge is made without the space's lock: the
  save is tried, finds that it has to be merged, and is made again with the
  result, which counts only for the file it was made with (four times, or up to
  sixteen within a second, then it is a conflict). Saves to be merged with one
  page take turns, so that people who save at once do not outrun each other. A merge has a bound in steps and time (`work.go`). What the parser
  takes long for (deep nesting, wide tables, long runs of definitions) is
  estimated from one pass over the text and refused before it is parsed.
- **The base** is a Git blob, found by its rev. The
  file must have the page's id, since any blob can be named. A partial clone
  does not fetch one.
- **A base that is in no commit** is the text a merged save was sent, or a draft
  that was shown merged: the person may have typed on either. Each is a file in `merge-bases/` of the space's state
  directory, beside the rebase log: a table of the state database would tie the
  space to it, and the engine on a phone has none for it. A day, 20 a page; the
  name is the content's hash, so a damaged file is no base. Only the service can
  read them (0600), and they go with their page. Lost, one costs a question.
- **Drafts.** A draft that merges is not `stale`, so nobody is interrupted while
  typing. Every store on an old base merges to find out; the last few bases stay
  in memory for that. `GET` shows such a draft merged, and the sweep applies it.
  A list of drafts (`GetMany`) merges nothing.
- **A draft that was written and is still there** (a crash, or its removal
  failed). It is marked before its file is written, in a column of its own
  (`drafts.applying`, `userstate.ApplyDraft`), and one found marked is never merged:
  made again from its old base it would bring back what somebody took out in
  between. If the file has all it says it goes, at the next sweep, commit or
  store, and the answer names the rev of its own text, which may lack what others
  wrote. Otherwise it waits, stale, for its person. A delay, a hold, new timings
  and a store leave the mark; it ends when the save failed (nothing was written),
  when the person chose the text over the file (`chosen`) and with the draft. A
  crash before the write leaves it too, and then a question that was not needed.
- **A page that is back at an old rev** proves nothing: a rev is the content. The
  app therefore goes by what became of its draft (`committed`), not by whether the
  rev moved, and asks when the server does not remember.
- **History.** The commit is the saver's and holds only their changes: the other
  person's commit is already there, or is made first (commits are by author).
- **Web.** Nothing changes on screen while there is typing the server does not
  have: it goes out on `textRev` and is merged again. With nothing typed the
  editor takes the merged page block by block, so the caret, the scroll position
  and the undo history stay the person's own; undo never takes out what others
  wrote. The save state says it ([editor-and-frontend.md](editor-and-frontend.md), 8.3).

### 4.7 Two devices using the same repository of their own (owner, 2026-11-23)

When signing in is not used and your own repository is connected directly
(§1 of the server's design overview), one repository can be used on several devices:

- **Each device is a clone**. Sync is fetch, merge, push: once each when the app
  is opened, on a timer, after an edit, and when the user taps it by hand.
- **Three-way merge per page**, with pages recognized by the id in the header,
  not by the path: it still lines up when one side renames and the other side
  changes content. The merge rules are the same as in 4.2 (header by field, body
  by line, and the base is the version in the last commit that both sides share).
- **What cannot be merged is saved as a conflict copy**, so neither side is lost.
  The copy is **never public by itself**: it holds the other version whole except
  `publish` and `slug`. The page keeps its public state and its address, and the
  person may make the copy public later, on purpose.
  **A change beats a deletion**: if one side deleted and the other changed, the
  changed page is kept.
- **When a push is rejected**, fetch again, merge, and retry; **never force
  push** (the same as "remote is authoritative" in [storage-and-sync.md §4.1](storage-and-sync.md#41-two-modes-chosen-per-space)).
- This is not real-time collaboration: the two devices see each other's changes
  only after a while. To have several people edit together in real time, use the
  official server.
- The merge code is the same as the server's in 4.2 (in the engine packages, see
  the boundary in [boundary.md](boundary.md)); two copies are not written.

**As built (`Space.Sync`, engine/space/sync.go).** A space is in this mode or
in the remote-truth mode of §4.1, never both. A sync flushes what is pending,
fetches once, and then: equal does nothing; ahead pushes; behind
fast-forwards the work tree and the index for the files that differ; diverged
merges from the three trees (merge base, ours, theirs) reading only the pages
that differ, by blob id, writes one merge commit with two parents, moves the
work tree and the index for the changed files, and pushes. A push the
repository refuses starts again from the fetch, four times at most, and no
push is ever forced. The files that moved are flushed to the disk before the sync
counts as done, and a move that a crash or a power cut stopped is put right
([local-spaces.md](local-spaces.md)). Unrelated histories are the error code `unrelated` and
nothing is changed. Files that are not pages (attachments, `.petalbook/*`) are
taken from the side that changed them; when both changed one differently, ours
stays and theirs is saved next to it as `<name> (conflict copy <7 characters
of its blob id>)<ext>`; deleted on one side and changed on the other, the
changed file stays. Where one side has a file and the other a folder of the same
name (compared as a file system that ignores case does), the folder keeps the
name and the file moves aside, whichever side it is from: a page to
`<name> (conflict copy).md`, still the same page with its id but without
`publish` and `slug`, any other file to the name its conflict copy would have. It
is told as the other conflicts are. A sync that would put a folder where the
person has a file that no commit holds is refused, as for a file.

### 4.8 Packing Git objects (2026-11-24)

Commits are built with plumbing (`commitChanges`), which never makes Git pack
anything, so a clone only ever grew in loose objects: measured at 50k pages, about
90 KB per commit on average and about 250 KB in a 10,000-file folder. `.git` counts
toward quotas, so a local-only space grew without limit.

- **What runs.** `Repo.Maintain` runs `repack -d -q --geometric=2`, then
  `prune-packed -q`, then `commit-graph write --reachable --split`. The repack packs the loose
  objects into a new pack and merges small packs so that each is at least twice the
  size of the next: the pack count stays logarithmic in the history instead of one per
  run, and every object of a merged pack is kept. There is no `-a`, so nothing
  unreachable is dropped. `prune-packed` deletes only loose objects a pack already
  holds; the commit graph is a cache, written in layers (`--split`: a run adds a layer for
  the new commits, and Git merges layers by its size rule, so a run costs the new commits,
  not the history). `safegit.go` allows exactly these three forms:
  `gc`, `prune` and `repack -a/-A/-k/--cruft` stay refused, because they could remove an
  object that a commit in flight has written but not yet referenced.
- **Where it runs (2026-12-07).** Maintenance never holds up a write. Each space has one
  background worker (`maintainer`, `engine/space/maintainer.go`): a trigger starts a run in
  its own goroutine, or does nothing because one is going, and never waits. It takes no
  lock: not the space lock, not `fetchMu`, not the committer's `runMu`. That is safe
  because all three commands write objects only: new packs and the commit graph, and the
  deletion of packs that a new pack contains and of loose objects a pack now holds. None
  writes a ref or the index, and no object that is not in a pack is ever removed (no
  `gc`, no `prune`, no `repack -a`, `-A`, `-k` or `--cruft`, and `gc.auto` is as before),
  so a commit being built (objects written, ref not yet moved), a fetch or a push cannot
  lose anything to it. Git's guarantees carry the rest (checked against Git 2.53 and its
  documentation): `repack` finishes the new pack before it deletes an old one, a reader
  that has a pack open keeps it, and a killed run leaves only temporary files. Nothing
  stays under a lock; no step touches refs, so none had to be kept inside it.
- **Triggers.** Local: the committer counts commits it makes; after 50
  (`DefaultMaintainEvery`) its loop starts a run, after the commit is done. Remote: the
  pusher counts pushed changes and starts a run after every 50th, after the push. The
  committer's own count is switched off while a space follows a remote (`Connect`,
  `initRemote`; `Disconnect` switches it on), so the two never both count. A trigger that
  finds a run going leaves its count as it is and tries again at the next commit or
  change. A failure is a warning in the log; the commits it follows are fine.
- **Close.** `Close` (and so a server shutdown) never packs. It cancels a run that is going,
  which kills its git process through its context, and waits until it has ended, so no
  git process outlives the space. A killed run leaves a repository that passes `fsck`.
  The one thing it can leave is a lock file of the commit graph; once the process is gone,
  the worker removes the lock files that were not there when the run began (only those
  paths), so later graph writes do not fail until a reopen.
- **The count survives a close.** The commits since the last run (for a remote space: the
  pushed changes) are kept in `maintain.count` in the state directory, replaced atomically
  without fsync every 10 commits, at each reset and at Close. It is a hint: losing it
  costs one early or one late run. `Open` reads it, and if it is at the threshold it
  starts the run in the background, so a space that is evicted and reopened often is
  still packed.
- **Cost.** Measured: 100 commits, 10 MB loose, a repack takes 354 ms and adds 1.3 MB
  packed. At the default threshold that is about 0.2 s of git work per 50 commits and a
  space ends about 7x smaller. The repack scales with the loose objects since the last
  run (plus the small packs it merges), not with the space; the split commit graph costs
  what the new commits cost (the whole-graph rewrite, about 1 s at 30k commits, is gone).
  Many users: spaces pack independently, one git process at a time per space, only after
  writing, and no write waits for it.
- **Known issues (round 1).**
  - No test covers a geometric repack in a partial clone (promisor packs). Git releases
    before about 2.49 may fail there; that is a logged warning, not data loss.

### 4.9 The write journal and how commits are cut (approved 2026-11-24)

A local space commits in the background (4.4), so every change is first written to a
journal in the state directory (`pending.journal`, `internal/space/journal.go`) and
fsynced before the files are touched. A crash between the write and its commit is then
recovered at the next start. This section is the redesign the owner approved on
2026-11-24. It ships as seven PRs (round 2), and each part below names the PR that
delivers it. On-disk formats change freely before the first release: there is no
compatibility or migration code for older journals.

**Where it stood before round 2.** The journal recorded intents: `w path rev` (a file
written with this content), `l from to` (a move whose links must follow), `b`/`bd`,
`u`/`ud` (bindings in `space.yml`), `f`/`fp`/`fd` (a type field rename), `m`, `r`, `t`,
`d`. Recovery re-derived the work from whatever was on disk. The committer staged the
working tree when its timer fired (`git add -A` on the pending paths) and, after a
commit, rewrote the journal from its in-memory map of pending paths instead of by
position in the journal.

**Known issues this fixes.**

1. Redoing `l` after a crash is not idempotent. `finishLinkRecs` runs `relink` again on
   content that may already be rewritten, so relative links without an `id` can become
   wrong (`A/B/A/B/y.md`). A remote `moveIntent` records `l` for every name it tries,
   and the undo paths never close them.
2. A background commit can split one rename in two: `tx.touch` comes before the write
   loop of `writeEdits`, and the commit's `add -A` stages whatever is on disk when its
   timer fires.
3. The commit log has three narrow windows:
   - (a) a save appends `w` but hands its path to the committer only later, in
     `afterWrite`; a commit in between rewrote the journal from the pending map and
     dropped the record;
   - (b) a failed or partial append at runtime was not cut back, so the next record was
     glued onto the fragment and both became unreadable;
   - (c) a file the server created and that was changed outside PetalBook before
     recovery is skipped (its `w` no longer matches), so it is never committed.
4. "Still typing during a save": when a save rewrites links, an editor that kept typing
   still holds the old text, and its next save writes the old paths back.

**The design.**

- **Framed records** (PR 1). Each record is one frame, one per line:
  `LLLLLLLL CCCCCCCC SSSSSSSSSSSSSSSS {json}\n`. L is the length of the JSON body, C
  the CRC-32C of the sequence number (8 bytes, big-endian) followed by the body, and S
  a sequence number that rises by one per frame. All three are fixed-width hex, so the
  file stays readable with `less` and `grep`. An append that fails (a short write or a
  failed fsync) is truncated back to the last good offset; if that truncation fails
  too, the next append retries it first. At startup the journal is read up to the first
  frame that is cut short, whose sum or end does not match, or whose number does not
  rise. The rest is logged (a warning for an interrupted append, including a block of
  zeros a file system left, an error for damage) and cut off. Nothing is refused, and a
  sound frame whose body is not a record is reported and passed over. Numbers continue
  across trims while the server runs, and from the last frame after a restart.
- **Trim by position** (PR 1). When a commit takes the pending paths it also takes a
  journal position S. That is the last frame number, or, if a change is running (it has
  journaled but not yet handed its paths over: `committer.begin`, called by `mutate`),
  the number just before that change began. After the commit the journal keeps every
  frame after S byte for byte, the frames of records still open (`b`, `u`, `l`, `f`
  until their `…d`), and a fresh `t` record for each path whose commit failed. This
  fixes 3a.
- **Record types** (PRs 2 to 6). These replace the intent records:
  - `x tx author`: a transaction begins;
  - `p tx path oldHash newHash [moveFrom]`: one per file. Content up to 64 KB is inline;
    larger content goes into one staged file per transaction, `tx-<n>.blob`;
  - `a tx`: applied. It is not fsynced, because replay is idempotent;
  - `c tx`: the transaction is in Git;
  - `k tx`: aborted.
- **Prepare, then apply** (PR 2 for save and `writeEdits`; PR 4 for moves and relinks).
  Under the space lock the whole change is planned first: the save, the moves, every
  link rewrite. Then `x` and the `p` entries are written with one fsync, and only then
  is the change applied.
- **Redo is a pure replay** (PR 2). A file already at newHash is skipped. A file at
  oldHash gets the new content. A file at any other hash was changed outside PetalBook
  and is left alone. Nothing is parsed again, and `l`/`ld` go away (PR 4). This fixes
  1 for local spaces.
- **A consistent commit snapshot** (PR 3). The committer takes only the applied
  transactions up to S, builds the tree from their recorded blob hashes with
  `update-index --index-info` instead of `add -A`, and after the commit keeps the
  records after S. Touch moves after apply. This fixes 2 and 3c.
- **Owner decision 1.** When a file was changed outside PetalBook before recovery, Git
  records the server's version. The outside edit stays in the working tree as an
  uncommitted change and is never lost.
- **Remote spaces** (PR 5) use the same unit. Undo writes `k`, and old contents come
  from the parent commit. This fixes 1 for remote spaces.
- **Owner decision 2.** A remote change that a crash cut short before its push is rolled
  back at startup, unless HEAD is already on the remote. The user never got a success
  reply, because remote mutations answer only after the push.
- **Fold-in** (PR 6). `b`/`u`/`f` become extra `p` entries for `space.yml` and the type
  files.
- **Issue 4** (PR 7, API and web). The save response adds `textRev`: the rev of the file
  as the client's text produced it, before this save's link rewrites. If its text
  changed since it sent the save, the editor sends `baseRev = textRev`, and the server
  rebases through the step it already logged.

**The seven PRs.** 1: framing, sequence numbers and trim by position (3b, 3a).
2: prepare/apply/replay for save and `writeEdits` (1, local). 3: the committer cuts by
transaction from blob hashes, with touch after apply (2, 3c). 4: moves and relinks as
one transaction, removing `l`/`ld`. 5: the remote path, with `k` and the rollback at
startup (1, remote). 6: fold in `b`/`u`/`f`. 7: issue 4, API and web.

**Cost (PR 1).** One save is still one append: one `write` and one fsync. The frame adds
35 bytes of header to the JSON body (about 120 bytes for a `w` record with an author),
plus a CRC-32C over it (hardware-accelerated). `begin` and its end are two short lock
pairs per change, with no I/O. The trim after a commit reads the journal once. The
journal then holds only what came after the last commit, plus open records. Before
round 2 the trim rewrote it from memory; both write it once and fsync. The commit
itself is flushed before the trim (`core.fsync=all`: its objects, the index and the
branch), or a power cut would leave a branch at a commit that is not there and no
journal to make it again from. That is one fsync per object, 1 to 2 ms for the commit of
a save, in the background; a commit of 5,000 files took 1.3 s in place of 0.6 s.

**What PR 2 does.** In a local space a save and `writeEdits` (link rewrites, field
renames) journal one transaction before writing: `x`, then one `p` per file with the
blob ids before and after and the new content. A save whose write fails writes `k`, so
it is not replayed; after the writes comes `a`, without an fsync. `x` counts the frames
of its transaction, and a transaction that is not all there (its append was cut short,
so none of its files was written) is dropped whole. Recovery replays each `p` of a
transaction that has neither `k` nor `a`, by hash and in journal order among the older
records, so replaying twice is replaying once. A transaction with `a` is not written
again: its files may have changed since, even back to the old bytes. Its paths are only
committed where the file is still at the new hash. The `a` record is unsynced, but the
next synced append makes it durable, so only the last transaction before a crash can
lack it while applied, and its files are then at the new hash or untouched. Content
that cannot be read back is logged with the path and the transaction. Inline content
is bounded per file (64 KB) and per transaction (1 MB); the rest is staged, and neither
startup nor the trim reads staged files.
`writeEdits` also closes the change's open `l` records in the same append (an `ld` per
record). Without that, a crash after the rewrite was journaled would leave `l` open, and
the next start would plan the links again from files that are already rewritten: issue
1 again. The `l`/`ld` records themselves go in PR 4. `finishLinkRecs` now closes its
record through the same transaction. A space that follows a remote keeps the `w`
records until PR 5. Staged `tx-<n>.blob` files go when the trim drops their
transaction, and at startup when no record names them.

**Cost (PR 2).** A save up to 64 KB still costs one journal fsync, plus the file's own,
as before. The journal append now carries the content (its size plus about 250 bytes),
and there is one more unsynced write for `a`. Content over 64 KB costs two fsyncs more
(the staged file and its folder). A move that rewrites 1,000 files of about 1.5 KB each
was measured three times each way. On disk it took 0.94 to 1.13 s before and 1.00 to
1.18 s after, which is noise. On tmpfs, where an fsync costs nothing, it took 423 ms
before and 489 ms after. The journal for that change grows from 116 KB to 1.7 MB, read
once by the trim after the commit.

**What PR 3 does.**
- **Holding a change.** What a running change touches or applies is held until the
  change ends (`committer.begin`), so a commit never takes part of one: a move with all
  its link rewrites is one commit (issue 2). The one change that needs a commit of its
  own in the middle, a repair of the way to a folder, uses `FlushChange`.
- **Touch after apply.** A transaction's files are handed to the commit by `Applied`,
  after they are written, with the blob id each was written with. `writeEdits` no
  longer touches before writing. `afterWrite` skips a path the transaction already
  covers with the same content.
- **Commits from recorded blobs.** Such paths are committed from the recorded blob, not
  the work tree (`gitstore.CommitPathsAs`). `hash-object -w --no-filters --stdin-paths`
  writes the blobs in one process where the file still has that content. Where it does
  not, the content comes from the journal (`hash-object --stdin`, one process per such
  file). The index gets it with `update-index --index-info`. An edit made outside
  PetalBook therefore stays in the work tree as an uncommitted change (owner decision
  1). Paths of the older record types, and any path a later record of another type
  names, are staged from the work tree as before.
- **Recovery.** Recovery does the same: a transaction's file is committed as the server
  wrote it when the replay leaves it at the new content, or when the transaction was
  applied. A transaction that never was applied and whose file is at neither content is
  given up (`k`): what it would have written never was on disk.
- **Edge cases.** A path a transaction wrote keeps its Git mode (an executable page stays
  one). When one author's commit fails and another's is made, the trim journals the
  failed path again as an applied transaction of its own, with its content, so the retry
  still commits what the server wrote. A path with recorded content is committed without
  looking at the work tree, so a change that deletes or moves such a file must touch the
  path (`Touch` says so).
- **Pages made by the server** (`createNamed`) are now transactions: applied once the
  name is taken, given up (`k`) when another file holds it. A page made and then
  changed outside before the next start is committed as the server wrote it (3c), and a
  name another file held is still never committed.
- **Cost.** Measured three times each way on disk, a commit of a move rewriting 1,000
  files of about 1.5 KB took 136 to 232 ms before and 184 to 234 ms after. The extra
  part is a stat per file and an `update-index` process. A save adds no fsync and no
  git process.
- **Remote spaces** are unchanged (PR 5).

**What PR 4 does.**
- **Page moves.** A page move (`Move`, and a save that renames) first takes the new name
  as a second name of the file (a hard link, `moveNamed` with reserve), journaled as `mr
  From To`. It then plans the links and journals one transaction. That transaction holds
  the move as a `p` record of the new name with `From` set, the page's content (its own
  links rewritten when they change), and every other rewritten file. After that the
  files are written, the old name is removed, and `a` follows.
- **Recovery of page moves.** Replay writes the new name if it is still at the old
  content (or makes it from the old name's content if the second name was lost). It
  then removes the old name if that is still the same file or the old content. An `mr`
  that no transaction (one not given up) completes is taken back: the new name goes if
  it is still a second name of the same file. Nobody was told that move was made.
- **Folder moves.** A folder move journals `md From To`, then renames the folder. It
  plans the links and journals the transaction, with a `p` record of the folder (`Dir`)
  and the rewritten files, before `space.yml` is edited, and writes the files after.
  Recovery finishes the rename forwards only for a transaction not journaled applied,
  and only if the folder is still at its old place and nothing is at the new one;
  anything else is left alone and logged. An applied move is never made again, so a new
  folder under the old name, or a folder renamed by hand since, stays where it is.
  Without a transaction, the folder goes back (`mdd` closes an `md` whose rename failed), so the bindings, edited
  only after the transaction, never point at a folder that went back.
- **No more `l`/`ld` in local spaces.** Nothing is planned again at recovery.
- **Commits.** The moved page's new name is committed from its recorded blob, and its
  old name as gone (a known path with no blob id is committed as a deletion, without
  looking at the work tree).
- **Failures.** A move that fails after its transaction was journaled fails the change,
  and the next start finishes it. One that fails before has its name taken back. An
  append that fails and cannot be cut off again may still be on disk: the transaction is
  given up (`k`) at once, and if even that fails, it is logged as a change that may be
  made at the next start.
- **Remote spaces** still journal `m` and `l` and finish them forwards, until PR 5 rolls
  their changes back instead (done in PR 5).
- **Known issue.** The files of a moved folder that are not rewritten are still staged
  from the work tree (their `t` records). Reading every file to record its blob would
  cost as much as the folder is large.

**What PR 5 does.**
- **Same transactions.** A space that follows a remote uses the same transactions as a
  local one, for saves, rewrites, created pages, and page and folder moves (`mr`/`md`
  and their transaction). `Applied` journals `a` there but hands nothing to the
  background committer, because the change commits and pushes itself. `l`, `ld` and
  `m` are gone everywhere, with `finishLinkRecs`, `pendingLinkRecs` and `finishMove`.
- **The parent commit.** Each remote change journals the commit it starts from (`rp`),
  and journals it again after a repair of the way to a folder has been pushed.
- **Undo** gives the change's transactions up (`k`) in one append before the files are
  put back from that commit. The files git is about to put back are journaled first
  (`g`), and flushed before the journal is cleared. If that fails, the journal stays,
  changes are refused, and the next pull takes the change back again.
- **Startup (owner decision 2).** A remote space does not replay its journal. The
  journal holds at most the one change that was not finished: it is cleared once a
  change is pushed or undone. If HEAD has moved past the parent and is on the remote as
  the clone last saw it, the push went through and the change stays. Otherwise the
  folders it renamed go back, and `Discard` puts HEAD and every file the records name
  (with `space.yml` when bindings or a field rename were involved) back to the parent
  commit. Nothing reaches the network. A commit whose push went through unseen comes
  back with the next sync. When the change stays, its files are still put back to HEAD,
  so nothing half written remains of a step after the push (a crash between a pushed
  repair of the way to a folder and its `rp`). Folders a record names (`md`, a folder
  `p`, a folder respelling `r`) are renamed back, and never passed to `Discard`, which
  gets only files; the one folder that goes is one a repair of the way made where a file
  was, once nothing else is in it. `l`, `ld` and `m` left by an earlier build are logged and passed
  over. A rollback that cannot be done never stops the start: the space opens and
  refuses changes, keeps the journal, and takes the change back at the next pull, when
  the notice is cleared, or at the next start, before it lets changes in again. Folders are looked for
  by their exact names in the listing of their parent. A rename to another spelling of
  the same name goes through a third name, because a case-folding Linux file system
  takes a direct one for nothing.
- **Outside edits, whether the change stays or is taken back.** The start does not put
  back every file the records name. For each, it compares the disk with the commit the
  files go to (HEAD when the change stays, the parent when it is taken back) and with
  what the change itself may have left there: the other of those two commits, the
  contents its `p` records wrote or started from, no file at the old name of a move or
  rename (a `p` record's `From`, the old and middle names of a respelling `r`), and for a
  name the change took as a second name of another file (`mr`, `r`) that file's content
  (`splitForRecovery`, one hash per file and a few `BlobIDAt` lookups, at a recovery
  only):
  - as the commit the files go to has it (or absent where it has none): nothing is done;
  - as the change may have left it: the file is put to that commit (to HEAD when the
    change's write never reached the disk; to the parent when the change is taken back);
  - anything else (a different content, a deletion, a file made anew, a link or any
    file that is not a regular one): an edit made outside PetalBook while the server was
    down. It is kept and logged by name, and handed to the same commit step as the files
    an earlier run wrote and did not commit (`commitRecovered`), so it becomes a commit
    on top of HEAD (the change's commit, or the parent after a rollback) and is pushed
    by the first sync. A link is committed as a link and never followed. The same step
    runs when a rollback that failed at the start is made later (`retryRollbackLocked`).
  A file that git was putting back already (`g`) is different: git takes a file away and
  writes it anew in place, so one that is not there, empty, or only the beginning of what
  a commit has is of a git that was killed or of a power cut. It is put back, not taken
  for an edit, and nothing of it is committed.
  A name counts as there only as its folders list it exactly: on a file system that folds
  case, another spelling finds the file, and a change of case must put back both
  spellings (`Discard` removes the new and checks out the old). A spelling that is the
  same file as one kept as an outside edit is not put back, since writing it would
  overwrite the edit.
  This tells an outside edit from the change's own write only because every write the
  journal covers is atomic: a temporary file in the folder, synced, then a rename, a
  link or a removal. Where the file system has no hard links, the copy that stands in
  for the link goes through a temporary file and `renameat2` with `RENAME_NOREPLACE` on
  Linux (a look at the name, then a rename, elsewhere and where that is not supported;
  our own writers cannot race it, as creates run under the space lock).
- **Answers after the push**, as before.
- A commit made outside the journal (the clone ahead of the remote) is still pushed by
  the first sync or set aside, as before.

**What PR 6 does.**
- **Every write is a transaction.** Pages, settings (`space.yml`, tags, preferences,
  templates, types), attachments, created folders, deletions, the copies a repair keeps
  aside, and the files a repair of the way to a folder puts back are all journaled as
  transactions. A change journals what it is about to write (`txn.journalFiles`, with
  `writeFileIn`/`removeFileIn` for the common case), then writes, then journals `a`. A
  transaction that a failed change never got to is given up (`k`) when the change ends.
  A removal is a `p` record with no new content; replay removes the file if it is still
  at the old content.
- **Folder moves** are one transaction:
  - the folder (`Dir`);
  - an entry for each file that moves with it (`Ref`: its content is not in the
    journal, and its blob id comes from the content a change recorded for it, else
    Git's index, else the file itself);
  - the rewritten links;
  - `space.yml` with the bindings moved, written first so that a failure takes the move
    back.
- **Folder deletes** journal one transaction up front with the pages, the placeholders
  and `space.yml` without the bindings of what goes.
- **Field renames** are one transaction with the type file, every page and the views.
  It is put together page by page (`txBuild`): content past the inline bounds goes to
  the staged file through a buffered writer as it comes, the append is written a
  megabyte at a time, and the pages are written back reading the staged file through
  one handle.
- **`space.yml` that has to be repaired first** (unusable, or the way to it not a
  folder) is put right first, in transactions of its own (the copy kept aside, the way
  cleared). The edit itself is still in the change's transaction, so no crash leaves the
  bindings of a moved or deleted folder under its old key.
- **A failed commit** keeps its paths in the journal by trimming them into transactions
  of their own: content, removal, or a reference to a blob. Deletions and the old names
  of moves are still committed after a restart.
- **A rename through a third name (`r`)** is finished forwards only when the move's
  transaction is there, and otherwise taken back, with the `mr`/`md` take-backs run
  after it.
- **Removed:** `t`, `d`, `w`, `b`/`bd`, `u`/`ud` and `f`/`fd`/`fp`, with
  `recoverBindings`, `recoverFieldRename`, the committer's open records (`Done`) and
  `txn.bind`. The journal now holds only `x`, `p`, `a`, `k`, `mr`, `md`, `mdd`, `rp` and
  `r`.
- **What still falls back to the work tree:** the committer stages a path from the work
  tree only where no blob can be recorded. That means a thing moved aside that is no
  file, a file stuck under a third name after a failed rename, and repositories with
  SHA-256 object names.
- **Cost.** A field rename over 50,000 pages of about 400 bytes each, on a seeded space
  on disk, was measured before and after:

  | | Before | After |
  |---|---|---|
  | Rename | 22.9 s | 22.5 s |
  | Commit | 46.7 s | 44.7 s |
  | Journal | 14.8 MB | 10.5 MB |
  | Sampled peak heap in use (includes garbage not yet collected) | 233 MB | 274 MB |

  The page contents are no longer held in memory; what remains are the records (path
  and blob ids, about 400 bytes a page) and the index's own work.

**What PR 7 does.**
- **Where a save rewrites the text it was sent.** A save whose base is behind the file
  only by the service's link rewrites (a page it links to moved) gets the same rewrites
  (the rebase steps). A rename's relink also rewrites the page's own file, but only
  when its relative links change, which a rename in the same folder does not (and
  links of a page to itself are not indexed, so a rename leaves them to the id repair
  of the next save). In practice it is the rebased save.
- **`textRev`.** `Save` returns `Page.TextRev`: the rev of the page file as the caller's
  header and body make it, before those rewrites. The answers to `PUT …/pages/{id}`
  and `POST …/commit` carry it (`toSaved`); nothing else does. Equal to `rev` when
  nothing was rewritten. Ids added to links on save do not count: they come back on
  the next save.
- **The step it leads by.** When a save was rebased, the rewrites are made to the
  sent text one step at a time (`rebaseSent`), and each is logged as a step of that
  text, from the rev of the sent file onwards, the last ending at the rev written. A
  rename's relink then logs its own step from there, as before. A save with
  `baseRev = textRev` finds that chain in the rebase log and is rebased like any
  other; a file changed otherwise since is the usual conflict.
- **Web.** When a commit comes back with `textRev ≠ rev` and the person typed while it
  was out, the save controller keeps the editor's text and bases its next store on
  `textRev` (and the local draft too). With nothing typed it takes the server's text
  into the editor, the same way as a change made elsewhere, so the old link is not sent
  back by the next edit.
- **Other writers.** MCP `page_update` sends the rev the agent read: `edits` work on
  the file as it is, and a whole `body` is rebased (`UpdateBody`). Neither needs `textRev`.
- **Cost.** One field in two answers. A save that rewrote nothing does what it did
  before. A rebased save hashes the sent text once per step and logs as many steps
  more in the rebase log (one short line each); the rewrites are made once, as before.
- **A closed tab.** The local draft written after such a commit is on `textRev`, and
  its sent list holds the committed file with `onto = rev`. Opened again while the
  file is still at `rev`, the text is restored on `textRev` without a conflict
  (`planRestore`, seed `textBase`) and stored on it.
- **An older version as the sent text.** The steps of the sent text are logged with
  `addNew`: a rev that already has a step keeps it (the sent text can be an older
  version of the file, which a draft may still be based on). A save on that
  `textRev` is then a conflict, as without these steps.
- **Not covered.** A commit the server makes by itself (the idle draft commit) answers
  nobody: an editor that kept typing finds a file that is not its own text (it has
  the rewrites) and shows the conflict dialog. Nothing is lost.

**Known issues (PR 3).**
- `contentAt` read and scanned the whole journal once per path whose file was changed
  outside PetalBook. Fixed in PR 4: the journal keeps where each frame is, and reads
  only that frame.
- In a repository using SHA-256 object names no recorded blob id (SHA-1, `page.Rev`)
  matches, so every path falls back to the work tree, and owner decision 1 does not hold
  there.

**Known issue (PR 2, accepted).** The `a` record is not synced. After a power loss (a
process crash does not lose it), the last transaction may be replayed although it was
applied. If an edit made outside PetalBook restored that file's exact old bytes in the
same window, the replay writes the new bytes over that edit. It takes both events
together, so it is accepted.

**Notes for the later PRs.**

- Frame numbers are not stable across restarts once the journal has been trimmed empty
  (they start again from 0). A transaction id that names a file, such as
  `tx-<n>.blob`, must either be removed when its transaction is trimmed, or be cleaned
  up at startup if no frame names it.
- `append` always fsyncs. The unsynced `a` record needs a variant that does not.
- The "change still running" mark of PR 1 becomes "the first transaction not yet
  applied" in PR 3.

### 4.10 Commits built from the changed folders, and group commit (round 3)

**Commits built from the changed folders.** A commit no longer goes through the whole
index. `gitstore.commitByFolders` takes every path with its blob: the content a
transaction recorded, or, for a path with none, the file hashed in one `hash-object`.
It then:
- reads the trees of HEAD on the way to each changed path (one `cat-file --batch`);
- changes them in memory;
- computes the new trees' ids itself (SHA-1, in git's entry order), writes them all with
  one `mktree -z --missing --batch`, and checks that git made the same ids;
- commits the new root (`commit-tree`) and moves the branch from where it was (a
  compare-and-swap).

The real index gets the new entries of these paths only, first, in one `update-index`
written as a split index (`core.splitIndex=true`), so only a small file changes and the
shared index is rewritten rarely. Because the index is written first, a commit is not
made while someone else holds the index.

What stays as it was:
- **Only our paths:** a person's own staged changes stay staged and uncommitted.
- **Modes:** an executable page keeps its mode.
- **Folders:** a folder whose last file goes leaves the tree, and a file where a folder was
  replaces it.
- **Commit messages:** a move is found by its content, or as the only page gone and the
  only page come.
- **Case:** a change of case is a path gone and a path come, as before.
- **Modes and attributes:** a path hashed from the work tree takes the file's mode, as
  `git add` does. When a `.gitattributes` file (along the paths, or in `.git/info`) has
  git change a file on the way in (a filter, line ends, an encoding, per `check-attr`),
  the commit goes the index way. The global attributes are never read: the runner has
  git ignore the global and system configuration.
- **Old way:** a path that is a link or no regular file, or a repository that is not SHA-1,
  still goes the index way. Packing is unchanged.

**Group commit (remote spaces).** A change of a space that follows a remote still runs
under the space lock up to its commit. Then it joins the queue of changes waiting for
their push (`r.pending`) and waits for its own answer only.

- **One pusher per remote space** (`runPusher`). It starts when the space opens with a
  remote (`initRemote`) or connects (`Connect`), and ends on `Disconnect`, on a
  `Connect` that replaces the remote, and on `Close`, which waits for it.
- **The loop.** While the queue is not empty, the pusher takes it as one group and pushes
  it (`pushGroupLocked`). It lets the space lock go while git pushes, so changes that come
  meanwhile are made and committed on top, without fetching, and go out with the next
  group. Git commands run under the space's own context (`s.ctx`), never a request's.
- **Answers.** Each change has its own `done` channel, closed once a push has its commit
  or the change was taken back. Nothing is handed from one request to another, so a
  request never pushes for others and never waits for writers that keep coming.
- **A request that stops waiting** (`mutateIn` with a context that ends) is answered with
  that context's error. Its change stays queued and is still pushed; only a refused push,
  which needs the change made again, drops it, because nobody is left to make it again.
- **Push outcomes**, as before:
  - a push whose outcome cannot be told (what the remote has cannot be read after it) is a
    failed push: no change of it is answered as done;
  - the journal is trimmed up to the last change pushed;
  - a refused push takes back every waiting change, last first, from its parent commit,
    and each request makes its change again on the new tip, at most `maxAttempts` times;
  - a failed push answers each change with the failure.
- **Repairs.** A repair of the way to a folder (which pushes on its own) drains the queue
  first: no new change joins it while it goes out (`draining`), so the repair cannot be
  starved.
- **Changing the remote.** `Disconnect`, `Connect`, `Accept` and `Close` first drain the
  remote (`drainLocked`): from then on no change is queued (it is refused as unavailable,
  or with `ErrClosed` on `Close`), and they act only once the queue is empty and the pusher
  is idle. A change queued before goes out through the remote it was made for, and its
  undo can no longer run after the remote was removed, replaced or its history accepted.
  The earlier design (whoever found nobody pushing pushed) left a moment between two
  pushes with changes queued and nobody pushing; one of these could take the lock then,
  and the waiting change pushed through the old remote and undid itself over the result.
- **Panics.** A panic in the pusher (a bug, or a test's crash) reaches the requests
  waiting on that group, which raise it again, and the pusher goes on in a new goroutine.
- **The next start** takes back an unpushed group to the commit its first change started
  from (the first `rp` in the journal).

**Cost**, measured on this server (8 cores, shared), on a seeded space of 50,000 pages in
100 folders, 40 commits of one save each, before and after:

| | Before | After |
|---|---|---|
| Local commit, mean (p90) | 114 ms (118 ms) | 20 ms (24 ms) |
| Git commands per commit | 11 | 7 |
| Remote space, sequential changes | 6.3/s | 15.1/s |
| Remote space, 8 writers at once | 6.2/s | 15.5 to 30.8/s |

The 8-writer figure spans runs on a loaded machine (load average up to 13 on 8 cores).

**The background pusher**, measured on a shared compute node (8 cores reserved for
the job, otherwise idle), on a seeded space of 50,000 pages in 100 folders and a local bare remote: changes
per second over 15 s, two rounds each, before (the change that found nobody pushing
pushed) and after (one pusher per space):

| | Before | After |
|---|---|---|
| 1 writer | 10.9, 11.2/s | 11.2, 11.2/s |
| 8 writers | 17.4, 19.9/s | 17.8, 18.5/s |
| 1 writer, `GOMAXPROCS=4` | 11.1, 11.1/s | 11.1, 11.0/s |
| 8 writers, `GOMAXPROCS=4` | 20.5, 20.2/s | 17.9, 20.1/s |

The two are the same within the spread between runs: the redesign is for correctness,
and costs nothing measurable. A push and its group's answers still take the space lock
the way they did; the pusher adds one goroutine per remote space, idle on a condition
variable when nothing waits.

A commit's cost grows with the folders it changes: the trees on the way to each changed
path, about 40 bytes an entry. It does not grow with the number of pages. Memory is those
trees for the duration of one commit. The split index adds one shared index file in
`.git` the size of the index (4 MB at 50k pages), rewritten when a fifth of it has changed
(git's default).

### 4.11 Git lock files: Close and crashes (#78, #79)

Git takes a lock file (`HEAD.lock`, `index.lock`, `refs/**/*.lock`, `packed-refs.lock`,
`config.lock`) for each write and removes it when it ends. A git that is killed before
that leaves the lock, and every later command that needs it fails, including the startup
rollback of an unpushed change.

- **Stopping git.** Each git runs in its own process group (Unix) or job object (Windows).
  A canceled context sends the group SIGTERM, on which git removes the lock files it holds,
  and SIGKILL one second later if anything of it is still there; on Windows it ends the job,
  so ssh or a remote helper under git ends with it. A server that dies (a crash, an
  out-of-memory kill, kill -9) takes its git with it: on Linux git is started with
  `Pdeathsig` (SIGTERM, so it still removes its locks), on a thread held for the command
  (Linux signals when the starting thread ends); on Windows the server holds the job's only
  handle, which closes when it dies and so kills the job (a child git starts in the moment
  before it joins the job escapes; git starts none that early). The local writes under a
  lock (`lockingWrites`, below) are left out of this: they are short, and one cut off half
  way leaves its lock and a half-made change; it finishes as before. On macOS and the BSDs a
  git can outlive a crashed server. Cost per command: one locked thread on Linux (the
  goroutine waits for git anyway), four handle calls on Windows.
- **Close.** Commands that write the index, a ref or the configuration under a lock file
  (`lockingWrites` in `gitstore/safegit.go`) are not stopped by canceling. They end at the
  caller's deadline if it set one (a restore checks out a whole space under its own), and
  after 2 minutes otherwise. Network commands are canceled. A network command whose caller
  goes on through Close (`landedAt`, which asks whether a push whose answer was lost went
  through; a repair of the way to a folder) has `gitstore.StopGrace` (5 s) once the space's
  context has ended (`gitstore.Options.Stop`), not the network timeout: a remote that answers
  still tells, a hung one no longer holds Close. When it cannot tell, the change is taken back
  as after any push whose outcome is unknown, and a push that did land comes back with the
  next sync.
- **Shutdown of the engine.** Requests still running when the 15 s grace of the HTTP
  shutdown ends are canceled (`http.Server.BaseContext`), and their git with them.
- **Crashes.** When the server holds `DATA/serve.lock`, no other PetalBook process uses
  its clones. Opening a space or an attachment repository then removes the lock files
  older than 60 s at the top of the Git directory, under `refs/` and `logs/`, and
  `objects/info/commit-graphs/commit-graph-chain.lock`, before the recovery. Each
  removal is logged. Nothing else under `objects/` is touched.
- **Single-space mode** (`petalbook-engine serve --space`). The engine holds the space's
  lock, so no other PetalBook uses the repository, but the folder is the person's own and
  their own git may hold a lock for minutes (a commit whose message is being written, `git
  add -p`). The same old locks are removed only when no git is seen working there
  (`Options.ClearStaleGitLocksIfNoGit`, `gitstore.GitWorkingIn`), and only looked for when
  there is one: on Linux, no process named `git` whose working directory is in the work tree
  or its Git directories (one whose directory cannot be read counts, unless its owner,
  groups and capabilities show that it cannot write where a lock may be; on a file system of
  another computer, or an unknown one, that is never shown); on macOS and Windows,
  no process named `git` at all; elsewhere the locks are left. Left locks are logged.
- **Known issues.**
  - On macOS and the BSDs a git can outlive a crashed server; a lock it holds is removed
    once older than 60 s, while that git could still be writing. On Linux the same holds
    for the local writes under a lock, which are left running on purpose: a long one (a
    restore's checkout) still going after a crash can have its `index.lock` removed by the
    next server once it is 60 s old.
  - On Linux only git itself dies with the server; what it started ends when its pipes
    close.
  - In single-space mode, a git working in another linked checkout of the same repository is
    not seen.

- **Moves of the files of a space that follows a remote.** A pull, a history that is
  accepted, a connection and the switch of the attachments have git move the work tree.
  Each is noted in the Git directory before (`engine/space/move.go`, `remote_move.go`),
  and the note goes when every file moved and every folder on the way to one is flushed. A
  note found at the open, at a pull or by a change means that git was killed or the power
  went: the files of the move that are missing, old, empty or written in part are put
  right, a damaged index is made anew, and nothing of it is committed or pushed. A move
  goes on to where it was going, except one that nobody was told of yet (accepting,
  connecting, the switch): cut short before the branch moved, it is taken back, with the
  folders git had made for it that have nothing in them. A change whose taking back was
  cut short is taken back before the space is disconnected or connected anew. A lock
  younger than 60 s may be a living git's: changes are refused meanwhile and the next pull
  tries again. What a person changed in the folder is left as it is and not committed:
  the space then refuses changes with the error `clone`, as at any start that finds such a
  change. Before the reset of a diverged pull, of an accepted history and of the switch
  the clone is looked at for such changes; a look that fails is made again with the next
  change or pull. The notice that unpushed commits were set aside stays until it is
  cleared, also when the move after it is cut short; what else is wrong is shown then.
  Where git refuses to move because it would write over a person's file, nothing has
  moved, and the refusal stays until the notice is cleared. Disconnecting moves no file.
  The flush is of the files that changed, never of the whole space: a pull of
  5,000 files took 1.07 s in place of 0.90 s, and a pull of one file, a pull that
  brings nothing and an open take what they took.

### 4.12 Removing attachments no page refers to

The contract is `docs/api.md`, "Attachments no page refers to"; this is how it is built
and what a host (the server) has to give it. It deletes users' files, so each rule is
checked again at the moment it matters.

- **References.** The index keeps `asset_refs(path, page)`: every file under `assets/`
  a page's text names (the images and links of the body, the cover, and any mention of
  a path that starts with `assets/`, in code blocks, HTML and reference definitions
  too), by `index.RefKey` (case folded, composed Unicode). It is written and cleared
  with the page's other rows (a rebuild, an edit, a rename, a move, a delete). It is not
  capped (`missing_asset` rows are). The files of `.petalbook/` and the files the index
  could not take for pages (no id, a bad header) are read for mentions at removal, and
  a host passes the drafts' references (below).
- **What may be removed.** `engine/space/cleanup.go` lists and removes only a regular
  file under `assets/`, committed and unchanged since, whose newest adding commit is at
  least 7 days old: one `git log --diff-filter=A` over `assets/` (names and times, run
  only when some file is unreferenced), one `ls-tree` and one `git status`. The walk
  never follows a link; a path that goes through one, a folder, a dot name and anything
  outside `assets/` is `invalid`.
- **The removal** runs under the space's lock: the index is looked at again for files
  changed on disk, every path is judged again (invalid, missing, referenced now by a
  page, a draft or a setting, younger than 7 days), the files go as one journaled
  transaction, and one commit holds them (`FlushChangeAs`: what was pending is
  committed first, by its own authors, so the commit has nothing else), with the line
  `PetalBook-Removed-Attachments: <n>` in its message. A space that follows a remote
  commits and pushes it like any change (`txn.message`). A crash leaves the files all
  removed (and committed by the next start's recovery with the same message and line, because
  the journal holds the message of the transaction, record `m`) or none. The list of removals is `git log --grep` for that line over the history, the
  last 30 days of it; a restore reads the contents from the parent of the removal
  commit and puts the files back as one journaled transaction and one commit
  (`PetalBook-Restored-Attachments`).
- **What the server gives.**
  - Drafts: `Space.SetAssetRefSource(func(ctx) ([]string, error))`, called for every
    listing and cleanup (a cleanup asks twice, the second time just before the files
    go), and `CleanupInput.Referenced` for the paths a caller adds itself.
    `client/drafts.Service.AssetRefs(ctx, spaceID)` is what both the engine and the
    server read from their draft tables. An error from the source stops a cleanup.
  - Audit: `localapi.AttachmentsObserver` and `AttachmentsRestorer`, optional
    interfaces of the `Host`, called after a removal and a restore.
  - An attachment repository: a backend that also implements `space.AssetCleaner`
    (`Files`, `Added`, `Remove`, `Removals`, `Restore`) takes part; one that does not
    lists and removes nothing. `space.RemovalMessage` and `RestoreMessage` make the
    messages, and `gitstore.Repo.AddedTimes`, `Removals`, `BlobSizes` and `BlobIDAt` do
    the reading of the history. The space calls them with its lock held and does the
    7-day and reference judging itself.

### 4.13 No temporary files

The engine needs no folder for temporary files of the system: an app on Android has
none.

- **SQLite keeps in memory what it puts aside** (`temp_store=MEMORY`, set for every
  database in `internal/sqlitefile`): what a statement can take back, big sorts. By
  itself it looks in `SQLITE_TMPDIR`, `TMPDIR`, `/var/tmp`, `/usr/tmp`, `/tmp` and the
  working directory. Where it may write in none of them, a big change of a table fails
  with 6410 (`SQLITE_IOERR_GETTEMPPATH`), such as the end of a rebuild of the index,
  where the old full-text table goes.
- **Why no folder of our own.** The driver copies the environment once, when the
  process opens its first database, so a variable set later is not seen.
  `PRAGMA temp_store_directory` counts for the whole process and may not be changed
  while another connection works, but one process has several spaces open. Files would
  also hold text of pages, and have to be kept private and out of backups, removed after
  a process that was killed, and would fail on a full disk.
- **What it costs**: nothing that can be measured. At 20,000 pages a rebuild takes at
  most 46 MB with the limits of a phone and 82 MB without, searches and lists the same,
  as with files (47 and 82 MB). A sort of all rows is in memory whole; lists are read in
  the order of an index, or keep only the rows they return.
- **Everything else** is written beside its place (4.9). The system's folder is used
  only for the key a `git` over ssh reads, and to ask `git` for its version: a phone has
  no `git`.
- **A rebuild that cannot go on in parts** is made in one transaction, and saves wait
  for it. The log then has one line with the reason: the kind of the error, never its
  words, which may be of a page.
- The tests of these packages run with no such folder (`testguard/notemp`).

**The first copy of a space on a device** (`engine/filestore`) holds the lock a save
waits for only for short parts, and none of them has more to do in a larger space:

- **Planning** (`plan.go`). `Space.TakeIn` calls `Taker.Plan` before each `Place`,
  without the space's lock. It copies what is known of the unsent changes, reads the
  tables 100 lines at a time, each part in a hold of the store's own lock, and thinks
  without any. The size of each text comes with its line, not by a question of its own:
  those questions were nearly all of the time.
- **What changes meanwhile counts.** The plan is of the moment it began. A save, move,
  deletion or new page after that is what one between two batches is: `Place` looks at
  the records when it comes to a file, and brings the names it knows up to date for the
  pages that changed. All is planned again when the database was changed by something
  else (more texts received, or built anew), when a deletion the plan takes back is not
  as it was, and when a file changed that the server knows only by its path: that may be
  a second file with a page's id. So it is when a page became free that the server's
  version waited for, and when another `TakeIn` used the plan. The third time in a row
  that `Place` has no plan it can use, it plans in one hold.
- **Nothing in the folder changes before it has begun.** Up to then the database says
  the same as before, so a stop leaves the set as it came. That it has begun is one
  small transaction in the first `Place`.
- **Batches.** One begins with 40 files and has more, up to 400, as long as one takes
  about 0.2 s together with the index; it has at most 1 MB of text. So a slow phone does
  little at a time, and a computer much.
- **On the disk** the files are put at the end, by path, in parts of the same size. What
  has or had a record since is put there again before the copy is complete, by its key.
- **The end.** Once the copy is complete, texts nobody needs any more are looked for
  1,000 at a time. What a stop leaves of them goes after the next set. A set that is
  here whole goes before the rest of them; one that has come only in part does not.
- **Without a limit yet**: files that have to change together (a folder renamed only in
  its capitals) are one batch, and a set with many files that are only listed has up to
  5,000 of them in one.

Pages of 2 KB, on a server with 4 cores, three runs each:

| | 10,000 pages | 20,000 pages |
| --- | --- | --- |
| Placing and indexing | 5.6 s | 11.7 s |
| Longest wait of a save | 0.4 s | 0.4 s |
| Wait of a save made while it is planned | 5 ms | 6 ms |
| Most memory over the start | 33 MB | 44 to 46 MB |

Planned in one hold, with all rows read again after each save, it was 6.2 s and 14 s, a
first save waited 0.3 s and 0.6 s, and the memory was 45 MB and 73 MB. Where each call
for a file takes 0.2 ms longer (20,000 pages), that first save waited 15.8 s, and now
0.1 s; the longest wait is 0.8 to 0.9 s there. `TestMeasureAFirstCopy` prints these.

### 4.14 Attachments on the server's disk

Every space made on the server without a remote keeps its attachments there. The contract is
`docs/api.md`, "Attachments on the server's disk".

**Why.** In a space without a remote the attachments are in the Git history, so a file that is
removed still takes its room, for ever. Kept beside the history it can be deleted, its bytes can be
counted, and the history holds only text. Spaces that exist keep what they have: taking files out of
a history would mean to rewrite it.

**One record for each file, there before the file and gone after it.** The server's database has one
row for each attachment on the disk or in the bucket, with one state:

    writing → live ⇄ removed → deleting
       └────────────────────────↑

- `writing`: the file is being made and nobody may read it. `live`: the attachment at its path.
  `removed`: taken away, to be brought back for 30 days. `deleting`: nobody can bring it back; the
  file goes, then the row. A space that is purged takes all its rows there at once.
- A step changes the row only from the state before it, so of two that come at once one does
  nothing.
- A stop at any point leaves a row that says what is to be done. A sweeper goes through the rows that
  are due. Neither the disk nor the bucket is listed for it.
- **A file has a random name that is never used again.** Its path in the space is only in the row. A
  file that is removed and added again is another file, and a late delete cannot hit it.

**The order.** *Adding*: the rows (`writing`), the files, each flushed, the folder flushed, the rows
(`live`) in one transaction, then the page or the answer. An import puts all its files before its first
page. *Removing*: the row only. *Deleting*: the row (`deleting`), the file, the row. What can be left
over is a file no page names, which the cleanup lists after 7 days as ever. What cannot be is a page
whose file is not there.

**On the disk**: `DATA/attachments/<space>/<random name>`, folders 0700 and files 0600. A large upload
is linked into its place and not copied. The folder has an id that the database knows too: a disk that
is not mounted is not an empty store, and nothing is written or deleted then.

**What is not known fails.** Where a space's attachments are is a value of the space without a default.
When it cannot be read, the space does not open, and nothing is put or looked for elsewhere.

**In the engine** (`engine/space`, built) the store is one more `AssetBackend` and `AssetCleaner`:

- A backend that is `Direct()` takes uploads also in a space that follows no remote.
- In such a space a change is in the journal as it is made. So files go to the backend before
  anything of the change is written: an upload writes nothing else, an import gives all its files first
  (its pages' ids are known by then), in one call. A change that has written something and then has a
  file for the backend is refused as a fault of the program, before the file is stored.
- `Options.Assets` gives the backend when the space is opened, so neither the index nor the recovery
  sees the space without it.
- `AssetFile` has the SHA-256 of a streamed upload beside Git's id; for contents in memory the store
  makes it. `Put` may link the file it is given, which is not written to again.
- `AssetLoser` is how the store says that it knows a file whose contents are gone. Without it the
  same upload would count as stored already and never reach `Put`, so the file could not come back.
- A file that lies in the space's own `assets/` does not stand for a stored one: Git leaves it out.
- A removal in a space without a remote makes no commit. The store names it (`AssetRemoval.Removal`)
  and gets that name back for the undo; the answers have `commit: null`.
- **The engine on a device does not change**: it gives its own spaces no backend, and each changed line
  asks for one. Its copies of a server's spaces get such attachments as they get those of an attachment
  repository (`files`), and what it sends is stored before the pages that name it.

**Cost.** A read is one lookup and one open file. The list of an open space's files is read when it is
first needed (about 3 MB for 20,000) and let go with the space; a public page asks for one row. An
upload is two small transactions and two flushes, however large the space is. Bytes are a sum of rows
and no walk.

**Wrong clocks.** The 30 days go by the server's clock. When it went back, or on by more than two days
since the sweeper's last round, nothing is deleted for 24 hours, and the administration says so.

**Backup.** The database's copy comes first, then the files its rows name. A file never changes, so
uploads can go on; the sweeper waits. A later backup could leave out files the one before has, for the
same reason. That is not planned yet.

**Rejected**:

- *The path, or the hash of the contents, as the name of the file*: both come back when the same file
  is added again.
- *Separate tables for what is there, what was removed and what is to be deleted*: a file moves between
  them, and one forgotten step deletes a file that is in use.
- *The file first, the row after it*: what a stop leaves is then found only by going through everything.
- *A Git repository of its own for the attachments, or Git LFS*: the first keeps what is removed as well,
  the second is one more store with the same questions.
- *A copy in the cache*: the files are on the disk already.

**Moving into an attachment repository.** A space on the disk whose record names an attachment
repository is one that is to move there. The server starts the move as soon as it is so, and at its start
looks for spaces where nothing was started.

- The disk stays the place of the attachments until the end. Reading, adding, removing and undoing do not
  know of the move, so a move that fails or waits for days costs nobody anything.
- What lets the files on the disk go is the remote itself: its branch is fetched after the last push
  and compared, name by name and by the hash of the contents, with the records. One transaction then checks
  that the records are still those that were compared, changes the space's place, and marks the files
  `deleting`. If it is not known whether that transaction was made, the database is asked, never guessed.
- Uploads wait from the last push to that transaction; a removal does not, and makes the comparison start
  again.
- The files are deleted a minute after it, for a reader that had just looked one up.
- Files in their 30 days of undo stay on the disk. Putting them into the repository would keep them for
  ever, which is what a removal is not to do.
- A file is read from the disk by Git as it is pushed. Contents that are not those of the record end the
  move before anything is sent.
- The server takes out of the repository only what a move of this space put there: each of its commits names the
  space. For a space that has attachments, a repository with other files is
  refused at the start.

- All attachments of a space are in one place, so one file that the host refuses stops the move. The failure
  names it. A host that only says no is asked again with halves of the files until one is left.

*Rejected: moving the attachments into the space's `assets/` first and from there as before.* They would be
in the history of the notes for ever.

**Back from an attachment repository.** The way back leads to the disk, never into the history of the notes.

- The repository stays the place until the end. What arrives has rows that are `writing`: nobody reads
  it, and what a stop leaves is used by the next try or deleted a day later.
- A file is fetched, flushed and compared with its content id, before its row says that it is there.
- For the switch the space's own changes wait. The branch is fetched, what came is copied, and one
  transaction checks that the files that arrived are those of the repository, makes them `live` and changes the
  space's place. If it is not known whether it was made, the database is asked.
- A request that was given the repository before the switch asks where the attachments are before it reads or
  writes, so nothing goes to the place that was left.
- Only after the transaction is the repository let go, and only its record: the repository and its history
  are not touched.
- A space that moves to the server takes its attachments along in the same way, and both its remotes go
  in that one transaction.

**Another organization.** Its rule says which places it allows. Attachments stay in theirs, or the move is
refused before it begins: moving them as a part of it would make a move of rows one that waits for the network,
and could end with a space in one organization and its files in the other's.
