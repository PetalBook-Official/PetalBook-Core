# Several local spaces in one engine

How `petalbook-engine serve --data DIR` keeps and serves more than one space
(apps.md §6.3 and §4). The routes and their errors are in `docs/api.md`,
"Several spaces (`--data`)".

## Layout

```
<data>/
  .petalbook-lock  held for the life of the process (client/datalock)
  local.db         the registry of spaces and the person's own state
  spaces/<id>/     spaces the engine made (Git repositories)
  state/<id>/      a space's index and write journal; never inside its folder
```

The desktop shell owns `app.json` beside these. Adopted folders live wherever
the person keeps them; only `state/<id>/` stays here.

Two decisions differ from the first sketch in apps.md §6.3: there is **one**
`local.db` at the data root, not one per space (one drafts service and
sweeper, the notification marks are per person, and removing a space is one
transaction), and remote credentials will live under `state/<id>/`.

A space id has the form of a page id (ten Crockford characters, safe on file
systems that ignore case) and is written to the space's `space.yml`, so a lost
`local.db` can be rebuilt by scanning `spaces/*`.

## The registry

The `spaces` table of `local.db` is loaded into memory at start and written
through on every change. It holds id, folder (empty for a space the engine
made), the cached name and inbox, which space is personal (it holds the
preferences), and the last known sync state. **Listing never opens a space and
never touches the disk**; `space.yml` stays the truth for the name, and the
registry caches it.

The person's own view of each space is in the same row: `pinned_at` (when the
space was pinned, which is the pin order; at most 20) and `visited_at`. A pin is
written at once. A visit (any request on the space except the avatars) is noted
in memory at most once every 10 minutes per space and written in one
transaction every minute and at shutdown, so a read costs no write; a kill may
lose the last minute of visits, which only changes the order of "recent". An
engine of one space (`--space`) has no registry row and nothing to pin.

## Lifecycle

- **Open** is lazy: the first request that needs a space opens it. Concurrent
  first requests share one open, at most two spaces open at once.
- **Close** is by the idle timer (`--space-idle`, one janitor, no per-space
  timer), by `--max-open` (the least recently used idle space goes first), or at
  shutdown. A space with a request in it is never closed. Closing commits.
- **Shutdown** order: stop accepting requests, stop the handlers' background
  work (drafts sweeper), close every open space (four at a time, 15 s budget),
  close `local.db`, release `.petalbook-lock`. A kill loses nothing stored: the write
  journal replays at the next open.
- **First start** makes one personal space "My notes" and records `seeded`;
  removing every space later does not make another.
- **Create** makes the folder, opens and closes the space once (repository,
  `space.yml` with its id), then adds the registry row; on failure the folder it
  made is removed. **Adopt** does the same in the person's folder, and never
  removes it.
- **Remove** marks the space gone (new requests get 404), waits for its users
  (30 s, else `409 in_use`), closes it, deletes the registry row and the
  space's rows in `local.db` in one transaction, deletes `state/<id>/`, and
  deletes the folder only if asked and allowed. Read-only bits are cleared
  before deleting, since Git's pack files are read-only and Windows refuses to
  delete them.
- **Orphans**: at start, `state/<id>/` folders not in the registry are removed.
  A `spaces/<id>/` folder that is not in the registry is never deleted and never
  adopted by itself.
- **One engine per directory**: `.petalbook-lock` is `flock` on Unix and
  `LockFileEx` on Windows (package `client/datalock`, shared with the server).
  The system releases it when the process ends, so no stale lock remains. A
  second engine waits up to `--lock-wait` (60 s) for the first to stop, then
  exits saying another PetalBook process is using the directory.

## Decisions taken as defaults (owner may change)

1. **Remove keeps the folder.** `?files=delete` is accepted only for a folder
   under `<data>/spaces/`; for an adopted folder it is `409 external_path`. The
   engine never deletes a folder the person chose.
2. **Adopting an existing folder by path is allowed**, and the engine will
   `git init` there and write `.petalbook/` if needed. It refuses a path that
   does not exist, a file system root, the person's home folder (and a folder
   holding it), anything inside or holding another registered space or the data
   directory, and a folder already registered (compared with `os.SameFile`).
3. **Credentials for the person's own repository are the engine's own files**
   (default, owner may change): per space an ed25519 key the engine made and/or an
   https access token, under `state/<id>/remote/`. The person's `ssh-agent` and
   Git credential helpers are not used (see "Your own repository").

## Not in `--space` mode

`--space` mode is unchanged: one fixed space with id `default`, no registry
table, no space-management routes, the same route list and the same session.

## Your own repository

A space of a data directory can sync with a Git repository the person owns
(`engine/space/sync.go` does the syncing; `client/spaces/remote.go` keeps it
connected and decides when). The routes and errors are in `docs/api.md`, "Your
own repository (`--data`)".

- **The connection** is a small JSON document in the registry's `remote` column
  (`{url, branch, credential: ssh|token}`), and the registry's `sync` column is
  the last known state (`local`, `ok`, `offline`, `error`), so listing the spaces
  still opens none. Opening a
  connected space enables syncing again (no network) and starts one sync in the
  background; the open does not wait.
- **When it syncs**: on connect, on open, by hand, by a timer for open spaces, and
  once more when a space closes. The timer (`--sync-every`, default 5 minutes,
  each space a fifth earlier or later than the last so that they do not go
  together) looks only at spaces that are open and does not count as using them,
  so a space nobody uses still closes by `--space-idle`; a closed space is never
  woken. The last sync has a 5 s deadline and is skipped when the repository could
  not be reached a minute ago, so closing a laptop never waits on a dead network.
  A Git that is moving the files by then is let end, within ten minutes. The move is
  noted in the Git directory before it begins (`engine/space/move.go`): one that is
  cut short all the same, by a power cut, is put right when the space is opened,
  before anything is written or committed, or up to a minute later when Git left a
  lock that may still be a living one's; until then the space can only be read. An
  older lock is removed when no Git is at work in the folder, and otherwise left to
  the person's Git, with the space not synced meanwhile. When the files cannot be
  moved on (a filter that fails, as Git LFS does without its server), they are put
  back as they were. If a file cannot be put back either, or a person has a merge
  going in the folder, the space is not synced, that file cannot be changed, and
  everything else can; the next sync tries again. Putting right has a minute when an
  open or a change waits for it. It leaves alone what was changed in the app and is
  not committed yet.
- **What is on the disk**: Git leaves what it wrote to the system, which may take half
  a minute, and the branch gets to the disk before the files. So the note stays until
  every file the move wrote or took away, and every folder on the way to one, has been
  flushed (`Repo.FlushFiles`, 16 at a time); what Git keeps for itself (the fetched
  objects, before the note is written; the index and the branch) it flushes on its own
  (`core.fsync=all`), but for `HEAD` and the config, which are flushed when a repository
  is made or connected. If a flush fails the sync fails and the note stays. The next
  flush writes the files again first, as a system may tell of a failed write only once;
  so does the flush of a note that is found at the start. A note found
  with the branch at its target is therefore not taken for a move that was made: the
  files of the move are looked at, and those that are missing, empty, zeros, half
  written or as they were before are written again. A damaged index is made anew from
  the last commit; what was only staged is lost with it. A person's edit, new file,
  deletion of another file and staged change stay theirs. What cannot be told apart
  while there is a note is a moved file that a person deleted, emptied, cut short or
  set back to its old text in the folder: it is put right. Without a note it is
  their change. The cost follows the files of the move, not the space: about 3 ms for
  up to 100 files and 0.1 s for 5,000 on an SSD. On macOS the drive's cache is
  emptied once, after all the files. On Windows a folder cannot be flushed (NTFS
  logs its names itself), and a file that another program keeps open for itself is
  passed over after two seconds.
  What a closed space still has stays committed in Git and goes at its next open.
  Errors the person alone can fix (credential refused, changed host key,
  unrelated histories, case clash, no such branch) pause the timer for that
  space until a sync by hand works.
- **Connecting** syncs once before it answers; if that fails the space is exactly
  as it was (connected as before, or not connected), so a typing mistake in the
  address does not leave a half-made connection. What a sync did to pages before
  it failed is never undone, since nothing is lost by it.
- **Joining** a repository (`POST /api/spaces` with `remote`) clones it with a
  token into a folder of the data directory, which then opens as a space (the
  engine writes `.petalbook/space.yml` only when the repository has none) and is
  connected. Its files are flushed before the space is registered; a crash before that
  leaves a folder nobody uses. A key cannot join: it has to be added to the repository first, which
  needs a space to hold it.
- **Credentials** (decision 3 above) are files made by `internal/secretfile`:
  mode `0600` in a `0700` folder; on Windows, where mode bits mean nothing, the
  folder and each file get an access list (DACL) that grants full control to the
  account running the engine only and does not inherit from the parent folder.
  A file is written to a temporary name that is protected before it holds the
  secret, then renamed over the old one. They sit behind the
  `spaces.CredentialStore` interface, so a keychain of the operating system can
  replace the files without any other code changing. Git is not loosened: it
  still runs with the sanitized environment of `engine/gitstore`, ignoring the
  person's own Git and ssh configuration; the token goes in through the
  environment, the key through a temporary file that lives for one command.
  Error messages and logs are scrubbed of the token and the key.
- **A file on one side and a folder of the same name on the other** both stay: the
  folder keeps the name, the file moves aside under the name of a conflict copy,
  and the result of the sync tells it (storage-and-sync.md §4.7).
- **Not stored**: the result of the last sync (conflicts and their copies) is kept
  in memory while the space is open, for the web app's notice; the copies
  themselves are pages in the space.
- **Not in this change**: a web form to join a repository (only the API), the
  person's `ssh-agent` or credential helpers, a keychain.
