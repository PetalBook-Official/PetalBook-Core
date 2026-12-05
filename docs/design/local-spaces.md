# Several local spaces in one engine

How `petalbook-engine serve --data DIR` keeps and serves more than one space
(apps.md §6.3 and §4). The routes and their errors are in `docs/api.md`,
"Several spaces (`--data`)".

## Layout

```
<data>/
  engine.lock      held for the life of the process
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

## Lifecycle

- **Open** is lazy: the first request that needs a space opens it. Concurrent
  first requests share one open, at most two spaces open at once.
- **Close** is by the idle timer (`--space-idle`, one janitor, no per-space
  timer), by `--max-open` (the least recently used idle space goes first), or at
  shutdown. A space with a request in it is never closed. Closing commits.
- **Shutdown** order: stop accepting requests, stop the handlers' background
  work (drafts sweeper), close every open space (four at a time, 15 s budget),
  close `local.db`, release `engine.lock`. A kill loses nothing stored: the write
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
- **One engine per data directory**: `engine.lock` is `flock` on Unix and a
  file opened with no sharing on Windows. The system releases it when the
  process ends, so no stale lock remains. A second engine stops with "another
  petalbook-engine is using the data directory".

## Decisions taken as defaults (owner may change)

1. **Remove keeps the folder.** `?files=delete` is accepted only for a folder
   under `<data>/spaces/`; for an adopted folder it is `409 external_path`. The
   engine never deletes a folder the person chose.
2. **Adopting an existing folder by path is allowed**, and the engine will
   `git init` there and write `.petalbook/` if needed. It refuses a path that
   does not exist, a file system root, the person's home folder (and a folder
   holding it), anything inside or holding another registered space or the data
   directory, and a folder already registered (compared with `os.SameFile`).
3. **Remote credentials are not part of this change.** Connecting a space to the
   person's own repository comes later; its credentials will be files under
   `state/<id>/`.

## Not in `--space` mode

`--space` mode is unchanged: one fixed space with id `default`, no registry
table, no space-management routes, the same route list and the same session.
