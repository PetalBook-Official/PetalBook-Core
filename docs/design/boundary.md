# The boundary between the engine and the server

The rule that keeps the client side of PetalBook separate from the server
side, and the test that guards it (`internal/boundary` in this repository).
Written for the single repository the server and the client once shared; the
packages now live in Core under `engine/`, `client/` and `internal/`, and the
server, in its own repository, imports them. The server's design documents
(overview, authentication and permissions and the rest) are not in this
repository; they are named, not linked, where they are mentioned.

## The engine set (owner, 2026-11-23)

Keep this from now on: the **engine packages** (`space`, `gitstore`, `filestore`, `index`, `merge`,
`page`, `links`, and the handling of Markdown: on the Go side it is currently
goldmark inside `links`, on the web side it is `web/src/markdown`) **do not
depend on packages that exist only on the server** (tenants, sign-in and
accounts `auth`, billing, multi-user permissions `perm` and the like). This way
the client (local mode, connecting your own repository, see §1 of the server's
design overview) can be split out on its own later. Checked once
on 2026-11-23: `space` depends only on `gitstore`, `page`, `links`,
`index` and `langtag`, and keeps to this rule. When new code needs something
from the server, wrap it in the server layer and do not pull it into the
engine packages.

The rule is now guarded by a test, `internal/boundary/boundary_test.go`. It
runs `go list -deps -json` on the engine set and fails, naming the import
chain, if any engine package reaches a package outside the set:

- **Engine packages:** `space`, `gitstore`, `filestore` (a space kept without
  Git, on a phone), `index`, `merge` (the three-way merge of pages), `page`, `links`, plus the
  leaf helpers they use, `langtag`, `sentence`, `icons` and `yamlfile` (how
  the YAML of page headers and settings files is read and written), and
  `images` (an image a person gives, judged by its bytes and re-encoded; the
  server's avatars and a space's icon use it).
- **Server-only packages:** every other package of the server (`api`,
  `spaces`, `store`, `settings`, `auth`, `perm`, `mail`, `quota`, `tokens`,
  `oauth`, `connections`, and so on). A new package is server-only until it is
  added to the engine list on purpose.
- **Also forbidden below the engine:** `net/http`, `net/smtp`, `net/rpc` and
  the PostgreSQL drivers (`pgx`, `lib/pq`). The embedded SQLite driver is
  allowed, because the index is a local SQLite file on the client too.
- **Known exceptions:** none when the test was written. An exception goes in
  the test's `knownExceptions` map with a reason and is listed here, so the
  owner decides on it.

## The client set (2026-12-03)

Above the engine packages there is a second set, the **client packages**: what
the client-only engine, `cmd/petalbook-engine` (docs/api.md, "The engine"), is
built from, and what the server shares with it. A client package may import the
engine set, the client set, `net/http` and the embedded SQLite driver, and
nothing else of this module. The test walks everything the engine's command
reaches, and fails, naming the chain, if it reaches another package of the
module, `net/smtp`, `net/rpc`, a PostgreSQL driver, or a library only the server
needs (authcore, SAML, WebAuthn, JOSE, OAuth, the MCP SDK). It also fails when a
package of the list is no longer reached, so the list cannot rot. The engine
set's own rule is unchanged: it may not import the client set, and not
`net/http`.

- `cmd/petalbook-engine`: the command.
- `client/localapi`: the handlers of the routes of single-user mode, which
  the server and the engine both run, the HTTP plumbing and the response types,
  and the engine's own host. The server's `internal/api` keeps the route table
  (who may call a route, in which mode, behind which feature), and every other
  decision about who is asking; it calls the shared handlers through a small
  interface, `Host`, which gives them the author of a change, the limits, the
  audit of reads and the like. The engine's host has no roles: it is one person
  who owns one space.
- `client/userstate`: the statements for a person's own state (drafts,
  favorites, moves of folders, the marks of notifications), written once and
  run by the server's database (SQLite and PostgreSQL) and by the engine's file.
- `client/localstate`: the engine's file, `local.db`, which holds that state
  and the registry table of the spaces the engine serves.
- `client/spaces`: that registry in memory, and the manager that opens a space
  when a request needs it and closes it when none does.
- `client/copies`: the copies of a PetalBook server's spaces on this device: the
  accounts, the first copy, the sync over the server's routes, and what becomes
  of a copy when access ends. Its test server is `client/copies/copiestest`.
- `client/diskuse`: how much room each space takes on the disk, measured beside
  the work and kept in `local.db`.
- `client/phone`: the engine of an account as an app has it: one account in one
  folder, and its routes without a port. A phone's app builds it in, and it is the
  second root of the client set; on a computer it is `petalbook-engine account`.
  Nothing it reaches starts a program.
- `client/phone/wire`: what every app's shell and that engine say to each other:
  the options, the error words, the token answer, the state and the choices at a
  sign-out.
- `client/drafts`: the draft engine, which takes a database and the spaces it
  is given and knows nothing of tenants.
- `internal/importer`, `client/webui`, `internal/webdist` and
  `client/cmdenv`: the import of Markdown, the server for the web app, the
  embedded build it serves, and the reading of `PETALBOOK_<FLAG>`.

**Shared, and not built into the client**: `client/push`, what the server and the apps' own code agree on about
pushed notices: the groups, the sentences and the sealing with its test vectors. Only the server imports it, as the apps test
themselves against its files. It keeps to the rules of the client set, and is on a list of its own
(`sharedPackages`), since neither root reaches it.

`internal/perm` stays server-only, as above: the engine has no roles. Roles and
permissions are decided in `internal/authz` and `internal/api`, never in the
client set. The settings of tenants and sites are read by the host, outside
every transaction of the state, which a handler can only open through
`State.Tx` and is given only the query handle.

