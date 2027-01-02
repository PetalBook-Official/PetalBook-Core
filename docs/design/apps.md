# App clients: the engine first, then the desktop

Status: proposal, 2026-12-03, revised the same day with the owner's decisions
(§1), the repositories, the early split and the phones among them. Nothing
here was built then. It replaces the shell direction of 4.4 in
the server's phase 4 milestone document (Wails or webview_go, a
"connect to a server" mode on the web's offline store) and keeps its other
rules: no server address setting in the official build, a per-launch secret
for the local engine, Git sync in native apps. Facts were checked on
2026-12-03 in primary sources; what could not be is marked **to verify in the
spike** (listed in §14, with later points) or **not verified** (§2).

Update, 2026-12-05: the repository split (R, §4) is done and this document now
lives in PetalBook-Core. §5 was written when the engine and the server
shared one repository, so its paths are the old ones: `internal/localapi`,
`internal/localstate`, `internal/userstate`, `internal/drafts` and
`internal/webui` are now under `client/`, and `internal/space`,
`internal/gitstore`, `internal/index` and `internal/page` under `engine/`.
Documents of the server (the design overview, authentication and permissions,
the milestones) are not in this repository and are named, not linked.

Update, 2026-12-21: E1, R, E2 and the desktop's local mode are built (§4). The
owner decided that an app signs in inside its own window, that its interface is
on the device for server spaces too, and that it opens as a client of the
official server. §1, §4, §6 to §11, §13 and §14 are revised for that.

Update, 2026-12-29: §1, §3, §4, §7.1, §7.2, §12 and §14 say what the code does now. What is
not built is marked as planned. §5 stays as it was written for E1, with the paths of then.

## 1. Scope and decisions

What the owner decided, stated here as decided:

- **The engine first, the split early, then the desktop as a client.** E1, R, E2
  and the desktop's local mode are built, and so is most of sign-in for apps (N) and
  of the offline copies (O), in Core and on the server. The desktop shell's account
  window (S) is still to come. How far each step is, is in §4. This replaces the
  order O, N, S of 2026-12-20 (owner, 2026-12-21).
- **Five repositories, named alike so that every platform is treated alike**
  (§12): `PetalBook-Server`, `PetalBook-Core` (engine, the whole web app,
  bridge contract; public, AGPL-3.0, the CLA kept), `PetalBook-Desktop`,
  `PetalBook-iOS`, `PetalBook-Android`. The desktop takes Core's release
  artifacts. The phone apps are built from a commit of Core for now, and are to take
  its releases too (planned, §12). The server depends on Core as well.
- **The client never ships server code.** A release of any app carries the
  client-only engine (§5), never the `petalbook` server binary. Running the full
  binary in single-user mode behind a shell is acceptable for an internal spike
  only. Multi-space and sync are engine work, built in the engine packages, not
  taken from the server side.
- **Electron for the desktop shell, Tauri 2 as the alternative** (§6.2), unless
  the spike finds something that changes the picture.
- **One codebase for the engine and the web content**, in Core. Each platform
  gets a native shell around one shared web content area. When the team later
  splits by platform, each platform may design its own shell (iOS materials,
  Face ID); what is inside the content area stays
  shared.
- **Phones: a thin native shell around the web app** (owner, 2026-12-21; §9.4).
  The bottom navigation (§7.6: in a browser the web has the same bar), notifications, share, quick capture and
  the system's back are native; the web app does everything else, the top bar included. A new feature is written once, for the web. A single screen becomes
  native later only if it is not good enough on a phone.
- **Every app is a client of the official server** (owner, 2026-12-21). The first
  start shows sign-in, inside the app. Use without an account stays and is
  offered smaller and less prominently (§6.8). The client is open (PetalBook-Core
  and the platform repositories).
- **All apps show one interface, kept on the device** (owner, 2026-12-21; §6.1).
  Welcome, sign-in, transition, connection and error views and their words are
  Core's. Signed updates of the interface reach every platform (§10).
- **Offline is for the apps, and for the engine run with a personal token**
  (owner, 2026-12-21; §9.3). The web keeps no offline copies; its offline store,
  the service worker plan and the server's sync routes were removed (#176). The
  local engine keeps the copies: it reads a server space by Git and writes to it by
  sending files. An app also keeps the last answers it showed, to show them at
  once and renew them (§9.5). That is not an offline copy.
- **Apps carry no administration**: no site console, no organization console.
  An app has the person's own management only: account, security,
  preferences, their spaces. Administration stays on the web.

- **A phone holds the engine, without Git** (owner, 2026-12-23; §9.4). It is
  `client/phone`, a library inside the app. PetalBook-Android has it, in its builds for
  testing; in PetalBook-iOS it is planned.

Not in scope: the native phone screens' design; mobile store listings; real-time
collaboration; a server address setting in the official build.

## 2. What comparable products do

The question is how products close to PetalBook are built, as evidence and as
a quality bar, not as parts to copy. PetalBook's own model decides: Markdown
files in a Git repository per space, a Go engine, a React web app, an official
server by default, local mode without sign-in. Checked on 2026-12-03 from each
product's own documentation, blog or public repository; a claim with no
primary source is marked **not verified**.

| Product | Desktop | Phones | Core logic and where it lives | Offline and sync | Updates |
|---|---|---|---|---|---|
| Anytype | Electron + TypeScript [a1] | Native: Swift [a3], Kotlin [a4] | One Go core, anytype-heart [a2]: on desktop a **separate process** (`anytypeHelper`, gRPC on loopback) [a5][a6]; on phones the **same Go code linked as a library** by `gomobile bind` (`Lib.xcframework`, `lib.aar`) [a7] | Local-first; any-sync, encrypted DAGs, peer-to-peer or through sync nodes [a8] | `electron-updater` [a9] |
| AFFiNE | Electron (electron-forge) [f1] | Capacitor on iOS and Android [f2] | A Rust storage core (`affine_nbstore`, SQLite, y-octo CRDT) [f3]: linked into Electron as a Node addon (napi) [f4] and into the phone apps by uniffi (`affine_mobile_native`) [f5] | CRDT documents (y-octo) [f3] | `electron-updater` [f1] |
| AppFlowy | Flutter [p1] | Flutter, same project [p1] | Rust core linked by FFI as a static library (`dart-ffi`) [p2] | CRDT (`collab`, built on yrs) [p3] | Flutter `auto_updater` [p4] |
| Obsidian | Electron ("the framework Obsidian is built on") [o1] | Capacitor (listed in the official credits) [o2] | In the app's JavaScript; the Node and Electron APIs are missing on phones [o3] | Files in a folder; Obsidian Sync merges Markdown with diff-match-patch, other files last-modified-wins, optionally a conflict file instead [o4] | App code updates itself; Electron itself only by a new installer [o1] |
| Logseq | Electron (electron-builder) [l1] | Capacitor (iOS) [l2] | ClojureScript in the app [l2] | The database version adds "RTC" sync; mobile and RTC are alpha [l3] | `electron-updater` [l1] |
| Joplin | Electron [j1] | React Native [j2] | Shared TypeScript package `@joplin/lib`, used by both apps [j1][j2] | Offline-first; items synced to a target (Joplin Server, Dropbox, WebDAV, S3, a folder) [j3] | `electron-updater` [j1] |
| Standard Notes | Electron [s1] | React Native shell that **loads the bundled web app** in a WebView with a postMessage bridge and its own keyboard height handling [s2][s3] | Shared TypeScript packages (`snjs`, `services`, `models`) [s4] | Notes are encrypted (README [s3]); the sync design not verified | `electron-updater` [s1] |
| Notion | Electron: **not verified** (no Notion primary source found) | Began as "simple wrappers that opened the web app in a WebView"; native screens added since 2020 (Home, Search), bridged by Message Ports [n1]; iOS moved to SwiftUI, the editor last [n2] | Server-side; a local SQLite store on every client [n1][n3] | Pages can be kept offline: the SQLite cache became persistent storage with a reason per offline page; on reconnect only pages newer on the server are fetched [n3] | Not verified |
| VS Code | Electron, sandboxed renderers without Node; privileged work in a shared process and in utility processes; message ports between them [v1] | None | Separate processes per role [v1] | Not applicable | Not verified here |

What PetalBook takes from this:

- **Framework.** Seven of the nine use Electron on the desktop (Notion likely
  too, not verified); none uses Tauri; AppFlowy, the verified exception, is
  Flutter throughout, which would mean a second UI codebase for PetalBook. The
  products closest to PetalBook (Markdown or local-first notes with a web
  technology editor) all ship one Chromium. This supports §6.2.
- **Engine as a separate process on the desktop.** Anytype is the direct
  precedent: a Go core run by an Electron shell as a child process on
  loopback. The shell starts it on `127.0.0.1:0`, reads the address from
  stdout, stops it with `SIGTERM` (on Windows by writing `shutdown` to stdin),
  and on an unexpected exit keeps the stderr history and shows a dialog [a6].
  §6.3 does the same with a smaller surface (stdin end-of-file on all systems,
  a per-launch secret, a stable port). Linking Go into Electron would need cgo
  and a Node addon; Anytype builds a C archive of its core too, yet its desktop
  runs the binary [a7]. AFFiNE's napi addon suits Rust, not Go.
- **Phones.** The core is either linked into the native app as a library
  (Anytype by `gomobile bind`, a build tag leaving its server out [a7]; AFFiNE
  by uniffi; AppFlowy by FFI) or kept in JavaScript in a webview shell
  (Standard Notes, Obsidian, Logseq). Standard Notes shows a native shell
  loading the bundled web app and talking to it by messages, as §7 does;
  Notion made navigation, home and search native first and the editor last
  [n1][n2], the shape §9.4 starts from.
- **Sync.** Two families: CRDTs (Anytype, AFFiNE, AppFlowy, Logseq's database
  version) and file-level sync with a text merge (Obsidian, Joplin). PetalBook
  is in the second by its model and has what plain file sync lacks: a real
  common ancestor for every merge, and history. Obsidian merges Markdown
  automatically by default and offers "create a conflict file" instead since
  1.9.7 [o4]; PetalBook's rule is the stricter one from the start: what does
  not merge cleanly becomes a conflict copy (§9.3).
- **Updates.** Every Electron peer whose package file was checked uses
  `electron-updater` [a9][f1][l1][j1][s1]. Obsidian updates its own code apart
  from Electron [o1], which keeps most updates small; noted for later.

Sources (checked 2026-12-03):

- Anytype: [a1] https://github.com/anyproto/anytype-ts (README: "Electron + TypeScript"); [a2] https://github.com/anyproto/anytype-heart (README: "Middleware library for Anytype, distributed as part of the Anytype clients"; Any Source Available License 1.0); [a3] https://github.com/anyproto/anytype-swift; [a4] https://github.com/anyproto/anytype-kotlin; [a5] https://github.com/anyproto/anytype-heart/blob/main/makefiles/install.mk (copies `dist/server` to the desktop client as `anytypeHelper`) and https://github.com/anyproto/anytype-heart/blob/main/cmd/grpcserver/grpc.go (listens on `127.0.0.1`); [a6] https://github.com/anyproto/anytype-ts/blob/main/electron/js/server.js; [a7] https://github.com/anyproto/anytype-heart/blob/main/makefiles/ios.mk, https://github.com/anyproto/anytype-heart/blob/main/makefiles/android.mk, https://github.com/anyproto/anytype-heart/blob/main/makefiles/build.mk; [a8] https://github.com/anyproto/any-sync; [a9] https://github.com/anyproto/anytype-ts/blob/main/package.json
- AFFiNE: [f1] https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/apps/electron/package.json; [f2] https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/apps/ios/package.json, https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/apps/android/package.json; [f3] https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/native/nbstore/Cargo.toml; [f4] https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/native/Cargo.toml; [f5] https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/mobile-native/Cargo.toml
- AppFlowy: [p1] https://github.com/AppFlowy-IO/AppFlowy/tree/main/frontend/appflowy_flutter (android, ios, linux, macos, windows in one project); [p2] https://github.com/AppFlowy-IO/AppFlowy/blob/main/frontend/rust-lib/dart-ffi/Cargo.toml; [p3] https://github.com/AppFlowy-IO/AppFlowy-Collab; [p4] https://github.com/AppFlowy-IO/AppFlowy/blob/main/frontend/appflowy_flutter/pubspec.yaml
- Obsidian: [o1] https://obsidian.md/help/updates; [o2] https://obsidian.md/help/credits; [o3] https://docs.obsidian.md/Plugins/Getting+started/Mobile+development; [o4] https://obsidian.md/help/sync/troubleshoot
- Logseq: [l1] https://github.com/logseq/logseq/blob/master/resources/package.json; [l2] https://github.com/logseq/logseq/blob/master/package.json; [l3] https://github.com/logseq/logseq (README)
- Joplin: [j1] https://github.com/laurent22/joplin/blob/dev/packages/app-desktop/package.json; [j2] https://github.com/laurent22/joplin/blob/dev/packages/app-mobile/package.json; [j3] https://joplinapp.org/help/dev/spec/sync
- Standard Notes: [s1] https://github.com/standardnotes/app/blob/main/packages/desktop/package.json; [s2] https://github.com/standardnotes/app/blob/main/packages/mobile/src/MobileWebAppContainer.tsx; [s3] https://github.com/standardnotes/app/blob/main/packages/mobile/README.md; [s4] https://github.com/standardnotes/app/tree/main/packages
- Notion: [n1] https://www.notion.com/blog/notion-on-android-is-now-more-than-twice-as-fast-to-launch; [n2] https://developer.apple.com/news/?id=tejokjnx; [n3] https://www.notion.com/blog/how-we-made-notion-available-offline
- VS Code: [v1] https://code.visualstudio.com/blogs/2022/11/28/vscode-sandbox

## 3. What the code gives today

Paths are Core's, unless they are said to be the server's.

| Area | What exists | Where |
|---|---|---|
| Commands | Two binaries. The server's `petalbook`: `serve`, `user`, `security`, `draft`, `token`, `backup`, `version`. Core's `petalbook-engine`: `serve`, `account` (the engine of an account, for a desktop app), `version` and `licenses`. Every flag of both also from `PETALBOOK_<FLAG>` | The server's `cmd/petalbook/root.go`; `cmd/petalbook-engine/root.go` |
| Single-user mode | `petalbook serve --space DIR`: one space, nobody signs in, loopback only unless `--insecure-no-auth`; `--state-dir` (default `<space>/.git/petalbook-state`), `--mcp` (default on, with an API token), `--inbox` | The server's `cmd/petalbook/serve.go` |
| What single-user mode is built from | `petalbook serve --space` is still built from server packages. It runs the shared handlers of `client/localapi`, so there it answers as the engine does: 80 of its 91 routes are the engine's (which has `POST /api/spaces` besides, for `--data`). The other 11 are the routes of a device, which the engine does not have. Switching it to the engine's host waits for MCP (§5, out of scope) | The server's `cmd/petalbook/serve.go` and `internal/api/routes.go` (`accountsOnly`) |
| The client-only engine | `petalbook-engine serve --space` for one space, `serve --data` for several, each of which may follow a repository of the person's own ([local-spaces.md](local-spaces.md)). One person who owns the spaces, no roles. Drafts are in `client/drafts`, the person's own state in a SQLite file (`client/userstate` holds the statements, `client/localstate` the file). It serves the web app too. No `/mcp`, no tokens | `cmd/petalbook-engine`, `client/localapi`, `client/spaces` |
| The engine of an account | Keeps chosen spaces of a server on the device, to read and to write without a network. On a computer it runs as `petalbook-engine account`, on a phone it is a library (§9.4) | `client/phone`, `client/copies`; docs/api.md, "The engine of an account" |
| The boundary | The engine set may reach no other internal package, nor `net/http`, mail or a server's database. The client set, from which the command and the phone library are built, may reach the engine set, itself and `net/http`, and none of the server's libraries (SAML, WebAuthn, JOSE, OAuth, the MCP SDK). Neither may reach the server's module. No known exceptions | `internal/boundary/boundary_test.go`, which lists both sets; [boundary.md](boundary.md) |
| Accounts mode | `petalbook serve --data DIR`: sign-in, many spaces, remotes, `--public-url` (needed for providers, for the authorization server and for the sign-in of the apps) | The server's `cmd/petalbook/serve.go` |
| Remotes in single-user mode | Refused by the server: `--pull-interval`, `--remote-host` and `--remote-timeout` are for accounts mode, "a single-user space stays local". The engine syncs with `--data` | The server's `cmd/petalbook/serve.go` (`serveConfig.check`); `client/spaces` |
| Loopback guard | `RestrictHost`: a request whose `Host` is not a loopback name is refused (DNS rebinding); loopback origins on the request's port count as the server's own; cross-site checks on every non-GET | `client/localapi/guard.go` |
| Start and stop | `--app-launch`: the shell's secret on standard input, one ready line that a program can read on standard output, and the stop when standard input ends. `SIGINT` and `SIGTERM` stop both programs too, and pending commits are made on the way out | docs/api.md, "Started by a desktop shell"; `cmd/petalbook-engine/launch.go` |
| Web UI | Embedded by `make release-engine` into `internal/webdist/dist`, and by the server's `make release` into its own package; served as a single-page app with a strict policy (`default-src` and `script-src` `'self'`, `frame-ancestors 'none'`) | `internal/webdist/webdist.go`, `client/webui/webui.go`, `Makefile` |
| Mode and version for the web | `GET /api/meta` gives `maxUpload`, `maxImport`, `publicUrl` and `spaces`, and `version` in single-user mode, from the engine and to a site administrator (`publicUrl` only with `--public-url`); `GET /api/session` gives `mode` (`single` or `accounts`) and the user; `GET /api/settings` gives the `features` map | docs/api.md, "Meta" |
| Contract tests | The server's `make contract` runs Core's `scripts/contract.sh ./petalbook` from the tree of the pinned Core version (`.core/<version>`, made by `make core-tree`): the suite `web/src/api/contract.test.ts` once against `serve --space` (single-user, selected when no contract user is set) and once against `serve --data`; every JSON answer is checked against `web/src/api/fixtures/recorded/shapes.json`. Core's own `make contract` runs the single-user half against `./petalbook-engine` | Both `Makefile`s; `scripts/contract.sh` |
| Git | `petalbook-engine serve` runs the `git` program: the one `--git` names, else the one on `PATH` (on macOS the real git behind the Xcode shim). The engine of an account needs none, on a computer or a phone | `engine/gitstore/runner.go`, `engine/filestore` |
| Builds | `CGO_ENABLED=0` cross-compiles the engine for Windows, macOS and Linux (`make cross-compile`). SQLite is pure Go (`modernc.org/sqlite`). Core's CI runs the tests on Linux and on Windows, a release on macOS too | `go.mod`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `Makefile` |

What the server has for clients that are not a browser:

- **Sessions** are cookies, made by the sign-in routes; each records a proof
  (how the person signed in) that the organizations' sign-in rules and the
  step-up read (`store.Proof`, the server's docs/design/step-up.md).
- **The sign-in of an app** (§8): `POST /api/app/signin`, `…/code`, `…/apple` and `…/finish`, a
  refresh token for each device, and `POST /api/app/session` for the session of its
  page (docs/api.md, "The sign-in of an app").
- **The routes of a device** that keeps copies of spaces (docs/api.md, "Offline copies:
  the routes of a device"), with an app's sign-in or an API token.
- **API tokens** (`internal/tokens`) are bound to spaces, reach only
  routes of a space that read or write (not its drafts, its sharing or its to-dos), those
  of a device, meta, session, the space list and the search, and are never fresh for the
  step-up.
- **The authorization server** (`internal/oauth`): OAuth 2.1, public clients,
  PKCE S256 only, resource indicators, `iss`, client ID metadata documents
  (dynamic registration as fallback), rotating refresh tokens (access 10
  minutes, idle expiry 90 days). Redirects may be https, loopback http with
  any port (RFC 8252 §7.3, `internal/oauth/flow.go`) or a private-use scheme
  (`internal/oauth/cimd.go`); consent is a web page (`/oauth/consent`). It
  exists only in accounts mode with a public URL. The tokens of an MCP client are for
  `/mcp` only (`/api` answers `403 token_scope`), and it gets none where MCP is off. A
  grant has one tenant and chosen spaces; `gateGrant` refuses it when its organization
  now asks for single sign-on it was made without. The apps have a resource of their own
  ([native-sign-in.md §2](milestones/native-sign-in.md)). `POST /oauth/revoke` (RFC 7009)
  ends an app's sign-in and an MCP client's grant; a person revokes a grant from a
  session as well (`DELETE /api/account/grants/{id}`).
- **Sign-in providers**: password, passkey, OIDC, OAuth 2.0, SAML, GitHub; an
  organization may be single-sign-on only (`signin.ssoOnly`). In a browser a provider
  starts with a full-page navigation (`LoginPage.tsx`), in an app with
  `signin.external` (§7.2).
- **Step-up** (the server's docs/design/step-up.md): a session is fresh for ten minutes after
  sign-in or re-verification; an organization's own sensitive acts also count
  its single sign-on within ten minutes. Changing the password asks every time, for a
  verification made for it.

The web's seams a shell meets:

| Seam | Today | File |
|---|---|---|
| Routing | A browser history with `/o/{slug}` put on and taken off at the edge; addresses `/s/{space}`, `/s/{space}/p/{id}`, `/f/…`, `/t/…` | `web/src/lib/orgAddress.ts`, `web/src/App.tsx`, `client/webui/webui.go` (`clientRoutes`) |
| New tabs | `window.open(url, '_blank', 'noopener')` for a page or folder; offered in an app only where the shell lists `window.open` | `web/src/components/files/FileOps.tsx`, `web/src/components/search/SearchDialog.tsx` |
| Full-page navigation | Provider sign-in and re-verification by a provider (in an app the shell's calls take their place, §7.2), consent, view-as | `LoginPage.tsx`, `ConsentPage.tsx`, `ReverifyDialog.tsx`, `viewas/Banner.tsx` |
| Files | `<input type="file">` pickers | `web/src/components/editor/useFilePickers.tsx` |
| Notifications | The bell polls `GET /api/notifications/unread` every 60 s; `BrowserNotifier` shows a browser notice when the count rises and the page is hidden | `web/src/api/hooks.ts` (`UNREAD_POLL_MS`), `web/src/components/notifications/BrowserNotifier.tsx` |
| Theme | `theme-init.js` reads `localStorage.theme` and `prefers-color-scheme` before first paint | `web/public/theme-init.js` |
| Per-device state | `localStorage`: the look, texts that were not sent, home preferences, the last account and more. Which of it is a person's and which the device's, and what a sign-out leaves, is one list (§7.2) | `web/src/lib/leftBehind.ts`, `textKeys.test.ts` |
| Keyboard on phones | While the keyboard is up the page is laid out inside what it leaves in view (`keyboardShell.ts`, sized from `visualViewport`). The editing bar is the last row of that shell (`KeyboardBar.tsx`) in a window under 768 px wide or 600 px tall, and at the top of the page in a larger one (`barPlace.ts`), so a tablet, a split screen and a folding phone get the one that fits their window | `web/src/components/editor/barPlace.ts`, `web/src/components/editor/keyboardShell.ts`, `web/src/hooks/use-visual-viewport.ts`, `web/src/components/editor/KeyboardBar.tsx` |
| Passkeys | `navigator.credentials`, or the shell's calls where it lists both | `web/src/lib/webauthn.ts`, `shell.ts` |

## 4. The order of work

| Step | What | State | Done when |
|---|---|---|---|
| **E1** | The client-only engine binary, `cmd/petalbook-engine`, now in Core (§5) | Built; see §5 | It serves one local space from engine and client packages only, and the single-user contract run passes against it |
| **R** | The engine and client packages, the web and the bridge contract move into PetalBook-Core; the repository they were in becomes PetalBook-Server and depends on Core (§12) | Done (2026-12-05) in three steps: R1, Core is a nested module, `core/`, with the engine, the client layer and the web at their final paths (server #187); R2, the server depends on Core v0.1.0 as a module and no longer holds `core/` (server #190); R3, the client-side design documents move to Core, this directory | The server builds and passes `make check` and `make contract` against a pinned Core version; Core builds the engine and passes its own tests and the engine's contract run; nothing in Core imports the server. petalbook.app does not serve Core's `go-import` meta yet, so the `replace` fallback of §12 is in place |
| **E2** | In Core: the engine serving several local spaces; sync between two devices on one repository (the merge of [storage-and-sync.md §4.7](storage-and-sync.md#47-two-devices-using-the-same-repository-of-their-own-owner-2026-11-23); §9.2). Its design note is [local-spaces.md](local-spaces.md) | Built | Several spaces in one process; a space follows a remote later, not at once, with the per-page three-way merge and conflict copies, tested with two clones |
| **N** | Sign-in for apps, server and web (§8) | Built for the most part, on the server and in Core; the head of [native-sign-in.md](milestones/native-sign-in.md) lists what is not | [native-sign-in.md §15](milestones/native-sign-in.md#15-milestones-pull-requests-and-parallel-work) |
| **S** | The desktop shell (§6) | Its local mode is built, F1 for development builds, and an updater that waits for its address and key. DS2, DS3, DS4 and the signing of S3 are planned | §6.7 |
| **O** | Offline copies (§9.3) | The device's side and most of the server's are built; the head of [server-spaces-offline.md](milestones/server-spaces-offline.md) lists what is not | [server-spaces-offline.md §9](milestones/server-spaces-offline.md#9-slices-and-pull-requests) |
| **Phones** | PetalBook-iOS and PetalBook-Android (§9.4) | Both carry the interface (§6.9), draw the bar and sign in. Android has sharing, and in its builds for testing the engine, use without an account and reminders. The same on iOS, and the first store versions, are planned | Each platform's own design |

**What the early split costs.** Work of the server that changes engine internals
spans two repositories: a Core pull request, then a server pull request raising
the pinned version. Pinning keeps it small: the server names one exact Core version
(§12), so Core never changes under it; a local `go.work` builds and tests both
sides together before either merges; Core is in v0, so its Go API changes need
no shims. What remains is a second review per engine change, the price of two
repositories that change separately.

E2 did not borrow the server's code for several spaces or for a remote: the server's
remote mode is "the remote is the truth" (a write is pushed before it is answered,
`engine/space/remote.go`), the opposite of what an offline client needs, and
its multi-space manager (the server's `internal/spaces`) carries tenants, connections
and permissions. The engine's own are `client/spaces` and `engine/space/sync.go`.

## 5. E1, the client-only engine

**Goal.** A second command, `cmd/petalbook-engine`, built from the engine
packages and a small set of client packages only. It serves one local space
exactly as `petalbook serve --space` does: the local API and the
embedded web app, nobody signs in. No accounts, organizations, administration,
single sign-on, quotas, mail, OAuth or tokens code is in its import graph. It
is what every app release will ship (§1). It is also the line the split cuts
along: right after E1, the engine set, the client set, the command and `web/`
move to PetalBook-Core (R, §12), and the server keeps the rest.

**Name and flags.** `cmd/petalbook-engine` beside `cmd/petalbook` (the
repository has one command directory per binary). Its `serve` takes the
single-user flags that make sense for a client and the same spelling, so the
contract script starts it unchanged: `--space`, `--state-dir`, `--name`,
`--listen` (loopback only), `--committer`, `--commit-idle`, `--commit-max`,
`--draft-idle`, `--draft-max`, `--inbox`, and `--allow-origin` (the web's
development server needs it). It has no `--data`, `--public-url`,
`--insecure-no-auth`, remote or provider flags. `PETALBOOK_<FLAG>` works as in
the server. `version` prints Core's own version, the tag the binary was built from (`git
describe` outside a tag). The server's `version -v` adds the version of Core it
is built against. docs/api.md ("The engine") lists the flags.

**What it serves.** The 65 routes the single-user server answers (§3: the space
routes, meta, session, preferences, notifications, and the web app), with the
same JSON. Every route the single-user contract run expects to answer 404
still answers 404 (the run checks a list of them, administration and accounts
included). MCP is out of E1 (it needs the token store); `--mcp` is absent, and
`/mcp` answers 404, and so does `GET /api/settings`, as in single-user mode.

**How it is built.** Single-user mode was assembled from server packages, so E1
moved code down, and nothing was copied:

1. **A client layer**: `internal/localapi` holds the handlers of the 65 routes,
   the HTTP plumbing and the engine's own host; `internal/userstate` holds the
   statements for what single-user mode keeps in the state database (drafts,
   favorites, moves of folders, the marks of notifications) and
   `internal/localstate` the engine's SQLite file that runs them. The
   preferences are a file in the space, as before.
2. **Shared handlers, one copy.** `internal/api` keeps the route table (who
   may call a route, in which mode, behind which feature), the roles and
   permissions, tenants, the audit and the limits, and calls the shared
   handlers through the `Host` and `State` interfaces of `localapi` (who is
   asking, what they may do, where their state is). The server's answers in
   accounts mode and in `serve --space` did not change; a parity test
   (`internal/api/engine_parity_*_test.go`) sends the same requests to the
   single-user server and to the engine and compares the answers, and a test
   holds the engine's routes to be exactly the server's routes that are not
   for accounts mode.
3. **Drafts.** The draft engine stays in `internal/drafts`, in the client set:
   it depends on a database and the spaces it is given, not on `store` and
   `spaces`. The server and the engine each give it theirs, and the engine runs
   its sweeper.

**When a needed function lives in a server-only package**: move the engine or
client part down into the engine or client set and make the server call it
there; never import upward, never add a `knownExceptions` entry to get past
it.

**The boundary.** `internal/boundary/boundary_test.go` has a second set, the
client packages, walked from `cmd/petalbook-engine`: a client package may
reach the engine set, the client set, `net/http` and the SQLite driver,
nothing else internal; `net/smtp`, `net/rpc`, `pgx` and `lib/pq`, and the
server's sign-in, SAML, passkey, JOSE, OAuth and MCP libraries, stay forbidden.
The engine set's rule is unchanged (no `net/http` below it).
[boundary.md](boundary.md#the-client-set-2026-12-03) lists the set.

**Proof.**

- Core's `make contract` builds the engine and runs the single-user half of
  Core's `scripts/contract.sh` against it (`PETALBOOK_CONTRACT_SINGLE_ONLY=1`; the
  accounts half does not apply). The shapes check stays on, so the engine is
  held to the server's recorded JSON shapes; recording is never done against
  it. It passes the same 196 tests the server's single-user half does. It runs
  in Core's CI; the server runs Core's suite, from the tree of the pinned
  version, against its own binary.
- `make cross-compile` builds both commands, `CGO_ENABLED=0`; `make
  release-engine` builds the engine with the web embedded.
- An engine test starts the real command, sends `SIGTERM` and checks that what
  was saved and the preferences are committed and a draft not yet due is kept.

**Sizes** (`-s -w`, `CGO_ENABLED=0`, linux/amd64, measured on 2026-12-03):

| | Without the web | With the web |
|---|---|---|
| `petalbook` | 44.6 MB | 55.4 MB |
| `petalbook-engine` | 19.2 MB | 30.0 MB |

**Out of scope, and still to do.** Several spaces in one engine, sync and any
remote (E2); any shell, the `--app-launch` and `--git` flags, packaging (S);
MCP in the engine, which attaches at `/mcp` in `localapi` with a credential of
the engine's own once the MCP tools no longer need the server (most of what
they call is in `localapi` now), and with it `petalbook serve --space` can
switch to the engine's host and the single-user checks leave `internal/api`;
the repository split itself (R, the next step).

## 6. The desktop client

### 6.1 Three architectures

**(a) A thin shell** that opens the official server's web app in a window.

**(b) A shell with the engine** as a local process (a sidecar), serving its
embedded web app to the window over a private channel, for local spaces that
work offline; the same app also signs in to a server account.

**(c) Both in one app**: the local engine runs when it is needed (§6.3); the
official server is reached either through the engine (the engine as a client of the server) or
directly (the window's requests go to the server itself).

| | (a) thin shell | (b) engine only | (c) engine, server direct | (c') engine, server through engine |
|---|---|---|---|---|
| Local spaces, no sign-in | No | Yes | Yes | Yes |
| Own Git repository | No | Yes (with E2) | Yes (same) | Yes (same) |
| Server account online | Yes | Only if the engine speaks to the server | Yes | Yes, once the engine proxies the whole API |
| Server spaces offline | No | Later, by copies on the device | Later, by copies on the device (§9.3) | Later, same |
| New server and web features reach the app | At once, with the server | Only with an app release | With an update of the interface (§10) | Only with an app release |
| Work before the first release | Smallest | Medium | Medium | Largest: a client of the whole API, versioned against every server |

**Chosen: (c), with the server reached directly.** It gives a local mode that
works without the network and a server account in one app. Server spaces offline
are copies kept by the same engine (§9.3), without the engine proxying the whole
API, which (c') would, and which would make every server change an engine change.

**Decided (owner, 2026-12-21): the interface is on the device for server spaces
too.** The shell answers page files from the device, passes `/api` to the server
and `/device/api` to the engine (§6.9). The page decides which of the two it
asks. Connected, a space is served by the server; not connected, by its copy. The
engine does not proxy the server's API; it answers for kept spaces only. The
price is that a new feature needs an update of the interface, which §10
describes. From version 1 on, the server must keep serving every interface version
at or above the minimum (§10).

### 6.2 Framework

**Decided: Electron; Tauri 2 is the alternative.** Others in one line each:
Wails (Go, system webview) would put the engine inside the UI process, against
§1; webview_go and similar bindings are a window and nothing else; native per
platform means three shells from the start.

| | Electron | Tauri 2 |
|---|---|---|
| Rendering | One Chromium, the same on all three systems, chosen by us | System webviews: WebView2 (Chromium) on Windows, WKWebView on macOS (follows the OS), WebKitGTK on Linux (follows the distribution) |
| The editor across systems | One engine to test, the one the web is tested on most | Chromium and WebKit; WebKitGTK is the risk (IME, selection, paste, drag, performance on older distributions) |
| Shell language | TypeScript, which the team writes | Rust |
| Size | Chromium adds roughly 100 MB to the installer (**to verify**) | A few MB of shell; but the engine (30.0 MB with the web) and a git build ship in both, so the difference is smaller than it looks |
| Memory | A Chromium per app; more per window | Shared with the system where it shares it |
| Engine process | `child_process.spawn` from the main process (`utilityProcess` forks only Node scripts); the binary is packed outside the asar archive | `bundle.externalBin` and the shell plugin |
| Security defaults | Context isolation (default since 12) and renderer sandbox (default since 20); a preload exposes a narrow API by `contextBridge`; IPC sender checks, navigation limits, permission handlers and fuses are ours to get right | Capabilities per window; on Linux it cannot tell an iframe from the window |
| Auto-update | Built-in `autoUpdater` on macOS (signed app) and Windows; **no Linux updater** (the docs point at package managers); `electron-updater` adds AppImage | Updater plugin with its own mandatory signature; Linux AppImage only |
| Mobile | None | iOS and Android targets, not needed: phone shells are native per platform |

Reasons, in the project's order:

1. *Correctness.* One Chromium on all three systems is the engine the web is
   tested on most; the binary has never run on Windows or macOS, so the fewer
   unknowns beside it the better. WebKitGTK, the main Tauri risk, is gone. The
   peers closest to PetalBook made the same choice (§2).
2. *Runtime cost.* Electron costs more disk and memory. The engine and git ship
   either way, so the gap is a share of the download, not a multiple of it.
3. *Maintainability.* The shell is TypeScript, which the team writes, and the
   web's tooling covers it. Tauri's mobile targets do not count, since phone
   shells are native.

Electron's costs, stated plainly: a larger download and more memory; every
hardening item is ours to get right and to keep right on upgrades (§11); a
Chromium to keep current, which means an app release for each Chromium
security fix that matters; no updater for Linux from Electron itself.

**If Tauri instead**: the shell becomes Rust; the bridge is an initialization
script over Tauri's IPC; the engine is an `externalBin` sidecar; the custom
scheme on Windows appears as `http://<scheme>.localhost`; the updater has its
own signature key; the Linux editor checklist on WebKitGTK becomes part of the
spike. Everything in §7 to §10 holds as written.

### 6.3 The engine as a sidecar

The app ships `petalbook-engine` (§5), taken from the Core release it pins
(§12), and a `git` program (§6.6). The full
`petalbook` binary may stand in for it only in an internal spike, never in a
build that leaves the team.

**When it runs.** When this computer's pages are opened, or a copy is kept or
being made. The account window never waits for it.

**The account's kept spaces are a second process** of the same binary,
`petalbook-engine account --dir <data>/account --app-launch`: the engine of the
phones' apps (`client/phone`) over loopback. It is separate so that a crash of one
does not take the other, and because this computer's engine only starts for this
computer's pages. It has the same launch secret and ready line and stops at the end
of stdin, but every request carries the secret as a bearer token, which the page
never sees: there is no ticket, cookie or fixed port. It holds the lock of its
folder; no account is open until the shell's `open` call. docs/api.md, "The engine
of an account", has the calls and the lines.

**Start.** The main process spawns `petalbook-engine serve --data <folder> … --app-launch`
with stdin, stdout and stderr as pipes and `windowsHide`. With `--app-launch`, a
hidden flag, the engine does this:

- read one line from stdin: the launch secret (32 random bytes, base64url),
  never on the command line (which other users can read) and never in the
  environment;
- listen where the shell says (§6.4), and when ready write one JSON line to
  stdout: `{"ready": "127.0.0.1:49731", "version": "…", "api": 1}`;
- **exit when stdin reaches end of file.** This is how the engine never
  outlives the shell, on all three systems, without job objects, process
  groups or `prctl`: when the shell exits or is killed, the system closes the
  pipe. The exit is the normal stop (drafts written, commits made). Windows has
  no `SIGTERM` for a child process, so this path is also the only clean stop
  there (Anytype writes a `shutdown` line to stdin on Windows for the same
  reason, §2).

**Quit.** (The two messages of the bridge are planned, §7.2.) The shell sends `app.quitting` to the web (§7.2), waits up to two
seconds for `app.readyToQuit` (the page's unsaved typing reaches the engine),
closes the engine's stdin, waits up to fifteen seconds for it to exit, then
kills it. A kill at that point loses nothing that was stored: drafts are in the
state database and file writes go through the write journal
([storage-and-sync.md §4.9](storage-and-sync.md#49-the-write-journal-and-how-commits-are-cut-approved-2026-11-24)),
which the next start replays.

**Crash.** When the engine exits while this computer's pages are open, the shell
shows "PetalBook stopped unexpectedly" with Restart, and keeps the last lines of
its stderr (no page content, §11) for a report. When only the account window is
open, it restarts the engine once without a message.

**Where things live.** Under the system's app data directory
(`%LOCALAPPDATA%\PetalBook`, never the roaming `%APPDATA%`, which a domain
would copy at every sign-in; `~/Library/Application Support/PetalBook`,
`$XDG_DATA_HOME/petalbook`): `spaces/<id>/` (the repositories), `state/<id>/`
(index and state database, outside the repository, so that a synced folder
never carries a SQLite file), `app.json` (the shell's own settings, §6.8). One
engine serves all local spaces (E2); one process per space is not a release
shape.

### 6.4 How the window reaches the engine

This is about this computer's pages. In the account's window the shell carries
the requests to the engine itself (§6.9). Two ways were weighed; the desktop has
the first:

1. **Loopback TCP with a per-launch secret.** The engine listens on
   `127.0.0.1` on a port the shell remembers in `app.json` (chosen once; a new
   one only when it is taken). Every request must carry the secret in a cookie
   (`pb_launch`, HttpOnly, SameSite=Strict, compared in constant time), or it
   is refused with 403 before routing; the `Host` check stays. The window gets
   the cookie by a first navigation to `/app/enter?ticket=…`: the ticket is a
   second random value, single use, valid for 30 seconds, which the engine
   trades for the cookie and a redirect to `/`. So the secret never appears in
   a URL, and a ticket seen later in a history is spent. The shell gets a ticket
   with `POST /app/ticket` and the secret as a bearer token
   (`Authorization: Bearer …`); that path and `/app/enter` are the only two a
   request without the cookie reaches (built in Core, PetalBook-Core#7; the
   wire details are in Core's `docs/api.md`, "Started by a desktop shell").
2. **A custom scheme proxied by the shell to a private socket.** The scheme
   `petalbook-local` is registered as privileged (`standard`, `secure`,
   `supportFetchAPI`, `stream`) before the app is ready, so the page has a
   stable origin, `petalbook-local://app`, with cookies and `localStorage`
   (Electron disables web storage for non-standard schemes). `protocol.handle`
   forwards each request to the engine over a Unix socket (Windows: an AF_UNIX
   socket or a named pipe) and returns the engine's answer as a streamed
   `Response`. No TCP port is open at all, and no secret is needed. The engine
   accepts that origin in its cross-site checks only under `--app-launch`.

The port in option 1 must be **stable**: `localStorage` belongs to the origin,
which includes the port, and holds the theme, the home preferences and the
quick-capture box's unsent text.

### 6.5 What the shell owns, what the web owns

| The shell | The web content |
|---|---|
| Windows: open, close, restore size and place, one window per place (§7.2 `places.*`), the window title from `nav.changed` | Everything inside the page: navigation, spaces, editor, search, settings pages |
| Menus and system shortcuts (New window, Close, Quit, Find in page); menu items that are app commands are sent as `menu.command` | Shortcuts inside the page (the editor's, `/`, search). Where the system shows no menu bar: the button that opens the menu, and Alt (§7.5) |
| Title bar: the window's controls, their place and their drawing | The row under them, what in it drags the window, and the controls' colors (§7.5) |
| Links to other sites: opened in the system browser, never in the window (§11) | Deciding what is a link and where it goes |
| Downloads: `will-download`, a native save dialog | The links and buttons that start them |
| File pickers: Chromium's own (`<input type=file>`) | Uploads |
| Notifications: native notices, the dock or taskbar badge | What is new (the bell's polling), what a notice says |
| Sign-in: the system browser *for providers and single sign-on*, the redirect listener, the stored credential, renewing the session (§8) | The sign-in page itself, the account pages (profile, security, tokens, sessions) |
| Updates of the app and of the interface (§10): checking, downloading, verifying, restarting | Offering "Restart to update" |
| App lock, later (§8.5): covering the window, the system's authentication | Nothing; it does not know |
| The engine process, and carrying requests (§6.9) | Choosing `/api` or `/device/api` |
| Deep links and the single instance | Reacting to `nav.open` |

Inside a shell the web hides the entry points of site and organization
administration. An administration address opened there gets the page of an address
that leads nowhere, and the server refuses its routes (`app_session_scope`).
The person's own pages (account, security, sessions, tokens, spaces,
preferences) stay.

### 6.6 Git on the desktop

The engine runs a `git` program. Windows usually has none; macOS has one only
after the Xcode command-line tools are installed; Linux distributions package
it. The app ships its own git on Windows and macOS and names it to the engine
with a new flag (`--git PATH`, also `PETALBOOK_GIT`), which
`gitstore.gitProgram` uses before `PATH`. (Built in Core,
PetalBook-Core#7: the path must be absolute and name an executable, and the
engine runs `git version` with it at start. No minimum version is checked
yet; the spike sets it from the build it ships.) The `.deb` depends on the
distribution's git; the AppImage carries one. The engine's needs (partial
clone, the allow-list of `safegit.go`) set the minimum version. Which build to
ship, and its size, are **to verify in the spike**.

### 6.7 Shell milestones

They start under the conditions of §4. Engine and web changes land in Core and
are tested in Core's Go and web jobs; the shell's changes land in
PetalBook-Desktop, whose three-system builds run in its release workflow on a
tag and by manual dispatch. No per-pull-request job is added beyond those;
adding any other job is asked first (the project's CI rule).

**S1. The spike** (one person, about two weeks).

- An Electron app with one window, context isolation and the sandbox on, Node
  integration off, a preload that exposes only `window.petalbookShell`. It
  spawns `petalbook-engine serve … --app-launch`, passes the secret, waits for
  the ready line, enters through the ticket or the custom scheme, and shows the
  local web app.
- Quit from the menu and by closing the last window: the engine exits within
  the timeouts of §6.3, its last commit is made.
- Kill the shell (`kill -9`, Task Manager): the engine exits by itself within a
  second, no orphan process.
- Kill the engine while typing: restart from the crash view; what had reached
  the engine is there; the journal replayed.
- Measure on Windows 11, macOS (the oldest version we support) and two Linux
  distributions (one LTS from two years ago, one current, including an Ubuntu
  that restricts unprivileged user namespaces): installer size, cold start to
  first paint, memory with one open page, the engine's behavior on Windows and
  macOS (first runs there), and the editor checklist (IME for Chinese and
  Japanese, selection across blocks, paste from a browser and from an office
  suite, drag of a block, image upload, the phone layout at a narrow window).
- Decide §6.4 (loopback or custom scheme) on the measurements.
- Done looks like: a short report with the numbers and the decisions, the
  `--app-launch` and `--git` flags merged in Core with their tests and in a
  Core release, the shell in PetalBook-Desktop pinning that release and
  building on all three by manual dispatch.
- Tests: Go tests of `--app-launch` (the ready line; stdin closed → normal stop
  with the commit made; no cookie, a reused or an expired ticket refused);
  TypeScript tests of the supervisor's timeouts with a fake engine and of the
  bridge's sender and payload checks. The kill tests are a written checklist
  run by hand once per system, recorded in the report.

**The account window: F1, DS2, DS3, DS4.** These replace the former S2. The
server and web slices they wait for are in
[native-sign-in.md §15](milestones/native-sign-in.md#15-milestones-pull-requests-and-parallel-work)
and [server-spaces-offline.md §9](milestones/server-spaces-offline.md#9-slices-and-pull-requests).

| Slice | What | Waits for |
|---|---|---|
| **F1** | Core v0.3.0's interface at the server's address, carried by the rules of §6.9, in a development build. Today's sign-in page, unchanged; this computer's pages stay in the File menu | The title bar work |
| **DS2** | The credential, the account's storage, unsent text, sign-out | F1, and the Core release with A1, V1 and N1. Built against a fake server |
| **DS3** | Both places in one app, copying this computer's pages to the account (§6.8) | DS2 |
| **DS4** | Server and copies in one window: the switch in the introduction (§6.8), the change to a kept copy without a connection (§9.6) | S2 of the offline work, E2b, E2c, N1, W1, DS3 |

- **F1 is the first build in which someone can sign in**: with username and
  password against a test server that fits Core v0.3.0. They edit a page, quit,
  and start again still signed in. The new welcome view, the small link and the
  transition are not in it. It is for the owner only.
- After A3 and DS2: the new sign-in view, the device listed on the server,
  sign-out, and pulling the network while typing. After B1: the transition and an
  organization's single sign-on with a test provider (**to verify**).
- Others get a build after A4, B1 and U1. A public release needs DS4, SN1, X1 and
  A7, and the official server online.
- The tests are in native-sign-in.md §14 and, for the connection, §9.6.

**S3. Packaging, signing, update.**

- Windows: NSIS per-user installer (no administrator rights), signed. macOS: a
  universal `.app` in a `.dmg`, signed with Developer ID and notarized. Linux:
  AppImage and `.deb`; packaging by electron-builder (Electron Forge is the
  alternative; chosen in S1).
- Updates by an updater of our own from a static, signed list (§7.9; the
  reasons are in PetalBook-Desktop, `docs/updates.md`); how each update's
  integrity is checked is §11.
- Electron fuses set at packaging: `RunAsNode` off, the Node inspector
  arguments off, the asar integrity check and "only load the app from asar" on
  (exact names **to verify** against the pinned version).
- Done looks like: install fresh, then update from the previous version, on
  each system, without the person doing more than "Restart"; an update that
  fails its check is refused; the engine's data is untouched by an update.
- Tests: the release workflow builds and signs on three runners on a tag; a
  manual dispatch publishes to `beta`; the update from the previous beta is
  checked by hand once per system and recorded in the release notes.

No release is called complete without offline use (§13). Earlier builds are
trials.

### 6.8 First start, places and texts

**What the app remembers.** `app.json` gains `local: true | false` (this
computer's pages are used) and `lastPlace: "local" | "account"`. The accounts are
in `account.json` ([native-sign-in.md §12.3](milestones/native-sign-in.md#123-keeping-the-credential)).

- `local` becomes `true` when this computer's pages are shown for the first time. While
  it is missing, a `local.db` in the data folder says the same.
- `lastPlace` is the place of the window used last. Somebody who is signed in and has a
  window of the account open when the app ends starts in the account, whichever window was
  in front; with only this computer's pages open the app starts there, with no sign-in page.
  Phones keep the same in their own way ("The places", below).

**What opens.** The app opens at once with what the device has: the session, the
settings, the lists and the pages it showed last (§9.5), and the spaces kept here. It
does not wait for the server, which is asked at the same time. The interface decides
what is shown from what it reads (`App.tsx`, the sign-in pages, `lib/lastAnswers.ts`);
the shell only says which place is open.

| State | Shows | Ways on |
|---|---|---|
| Official build before the official server is online | This computer's pages | |
| New | Welcome and sign-in, one card | Sign in; small link |
| New, no network | The same card; one line under Continue after pressing it | Try again; small link |
| Going to a provider or single sign-on | Transition | Cancel |
| Browser open | The same card: "Continue in your browser" | Cancel; Open Browser Again |
| Signed in for the first time on this device | The introduction, with the question about the personal space, below | Continue |
| Signed in | The last page | |
| Not connected, page open | **The page stays**; the bar "Not connected" at the top of the window | Try again |
| Loading slowly | What the device has is on the screen already. Where it has nothing: "Loading is taking longer than usual." (§9.6) | Try again |
| Not connected, and the session is not on the device either | The cause, over the whole screen (§9.6) | Try again; this computer |
| Sign-in ended elsewhere | The sign-in page with the reason | Sign in; Use another account; this computer |
| Account disabled | A page that says so | Download the account's data; Sign out |
| Removal ordered, account deleted | Data is removed first, then the reason | Sign In; this computer |
| One organization's single sign-on is due | Only that organization asks | Transition, then back |
| Local only | This computer's pages | "Sign In…" in the switcher and File menu |
| App too old | Update view; unsent text stays | Update; this computer |

1. A choice appears only when it leads somewhere: "this computer" when `local` is
   true.
2. The network never covers a page that is open. Only an ended sign-in, a disabled
   account, a removal or an outdated app does.
3. Both places are also in the native File menu.
4. Every view has the integrated top row, works with the keyboard and follows
   light or dark.
5. The small link stands only on the first step, and only where the app has an
   engine: when the shell lists `places.open` and `places.list` names a local place, on
   a computer as on a phone ("A phone without an account", below, says how it goes on).
6. On phones these views have no card frame; the page itself is the card. Frames are
   for wide windows (owner, 2026-12-22).

**The sign-in views, the same in the apps and in the browser** (owner, 2026-12-21
and 2026-12-22).

- **No single sign-on button on the first step.** Continue already recognizes the
  organization by the domain of the address. The old entry `/login/sso` leads to
  `/login`. The passkey has a whole row, so the short desktop labels go.
- **The step after an address whose organization has single sign-on** has one main
  button, "Sign in with {organization} SSO", and no loose links under it. What else
  it shows is in
  [native-sign-in.md §4.4](milestones/native-sign-in.md#44-an-address-whose-organization-has-single-sign-on).
- **The other choices of the code step** (a password, another address, other ways to
  sign in) stand in one quiet row.

**The first view after sign-in** (owner, 2026-12-21) is a step of the introduction, in
the apps only, on a computer as on a phone. Who did the introduction on another device
sees the step alone (`KeepOffer.tsx`). It is asked once for each person and device.

- It has the switch "Keep your personal space on this device", **on by default**.
  Attachments come when they are opened.
- **Nothing is copied before the person goes on from the step.**
- The question about copying the pages of this device is a step of its own after it,
  with "Keep on This Device Only" selected.
- The step is there only where the app keeps spaces and the person has a personal space
  that is not kept yet.
- The same switch is in the menu of the space, as for every other space. What turning it
  off does with changes that are not sent is in
  [server-spaces-offline.md](milestones/server-spaces-offline.md).
- **The introduction speaks of what is there** (`Tour.tsx`): the bar at the bottom,
  tapping, and touching and holding on a phone layout; the sidebar without hovering or
  keys on a wider touch screen; the sidebar and the keys on a computer.
- The step has one sentence on what it is good for (owner, 2026-12-24). Whoever turns
  the switch off there, or never came to the step, has only the pages they opened (§9.5).
  Every other space is chosen in its own menu.
  The page's own button is the answer: going back says nothing, and skipping the
  introduction, there or before, or closing the page keeps nothing.
- On a phone the first copy waits for Wi-Fi, on a computer it waits while the connection
  is metered, unless the person allows it. Attachments are fetched only when opened
  ([server-spaces-offline.md §8](milestones/server-spaces-offline.md#8-phones-what-carries-over)).

**Unsent text.** `unsent.changed {count}` (§7.2) reports the pages whose text
exists only in this window's storage. It has no page of its own: the lists mark such
pages ("Not sent", "Needs attention"), and the page opens with its text, also without a
connection. In an app, unsent text does not expire. What sign-out
asks is in [native-sign-in.md §12.6](milestones/native-sign-in.md#126-sign-out-in-the-app).

**Places and accounts.**

- The space switcher names the place: the person, or "This computer". The other
  place opens at the same position; "Open in New Window" shows both. Offline
  copies are listed under the person.
- **The way between the places is one part of the interface on every platform.** It stands
  where the page is in the local place, or is asked to sign in, and the shell can open the
  other (`places.list` names it, `places.open` is there): the small link and the page after
  it, "Sign In" on Me and at the foot of the sidebar where there is no Me, "Pages on This
  Computer" on Me and in the account's menu. **The space menu has it too** (the switcher and
  a phone's capsule), after the spaces and "New space…": "Pages on This Computer" in the
  account's pages, once the local place was used; in the local place the account's name, or
  "Sign In". The menu starts with the space in use (its mark, its name, and whose it is or the
  person's role there), "Settings" and "Invite…" or "Rename…" under it, and "Keep on this
  device"; what removes or reports a space is its last rows. In the local place the menu's
  head, its button and the button's accessible name also say "Only on this computer", as a
  space there and one of the account may have the same name. Only the words differ (`web/src/i18n/byDevice.ts`). The interface asks whether it is a phone only for what a
  phone's shell, web view or engine alone has; `web/src/lib/phoneOnly.test.ts` lists every
  such place with its reason.
- **Copying this computer's pages to the account** is built in the interface, the same on
  a computer as on a phone ("Copying to the account", below).
- **A different person signs in:** what the earlier account left stays, and Settings,
  Storage lists it as "Content left by other accounts" with a button that clears it (§9.5).
- **Copying this computer's pages to the account** is asked once per account and
  device, in the introduction. Per space:
  1. Export the saved pages; drafts and originals stay unchanged.
  2. Record the attempt, with the id of its request.
  3. Send it with `POST /api/spaces/{personal}/import`, to "From this
     computer/*space name*", with a number added if that exists.
  4. After an unknown result, ask whether the import has ended, and only then
     read the folder, before offering a retry. Never import into the same folder
     twice.
  5. Name everything that was left out.

**Builds.** Which server a build signs in to, and what a development build is:
[native-sign-in.md §2.1](milestones/native-sign-in.md#21-one-origin-everything-derived-from-it).

**Texts.** Those of the interface are written once, in Core (`web/src/i18n`), and follow
[copy.md](copy.md). The native menus and the views a shell draws itself have theirs in
each shell. On phones "this computer" reads "this device", and 本机 reads 此设备. The code step keeps the words of the web's sign-in
page.

*Welcome and sign-in*

| Where | English | 简体中文 |
|---|---|---|
| Heading | Welcome to PetalBook | 欢迎使用 PetalBook |
| Line | Sign in or create an account | 登录或创建账号 |
| Line without registration | Sign in | 登录 |
| Single sign-on step, main button | Sign in with {organization} SSO | 通过{组织} SSO 登录 |
| The same step, where it is required | Sign in with a password | 使用密码登录 |
| Small link | Use on this computer without an account | 不使用账号，仅在本机使用 |
| Small link, used before | Open Pages on This Computer | 打开本机页面 |
| After it | Pages stay on this computer | 页面仅保存在本机 |
| | They are not backed up or available on other devices. You can sign in at any time. | 页面不会备份，也无法在其他设备上查看。你可以随时登录。 |
| | Continue / Back | 继续 / 返回 |
| Offline | You are offline. Connect to the internet to sign in. | 当前没有网络连接。请连接网络后登录。 |
| Unreachable | PetalBook cannot be reached right now. Try again later. | 目前无法连接 PetalBook。请稍后重试。 |
| Completing | Signing in… | 正在登录…… |
| Timed out | Sign-in was not completed in time. Try again. | 登录未在限定时间内完成。请重试。 |
| Passkey canceled | The passkey check was not completed. You can try again. | 未完成通行密钥验证。可以重试。 |
| Passkey in browser | Passkeys are used in your browser on this system. | 在此系统上，通行密钥需在浏览器中使用。 |
| Device limit | The words of the error code `device_limit` | 同左 |
| One organization | You are signed in for {organization} only. | 你当前仅登录了 {组织}。 |
| | Sign In to Your Account | 登录你的账号 |

*The step of the introduction* (`i18n/kept`, `offer`)

| Where | English | 简体中文 |
|---|---|---|
| Title | Keep your pages at hand | 离线时也能使用 |
| Text | Pages you have opened stay on this device. Your whole personal space can be kept here as well. | 打开过的页面会保留在此设备上，也可保存个人空间。 |
| Switch | Keep your personal space on this device | 在此设备上保存个人空间 |
| Its line, phones | View and edit it without a connection. The first copy waits for Wi‑Fi, and attachments are downloaded when opened. | 没有网络时也可以查看和编辑。首次保存会等待 Wi‑Fi，附件在打开时下载。 |
| Its line, computers | View and edit it without a connection. The first copy waits while the connection is metered, and attachments are downloaded when opened. | 没有网络时也可以查看和编辑。使用按流量计费的网络时，首次保存会等待，附件在打开时下载。 |
| Note | You can change this in the menu of the space at any time. | 可以随时在空间的菜单中更改。 |
| Button | Continue | 继续 |

*Transition and browser*

| Where | English | 简体中文 |
|---|---|---|
| Organization or provider | Going to the sign-in page of {name} | 正在前往{名称}的登录页面 |
| Line, desktop | {organization} uses single sign-on. The page opens in your browser. | {组织} 使用单点登录，登录页面将在浏览器中打开。 |
| Line, organization | Your organization uses single sign-on. | 你的组织使用单点登录。 |
| Line, provider | You come back to PetalBook once you are signed in. | 登录完成后会返回 PetalBook。 |
| Button | Cancel | 取消 |
| Line, desktop | The sign-in page opens in your browser. | 登录页面将在浏览器中打开。 |
| Verifying | Taking you to {organization} to verify your identity | 正在前往 {组织} 验证身份 |
| Linking (LK1) | Taking you to {provider} to connect your account | 正在前往 {提供方} 关联账号 |
| Linking, until then | Continue in your browser to connect this account. | 请在浏览器中继续关联此账号。 |
| Waiting | Continue in your browser | 请在浏览器中继续 |
| | Finish signing in there, then return to PetalBook. | 在浏览器中完成登录，然后返回 PetalBook。 |
| | Cancel / Open Browser Again | 取消 / 重新打开浏览器 |
| Before the provider, where the provider may not ask (a page of the server) | Continue in PetalBook for desktop? | 在 PetalBook 桌面版中继续？ |
| | PetalBook for desktop on “{device}” ({system}) asks to continue with {provider}. | PetalBook 桌面版请求在“{设备}”（{系统}）上使用 {提供方} 继续。 |
| | Continue only if you have just started this in the PetalBook app on this device. Otherwise, select Cancel. | 仅当你刚刚在此设备的 PetalBook 应用中发起此操作时，才选择“继续”；否则请选择“取消”。 |
| | Continue / Cancel | 继续 / 取消 |
| End | Signed in. You can close this tab and return to PetalBook. | 已登录。你可以关闭此标签页并返回 PetalBook。 |

*Connection* (`i18n/connection`; when each is said: [connection.md](connection.md), "What is said")

| Where | English | 简体中文 |
|---|---|---|
| No network | You are offline | 当前没有网络连接 |
| | Check the network connection. The app keeps trying. | 请检查网络。应用会继续尝试连接。 |
| Cannot reach | PetalBook cannot be reached | 无法连接 PetalBook |
| | Check your network, VPN or proxy. The app keeps trying. | 请检查网络、VPN 或代理设置。应用会继续尝试连接。 |
| Answer not ours | PetalBook cannot be reached through this network | 无法通过此网络连接 PetalBook |
| | The network may require you to sign in, or it intercepts the connection. Complete the network's sign-in, or use another network. | 此网络可能需要先登录，或拦截了连接。请完成网络登录，或更换网络。 |
| Server fault | PetalBook is temporarily unavailable | PetalBook 暂时不可用 |
| | The app keeps trying. | 应用会继续尝试连接。 |
| Buttons | Try again / Open Pages on This Computer | 重试 / 打开本机页面 |
| Bar at the top | Not connected | 未连接 |
| Label at the bottom | Slow connection / The connection is unstable. / Loading is taking longer than usual. | 网络较慢 / 网络连接不稳定。 / 加载时间比平时长。 |
| Seen before | This is the version from {time} on this device. Updating… | 这是此设备上 {时间} 的版本。正在更新… |
| Not renewed | This is the version from {time} on this device. You can edit it when the connection returns. | 这是此设备上 {时间} 的版本。恢复连接后可以编辑。 |
| A page that is not on the device | This page cannot be opened right now. It opens by itself when the connection returns. | 暂时打不开这一页。恢复连接后会自动打开。 |
| One part failed | This part could not be loaded. | 此部分无法加载。 |
| Change not made | Not connected. The change was not made. | 未连接。更改未生效。 |
| Change unconfirmed | It could not be confirmed that the change was made. Check the result before you try again. | 无法确认更改是否已生效。重试前请先查看结果。 |

*Offline* (`i18n/kept`)

| Where | English | 简体中文 |
|---|---|---|
| Menu of a space | Keep on this device | 保存在此设备上 |
| Online only | Available when you are online. | 联网后可用。 |
| Saved | Saved on this device, {time}. It will be sent to the server automatically. | 已保存在此设备上，{时间}。将自动发送到服务器。 |
| Changes on this device | Not yet sent to the server. / All changes were sent. | 尚未发送到服务器。 / 所有更改已发送。 |
| One of them | Back to the changes / Open page / Loading the change… / The change could not be loaded | 返回更改列表 / 打开页面 / 正在读取更改… / 无法读取更改 |
| | Not on the server. Everything is new. | 服务器上没有，全部为新增。 |
| | ⋯ {n} unchanged paragraphs / ⋯ {n} unchanged items / ⋯ {n} unchanged lines | ⋯ {n} 段未更改 / ⋯ {n} 项未更改 / ⋯ {n} 行未更改 |
| Refused | Changes in “{space}” were not sent: {reason} | 「{空间}」的更改未发出：{原因} |
| | View changes | 查看更改 |
| Not kept | “{space}” could not be kept on this device: {reason} | 「{空间}」未能保存在此设备上：{原因} |
| A file that is not here | This file is not on this device. A connection is required to open it. | 此文件不在此设备上，连接网络后才能打开。 |

*Ended sign-in, unsent text, accounts*

| Where | English | 简体中文 |
|---|---|---|
| Expired | Your sign-in has expired. Please sign in again. | 登录已过期，请重新登录 |
| Elsewhere | You were signed out on another device. | 你已在其他设备上退出登录 |
| Password changed | Your password was changed. Sign in with the new password. | 密码已修改，请用新密码登录 |
| Disabled | Your account has been disabled. Please contact an administrator. | 你的账号已被停用，请联系管理员 |
| Button | Use another account | 使用其他账号 |
| Unsent text, in the lists | Not sent / Needs attention | 未发出 / 需要处理 |
| Signing out | The question of the page (`t.unsent.signOut`, [storage-and-sync.md](storage-and-sync.md), "Signing out") | 同左 |
| Left by another account (Settings, Storage) | Content left by other accounts / Clear content | 其他账号留下的内容 / 清除内容 |
| Linux, once | This system has no password store, so PetalBook asks you to sign in each time it starts. | 此系统没有可用的密码存储，因此每次启动 PetalBook 都需要登录。 |

*Places, copying, updates, faults*

| Where | English | 简体中文 |
|---|---|---|
| Menu, switcher | Sign In… / This computer / Open in New Window | 登录… / 本机 / 在新窗口中打开 |
| Label | Only on this computer | 仅保存在本机 |
| Me and the account's menu, account place | Pages on This Computer | 本机页面 |
| Copying to the account | The texts are those of phones, below, on a computer too: it reads “this device” there | 同左 |
| App too old | Update PetalBook to continue | 请更新 PetalBook 后继续 |
| | This version can no longer open your account. | 此版本已无法打开你的账号。 |
| Update ready, the interface and the desktop's menu | Restart to update | 重启以更新 |
| Required update | Updating PetalBook… | 正在更新 PetalBook…… |
| Interface failed | PetalBook could not start. Restart the app, or install it again. Your pages are not affected. | PetalBook 无法启动。请重新启动或重新安装应用。你的页面不受影响。 |
| Stopped while a page is open (`crashTitle`): a card in the middle of the window, over the dimmed page | PetalBook stopped unexpectedly | PetalBook 意外停止 |
| Its line (`crashBody`), also under a start that failed | What you saved is on this computer. Restart to continue. | 已保存的内容都在这台电脑上。请重新启动。 |
| Start failed (`errorTitle`), in the window that opened | PetalBook cannot start | PetalBook 无法启动 |
| Start (`startingLine`), after a second | Opening your notes | 正在打开你的笔记 |
| Buttons | Quit / Copy Report / Restart | 退出 / 复制报告 / 重新启动 |

**A phone without an account** (2026-12-27). A phone gets a second place beside the
account, the pages of this device: one app, one interface, one engine library. The
routes, the engine library, the record of copies and the steps of a copy are in
[api.md](../api.md), "A phone without an account". This replaces what this section says
of phones where the two differ.

*The store.* No Git on phones. A local space is a folder of plain files; the store that
keeps the copies on a phone (`engine/filestore`) also owns a space and keeps its older
versions in a file of its own.

```
<Dir>/local.db          spaces, drafts, preferences, favorites
<Dir>/handover.json     what was copied to which account
<Dir>/todos.db          the to-dos of the device: cannot be made again
<Dir>/spaces/<id>/      pages and attachments, plain files
<Dir>/state/<id>/       journal, copy.db, index: can be made again
<Dir>/kept/<id>/        versions.db, removed/: cannot be made again
```

- `<Dir>` is iOS's `Application Support/Pages` and Android's `filesDir/pages`, never
  inside the accounts' folder. Signing in, out or as somebody else, "delete what is on
  this device" and a removed account never touch it.
- A damaged `copy.db` or index is made again from the files. A damaged `versions.db` is
  put aside, and pages open with older versions beginning anew. A damaged `local.db` is
  put aside and the spaces under `spaces/` are registered again.
- An app update never makes `local.db`, `versions.db`, `todos.db` or `handover.json` anew. From the
  first test build on, a change of their form converts them: testers' pages are nowhere
  else. "Files of another version of the app", below, has the rules.
- Deleting the app, or clearing its data in Android's settings, deletes the pages and
  to-dos.

*Files of another version of the app.* What is on a device, in an account's folder or in
the local place, and what becomes of it when another version of the app opens it:

| File | Something in it that is nowhere else | Made by an earlier version | Made by a newer one |
|---|---|---|---|
| `local.db` | Yes: drafts, the list of accounts and copies | Converted, from version 6 on | Refused: `newer` |
| `versions.db` | Yes: older versions of the pages of this device | Converted | The space is refused: `newer` |
| `todos.db` | Yes: the to-dos of the local place | Converted | The to-dos are refused: `newer` |
| `handover.json` | Yes: what was copied, without which a copy is sent twice | Form 1 is the only one so far; the next one reads it | Refused: `newer` |
| `<id>.unsent` | Yes: a change that is not sent | The same | Kept; its page cannot be changed: `newer` |
| `pending.journal` | Until the change is in the files | Read. It has no version: a record keeps its meaning, and a new meaning is a new kind of record | Not told apart |
| `<id>.sent` | No: the changes in it are in `.unsent` too | Read | As one that cannot be read: the server is asked whether it has the change, and nothing in `.unsent` is given up |
| `copy.db` | No page or change: made of the files, `.unsent` and the server's side. It alone has the texts the server replaced in the last 7 days, on which a save is merged | Made anew. A save on such a text is then refused as a conflict, and the text stays with the person | The same |
| `index.db` | No: made of the pages | Made anew | Made anew |

A refused `local.db` keeps its form and everything in it. If a `-wal` file lies beside it,
SQLite may write that file's contents into `local.db` when it is closed; the newer app then
finds the same data.

- A database is converted by steps, one for each version, all in one transaction
  (`internal/convert`). A stop leaves it as it was or converted. When a step fails or there is
  no room, the file stays as it was (SQLite takes in the log that a stop left beside it), and
  the error says why: it is not opened empty, not put aside as damaged, and not deleted by a
  sign-out, also with `everything`. An account that cannot be converted can be signed out
  when there is room, or with a version of the app that converts it.
- A step is never changed. Each version has two files in `testdata` beside its package: what
  it is made of, and a sample with something in every table. Tests fail when the tables
  change without a new version, when a version has no step or no files, and when a step
  changes a value that was there without saying so. A new version's
  files are written by `go test <package> -run Forms -write-forms`. For the files that are
  no databases there are samples too, and two whole devices as the first test build left
  them in the middle of a change (`engine/filestore/testdata`).
- `copy.db` and `index.db` have only the first of the two: other tables need another number.

What a shell does with the word `newer` (`docs/api.md`, "The words"), in both apps:

- It comes from `open`, of an account and of the local place. (Of to-dos, one space or the
  record of what was copied alone the page has the `503`, and the rest works.) It is not tried again by itself,
  and there is no button for that; the app is of no use with this data until it is updated.
- The text is zh-CN "此设备上的内容由更新版本的应用保存。请更新应用后再打开。", en-US "A
  newer version of the app saved what is on this device. Update the app to open it."
- Nothing is deleted for it by itself or at a sign-out, and nothing is made anew. The other place opens as always.
- A shell that does not know the word shows it as `failed`, as before. (At a sign-out the page then asks whether to delete
  what is on this device. The engine refuses that too, so nothing is lost, but the person learns only that signing out
  failed: a shell passes the word on.)
- **At a sign-out** the engine answers `newer` whatever is asked of it, and the shell rejects `account.signOut` with
  that word. The page says to update the app first. It does not offer to delete anything, also not with `everything`.
  Where the shell lists `account.signOut.leave`, the person can sign out and leave it all on the device (§7.2).
  It is the same for one unsent change that a newer version wrote, in an account that opens: the page asks this at once,
  without the list of changes and its button to delete. That change is deleted only with its space, when the person
  removes that one from the device and confirms it.
- **`places.open`** is rejected with `newer` as well. The page says the text above and nothing of trying again, so the
  shell says nothing of its own there.

*The places.* The place a page is in is `place` (§7.1), fixed for the life of the page.
**Each place has its own web storage** (iOS: a `WKWebsiteDataStore` with a fixed
identifier; Android: the WebView profile `local`), so no clearing of the account's needs
an exception. On a WebView without profiles the local place gets an address of its own;
without either, the shell lists no `places.*`, and there is no small link. The appearance
is chosen for each place separately. The app starts in the place used last, and
`places.open` opens the other where it was. At each start the account's sign-in and engine
start as now if somebody is signed in, whichever place is shown, so unsent text does not
wait.

*What is shown in the local place.* It is the local mode the desktop has: no sign-in, the
last space opens, or "make a space" when there is none. The bar keeps its five entries;
Activity says that it needs an account. The interface hides by `local.folders` and
`local.sync` of the session, and never asks whether it is a phone:

| Where | In the local place |
|---|---|
| Me, top | A group in place of the person: "This device", under it "Only on this device"; then "Sign In", or a row with the account's name when somebody is signed in |
| Settings | As in single mode; "Sync" only with `local.sync` |
| Menus of pages, folders and spaces | As in single mode, without publishing: a phone serves no public pages. A test lists every entry |
| New space | "Use an existing folder" only with `local.folders` |
| Remove space | Without `local.folders`: no path and no choice about files; says that all pages of the space and their to-dos are deleted from this device, and asks for the name |
| Sharing, organizations, members, sessions, administration, reports, feedback, announcements | Hidden, as in single mode |
| To-dos | With `local.todos`: Home, the sidebar, a page's "Remind me…" and `/todos` as with an account, with the count of overdue and due today; no e-mail part in the picker; no count in the bottom bar or on the app's icon. Without it: hidden |

"This computer" reads "this device", and 本机 and 这台电脑 read 此设备, at the one point
where texts are made. No text that can be reached in the local place on a phone says
"computer", "browser", 电脑, 本机 or 浏览器. In the account place, Me has "Pages on This
Device" once the local place has been used (`used`); whoever never used it reaches it by
signing out.

*Entry.* The small link stands on the first step only (not on the password, code or single
sign-on steps). Used before, it opens at once; never used, it leads to the page after it,
one step deeper in the same frame and motion. Continue calls `places.open {id: "local"}`;
nothing is made before that.

*A first start without a network.* When nobody is signed in on this device, the session
cannot be read and `places.list` names a local place, the sign-in page is shown in its
ordinary frame with one line, "Try Again" and the small link, without the form. It tries
again by itself when the network returns, and then shows the form in place. When somebody
is signed in, all is as now, and the fault page has "Open Pages on This Device" once the
local place has been used. In a browser nothing changes.

*To-dos and reminders* (decided 2026-12-27). Both are in the first version. The local
engine answers the server's to-do routes ([api.md](../api.md), "To-dos on the device"),
the page asks it directly (nothing is kept in the window to be sent later), and the phone
shows the reminders ("Reminders", §7.2). A time and "Remind me…" are offered with an
account, or in a shell that lists `reminders.set`; a shell that does not list it shows
to-dos without times in the local place. Android reminds also without its permission for
exact times, up to about an hour late, says so and offers the setting; it does not declare
`USE_EXACT_ALARM`. After copying to the account the to-dos stay on the phone too: they are
then two, and finishing one does not finish the other.

*Copying to the account.* Copy, not move: older versions, types, views and settings do not
come along. It is asked once for each account and device, on a page of its own in the
introduction after sign-in, after the page about keeping the personal space, only when the
local place has an open to-do, or at least one page and a personal space that can be
written. "Keep on This
Device Only" is selected. Afterwards "Copy Pages to Your Account…" stays on Me and under
Settings, Import, in the account place. Without a network nothing starts, and one line says
so. Without a personal space that can be written, the question is about the to-dos alone
(none without to-dos), and the window says why the pages cannot be chosen. On a tablet, which
has no Me, the entry is in the account's menu.

The question says how much there is and that the originals stay. A yes leads to the window
that chooses, or straight to copying where there is one space and no to-do, or only to-dos;
in the introduction everything is copied without that window. The window says where the
copies go and what they lack, and has a row for the to-dos and one for each space, those
copied before not selected; then how far it is, and what became of it. It can be closed
while the copy goes on; a message then says the end. Leaving the account place or signing
out during a copy asks first. Everything that was not copied is named: a space, a file, a
to-do, a page with text that is not saved.

A yes to the question counts once the copy begins or the window that chooses is closed; an
app that ends before that asks again. A copy that was interrupted goes on by itself at the
next start in the account, as quietly as any other, and a message says the result. Where it
cannot (no room, no network, a space that cannot be written, no answer) the entry has a
second line that says so, and the window has selected what was chosen then
([api.md](../api.md), "Copying to the account"). "Keep on This Device Only" is final: nothing
is asked or copied after it.

The question names the spaces, so on a shared phone a person sees whose pages they are.

*The phone's backup* (decided). The local pages are part of it: these pages exist nowhere
else. The account's content and changes that are not sent stay out. `state/` is never in
it. Android: a move to a new device takes all but `state/`; the cloud only when the backup
is encrypted, and without `kept/`, the older versions and removed files (it takes 25 MB for
each app and nothing at all above that). iOS is to exclude only `state/`. The app promises
no backup and never says that pages are backed up. Export (Settings, Import and export) is
the way that always works, so Android has to save files from the engine too.

After copying to the account the originals stay, until the person removes the space. Pages
then exist twice, which the question says.

*Texts of phones.* "{n}", "{space}" and the like are filled in. Where a row of the tables
below says "this computer" and none here replaces it, a phone reads "this device".

| Where | English | 简体中文 |
|---|---|---|
| Small link, never used | Use on this device without an account | 不使用账号，仅在此设备使用 |
| Small link, used before | Open Pages on This Device | 打开此设备上的页面 |
| Page after it, heading | Pages stay on this device | 页面仅保存在此设备上 |
| Its text | PetalBook does not back them up, and they are not available on other devices. Deleting the app deletes them. You can sign in at any time. | PetalBook 不会备份这些页面，也无法在其他设备上查看。删除应用会同时删除这些页面。你可以随时登录。 |
| Buttons | Continue / Back | 继续 / 返回 |
| No network | You are offline. Connect to the internet to sign in. | 当前没有网络连接。请连接网络后登录。 |
| Server does not answer | PetalBook cannot be reached right now. Try again later. | 目前无法连接 PetalBook。请稍后重试。 |
| Buttons | Try Again / Open Pages on This Device | 重试 / 打开此设备上的页面 |
| Me, local place | This device / Only on this device / Sign In | 此设备 / 仅保存在此设备上 / 登录 |
| Me, the account's row without a name | Your Account | 你的账号 |
| Me, account place | Pages on This Device | 此设备上的页面 |
| `places.open` answered with a failure | This could not be opened. Try again. | 无法打开。请重试。 |
| Remove a space | All pages of "{space}" and their to-dos are deleted from this device. | 「{space}」的全部页面及其待办将从此设备上删除。 |
| Its title and button; the space's menu entry | Delete "{space}"? / Delete; Delete Space… | 删除「{space}」？ / 删除；删除空间… |
| Settings, Import and export, local place | Deleting the app deletes these pages. | 删除应用会同时删除这些页面。 |
| Copy question | Copy the pages on this device to your account? | 将此设备上的页面复制到你的账号？ |
| Its text | {n} pages in {spaces}. The originals stay on this device. | {spaces}中共有 {n} 个页面。原页面保留在此设备上。 |
| Its buttons | Copy to Account / Keep on This Device Only | 复制到账号 / 仅保留在此设备上 |
| Row on Me, button under Import; with "…" in the account's menu | Copy Pages to Your Account | 将页面复制到账号 |
| Folder | From this device | 来自此设备 |
| While copying | Copying pages… | 正在复制页面…… |
| No network | You are offline. Connect to the internet to copy the pages. | 当前没有网络连接。请连接网络后复制页面。 |
| Personal space cannot be written | The pages cannot be copied because your personal space cannot be written to right now. | 个人空间当前无法写入，因此无法复制页面。 |
| Result | {n} pages were copied. | 已复制 {n} 个页面。 |
| Result with items left out | {n} pages were copied. {m} items were not copied. | 已复制 {n} 个页面，{m} 个项目未复制。 |
| Too large | "{space}" is larger than the {size} limit and was not copied. | 「{space}」超过 {size} 的限制，未复制。 |
| Incomplete | Only some pages of "{space}" were copied. You can copy them again to a new folder. | 「{space}」仅复制了部分页面。你可以重新复制到新文件夹。 |
| Failed | The pages could not be copied. The pages on this device are unchanged. | 未能复制页面。此设备上的页面未作更改。 |
| Copied before | Last copied on {date} / Copy Again | 上次复制于 {date} / 再次复制 |
| Copy question, pages and to-dos | Copy the pages and to-dos on this device to your account? | 将此设备上的页面和待办复制到你的账号？ |
| Its text | {n} pages in {spaces}, and {m} to-dos. The originals stay on this device. | {spaces}中共有 {n} 个页面，另有 {m} 个待办。原内容保留在此设备上。 |
| Copy question, to-dos only | Copy the to-dos on this device to your account? | 将此设备上的待办复制到你的账号？ |
| Its text | {m} to-dos. The originals stay on this device. | 共 {m} 个待办。原待办保留在此设备上。 |
| Window that chooses | Choose What to Copy | 选择要复制的内容 |
| Its text | Copies are placed in your personal space, without history, space settings and finished to-dos. | 副本将放入你的个人空间，不含历史版本、空间设置和已完成的待办。 |
| Its text, pages only | Copies are placed in your personal space, without history and space settings. | 副本将放入你的个人空间，不含历史版本和空间设置。 |
| Its text, to-dos only | Finished to-dos are not copied. | 已完成的待办不会复制。 |
| The same, to-dos only | Copy To-dos to Your Account | 将待办复制到账号 |
| Result, to-dos | {n} to-dos were copied. | 已复制 {n} 个待办。 |
| Not all to-dos copied | {m} to-dos were not copied. | {m} 个待办未复制。 |
| Entry on Me and in the menu, second line, after an interrupted copy | The last copy was interrupted | 上次复制已中断 |
| Row that was chosen then and not sent; under Import | The last copy was interrupted before it was finished. | 上次复制已中断，尚未完成。 |
| Row of a space whose copy was interrupted | The last copy was interrupted. The pages are copied to a new folder. | 上次复制已中断。页面将复制到新文件夹。 |
| The same, to-dos | The last copy was interrupted. To-dos that are in your account already are not copied twice. | 上次复制已中断。账号中已有的待办不会重复复制。 |
| A space copied before is chosen | A space that was copied before is copied again in full, to a new folder. | 曾经复制过的空间会再次完整复制到新文件夹。 |
| No network, to-dos only | You are offline. Connect to the internet to copy the to-dos. | 当前没有网络连接。请连接网络后复制待办。 |
| The device's pages cannot be read | The pages on this device could not be read. Try again. | 无法读取此设备上的页面。请重试。 |
| While copying to-dos | Copying to-dos… | 正在复制待办…… |
| Under both | You can close this window. Keep the app open until copying is complete. | 你可以关闭此窗口。复制完成前请保持应用打开。 |
| Result, title | Copying is complete | 复制已完成 |
| Result, title, something not copied | Not everything was copied | 部分内容未复制 |
| Result, where | The copies are in the folder "{folder}" in your personal space. | 副本位于个人空间的文件夹「{folder}」中。 |
| Heading of what was not copied | Not copied | 未复制的内容 |
| Too many files | "{space}" has more than {n} files and was not copied. | 「{space}」的文件超过 {n} 个，未复制。 |
| Under a space that has no room | The limit for storage or pages has been reached. | 存储空间或页面数量已达上限。 |
| Refused or not sent | "{space}" was not copied. | 「{space}」未复制。 |
| No answer | It is not known whether "{space}" was copied. Look for the folder "{folder}" in your personal space before you copy it again. | 无法确认「{space}」是否已复制。再次复制前，请先在个人空间中查找文件夹「{folder}」。 |
| The first copy arrived after all | An earlier copy of "{space}" has also arrived, in the folder "{folder}". You can delete one of the two. | 「{space}」先前的副本也已到达，位于文件夹「{folder}」中。你可以删除其中一份。 |
| An interrupted copy turned out whole when "Copy to Account" was pressed: nothing is sent | "{space}" was copied earlier. Changes made on this device since then are not in the copy. | 「{space}」此前已复制。此后在此设备上所作的更改不在副本中。 |
| A part of an earlier copy is there too | An earlier, incomplete copy of "{space}" is in the folder "{folder}". You can delete it. | 「{space}」先前未完成的副本位于文件夹「{folder}」中。你可以删除该副本。 |
| Copied, but without the server's report; also in the list | Some attachments in "{space}" may be missing from the copy. Check the copy. | 「{space}」的副本中可能缺少部分附件。请查看副本。 |
| The request arrived twice | The connection was interrupted, and the pages of "{space}" were saved twice in the folder "{folder}". You can delete the duplicates. | 由于连接中断，「{space}」的页面在文件夹「{folder}」中保存了两份。你可以删除重复的页面。 |
| Under a file left out | Not copied from "{space}" | 「{space}」中未复制的项目 |
| Under a page with unsaved text | Text in this page of "{space}" is not saved yet and is not in the copy. Open the page on this device to save it. | 「{space}」中此页面的部分文字尚未保存，副本中不包含这些文字。请在此设备上打开该页面以保存。 |
| Under a to-do | This to-do was not copied. | 此待办未复制。 |
| To-dos failed | The to-dos could not be copied. The to-dos on this device are unchanged. | 未能复制待办。此设备上的待办未作更改。 |
| Settings, Import: heading | Pages on this device | 此设备上的页面 |
| Its text | Copy the pages and to-dos that are only on this device to your account. | 将仅保存在此设备上的页面和待办复制到你的账号。 |
| Leaving during a copy | Leave while copying? / Copying continues the next time you open the app in this account. / Leave, Keep Copying | 复制尚未完成，是否离开？ / 下次在此账号中打开应用时会继续复制。 / 离开，继续复制 |
| Notifications off, under the time and on `/todos` | Notifications are turned off for PetalBook, so reminders do not appear. / Open Settings | PetalBook 的通知已关闭，因此不会显示提醒。/ 打开设置 |
| Android, exact times not allowed, in the same two places | Reminders may arrive up to an hour late. / Allow Exact Times | 提醒可能延迟最多一小时。/ 允许准时提醒 |
| The shell's own: Android's channel; a locked screen that hides contents | Reminders; Reminder | 提醒；提醒 |

`Pause` writes the drafts to their pages before the copy reads them. A page whose text could
not be written is named in the result.

### 6.9 Carrying requests

For the account, the interface runs at one address and the shell answers or
forwards every request it makes:

| | Page address | How |
|---|---|---|
| Desktop | The server's own address | Electron handles that scheme for the window and forwards with `bypassCustomProtocolHandlers` |
| Android | The official https address | `WebViewAssetLoader` with `setDomain` |
| iOS | `petalbook://app` | A scheme handler; Apple allows none for https |

**The carrier has three rules only:**

1. `/api/…` goes to the server.
2. `/device/api/…` goes to the engine. The page chooses by the address, so the
   carrier holds no state and pictures follow the same way. On the desktop it is
   the account's engine (§6.3), and the carrier adds the launch secret; a frame,
   another initiator and a signed-out app are refused as for `/api`.
3. Everything else is a file of the interface.

A phone's local place has rules of its own, and its account place a second address for
the local engine, `/device/local/api/…`: [api.md](../api.md), "A phone without an
account", "Which engine a request reaches".

**Safety, on every platform:**

- **No redirect is followed.** Otherwise a provider's page could appear under
  PetalBook's address with the session and the bridge.
- An answer of `/api` never opens as a page or frame. It is saved as a file
  instead.
- Every place that starts a provider goes through one function, which calls
  `signin.external` (§7.2) in an app.
- A test uses a provider that redirects elsewhere.

**What follows from it:**

- Cookies are unreadable by the page; on iOS the native part holds them. No new
  origin is allowed on the server.
- On iOS, uploads send raw bytes
  ([WebKit bug 197237](https://bugs.webkit.org/show_bug.cgi?id=197237) is open).
- Links built from the page's address use a new `publicUrl` in `GET /api/meta`.
- Public pages open in the browser.
- On Android, `shouldInterceptRequest` gives the shell no body of a request. What the page
  asks of the engine goes over the bridge there (`engine.request`, `web/src/api/engine.ts`).
- The carrier reports how a request failed; what that means is decided in Core
  (§9.6).

## 7. The contract between a shell and the web content

### 7.1 How the web knows it is in a shell

The shell provides, before any page script runs, one global object:
`window.petalbookShell`. In Electron it is exposed by the preload with
`contextBridge.exposeInMainWorld`, as functions that call `ipcRenderer.invoke`
and never hand the page `ipcRenderer` itself; in a native WKWebView or Android
WebView it is a user script over the platform's message channel; in Tauri, an
initialization script over its IPC. The web never imports a framework's
package: it reads only this object, through one module, `web/src/lib/shell.ts`.
Without the object the web is in a browser and behaves exactly as today. The
contract is Core's: the interface below and the lists of calls and events are
in this section, and every shell implements the version of the Core it is built with. A
declaration of it as a file of each Core release is planned (§12).

```ts
interface PetalbookShell {
  bridge: 1                          // the major version of this contract
  platform: 'desktop' | 'ios' | 'android'
  os: 'windows' | 'macos' | 'linux' | 'ios' | 'android'
  version: string                    // the app's version, as `app` of `shell.info`
  place: 'local' | 'account'         // which content this window shows, fixed for the life of the page
  calls: string[]                    // the calls this shell implements
  events: string[]                   // the events it may send
  call(name: string, payload?: object): Promise<unknown>
  on(name: string, handler: (payload: unknown) => void): () => void
}
```

`version` is required. It is 1 to 4 numbers separated by dots, with a pre-release after `-`
or without (`1.4.0`, `1.4.0-beta.2`), at most 32 characters, and there before the page's
first script runs: every request names it, and a server that has a lowest version refuses an
app that does not say its own (§10). Where it is missing or malformed the web asks
`shell.info` and holds its requests to the server until that has answered, for 2 seconds at
the most; after that they go out with `unknown`.

A call that fails rejects with `{code, message}`, where `code` is
`unsupported`, `denied` (the origin or the arguments were refused) or
`failed`. `shell.ts` exposes `inShell()`, `has(name)` and typed wrappers; each
wrapper has the browser's behavior as its fallback, so a caller writes one
line and never tests for the shell itself.

The server should also know, for naming sessions: an app session is made by
`POST /api/app/session` (native-sign-in.md §9.5), which records the client, so no
user-agent sniffing.

### 7.2 Calls and events, version 1

**What is not in use yet.** What a shell can do is always what it lists.

- Planned on both sides, as described: `push.state`, `push.enable`, `notices.keep`, `notices.changed`, `badge.set`, `app.quitting`,
  `app.readyToQuit`, `keyboard.accessory` and `net.changed`.
- The web uses these, and no shell lists them yet: `passkey.get`, `passkey.create`,
  `page.print`, `menu.command`, `engine.restart`, `account.signOut.cancel`,
  `account.signOut.everything`, `account.signOut.leave` and `keyboard.frame`.
- A shell has these, and the web does not call them: `link.openExternal` (a shell sends a link to
  another site to the browser by itself), `nav.changed`, and `copies.list` (the web asks the engine).

Calls (web to shell):

| Name | Payload | Result | Without it (browser, or a shell that lacks it) |
|---|---|---|---|
| `shell.info` | none | `{app, build?, engine?, bridge, os, channel}`: `build` names the build of that version, `channel` is `development`, `test` or `release` | Nothing shown: in Settings, About, no version of the app (and none of the build without `build`) |
| `link.openExternal` | `{url}`: http, https or mailto only | none | `window.open(url, '_blank', 'noopener')` |
| `window.open` | `{path}`: a path of this place | none | `window.open(path, '_blank', 'noopener')` |
| `nav.changed` | `{path, title}` | none | `document.title` only |
| `notify.show` | `{id, title, body, path}` ("Notices", below) | none | In a browser its `Notification`, as `BrowserNotifier` does; in an app nothing |
| `notify.watch` | `{on, unread}` ("Notices", below) | none | Nothing: no notices while no window is open |
| `notices.state` | none | `{state: 'on' \| 'off' \| 'unknown'}` ("Notices", below) | Nothing is said of the system's setting |
| `badge.set` | `{count}` (0 clears) | none | Nothing |
| `theme.set` | `{mode: 'light' \| 'dark' \| 'system'}` | none | Nothing (the page's own theme still applies) |
| `theme.colors` | `{light, dark}`, each `{ground, text, muted, accent, onAccent, bar, chosen, onChosen, danger, onDanger}`: `#rrggbb` (below) | none | Nothing: the shell draws in the default palette |
| `language.set` | `{tag}`: a full tag such as `en-US` or `zh-CN`, sent once at every load | none | Nothing |
| `titlebar.set` | `{height, color, symbolColor}`: CSS px, an integer from 24 to 120; `#rrggbb`, what is behind the controls; `#rrggbb` | none | Nothing: the window keeps a title bar of its own (§7.5) |
| `menu.popup` | `{x, y}`: CSS px in the page | none, when the menu closes | No menu button is shown (§7.5) |
| `downloads.state` | none | `{state, progress}`, as `downloads.changed` sends it (§7.7) | No icon until the first event |
| `downloads.show` | `{x, y, width, height}`: the icon's rectangle, CSS px of the page | none | No icon is shown (§7.7) |
| `update.state`, `update.check`, `update.download` | none | The state of the app's updates (§7.9): `update.check` answers when the look is over, not the download; `update.download` at once | Nothing of updates is shown |
| `update.restart` | none; `denied` when no version is ready or the window is not in front | none; the answer may not arrive | Nothing of updates is shown |
| `update.store` | none | none, once the app's own page in its store is open; rejects when it could not be opened | No button (§10) |
| `places.list` | none | `[{id, kind: 'local' \| 'account', name, used}]` ("Places", below) | One place, this one |
| `places.open` | `{id, path?}` | none | Nothing (the entry is hidden) |
| `reminders.set` | `{items: [{id, at, title, body, path}], ask?: true, asOf?}` ("Reminders", below) | `{notices: 'on' \| 'off' \| 'unasked', exact: bool}` | No reminders: in the local place to-dos have no times |
| `reminders.settings` | `{of: 'notices' \| 'exact'}` | none: the system's page is opened | Nothing |
| `push.state` | none | `{state: 'on' \| 'off' \| 'unasked' \| 'unavailable'}` ("Push", below) | Nothing is offered; notices come while the app runs |
| `push.enable` | none | the same, after asking | Nothing |
| `notices.keep` | `{unread: [id]}` ("Push", below) | none | Nothing |
| `account.signIn` | `{again?}` | `{result: 'ok' \| 'ended' \| 'offline'}`, or `{result: 'refused', code}`: a sign-in is begun, or the one that is open goes on ("Signing in", below) | The page signs in by itself |
| `account.renew` | none | `{result: 'ok' \| 'ended' \| 'offline'}` | The web's sign-in page |
| `account.reauthenticate` | `{provider, tenant?, native?}`: slugs, and `native` as below | As `signin.external` | The page goes to the provider, as today |
| `account.signOut` | none; `{keep}` for a shell that lists `account.signOut.keep` as well | none, once this device holds nothing of the person any more (with `keep: true`: but the window's localStorage, which the page clears itself), without a network too; rejects when that failed | `POST /api/logout` as today |
| `app.readyToQuit` | none | none | Not needed |
| `app.ready` | none, after the first screen (§10) | none | Not needed |
| `app.shown` | none, once: the page has something to show (§7.10) | none | Not needed |
| `unsent.changed` | `{count}` (§6.8) | none | Nothing |
| `signin.finish` | none | `{result: 'done'}`, or `{needs, …}` as the server's `409 signin_unfinished` says it, or `{result: 'failed', code?}` | The web's sign-in ends by itself |
| `signin.external` | `{provider, address?, invite?, link?, native?}` | `{result: 'signedIn' \| 'canceled' \| 'failed', code?}` | The page goes to the provider, as today |
| `passkey.get`, `passkey.create` | The server's options, the content of `publicKey` in the JSON form of WebAuthn | The credential in its JSON form; rejects with `code: 'canceled'` when the person closed the sheet. Used when both are listed | `navigator.credentials` |
| `copies.list`, `copies.set`, `copies.export`, `account.signOut.export`, `account.signOut.cancel`, `account.signOut.everything`, `account.signOut.leave`, `engine.restart`, `engine.request` | server-spaces-offline.md §7 | | Hidden |

Where a payload or a result is only described, slice A1 fixes its form.

**Places** (§6.8). A shell lists `places.list` and `places.open` together, and only once
it can do all that the other place needs: until then nothing of it is seen.

- `places.list` of a phone, and of a desktop that has a server, has two entries, always
  both, whose `id` is their `kind`: `local` and `account`. `used`: for `local`, that the
  local place was opened before; for `account`, that somebody is signed in. `name` is that
  person's name, or `""`: always `""` for `local`. A desktop gives no name, which reads as
  "Your Account".
- A desktop without a server, and one whose shell is older, lists `places.list` alone, with
  the place that is shown; `used` may be missing, which reads as `false`. Without
  `places.open` nothing of another place is shown.
- `places.open` shows that place, at `path` where it is given and else where it was last
  (`/` the first time). `path` is an address of the interface: it starts with `/` and not
  with `//`; anything else, and an `id` that is none, is `denied`. A place that cannot be
  opened is `failed`, or `newer` when a newer version of the app made it, and the page stays. The page has saved what it holds before it
  calls, as before signing out. The answer may not arrive, as the page is closed. Opening
  the place that is shown does nothing. "Sign In" is
  `places.open {id: 'account', path: '/login'}`.
- **On a desktop** a window shows one place, and the other one takes the window it is asked
  from: it is made out of sight, at the same position, size and full screen, and shown once
  it has drawn; only then the window it came from closes. A window gives way when it holds
  no unsent text (none that its page would refuse to close over); the page has saved before
  it asks. One that does hold some stays as it is, and the other place has a window of its
  own. Where a window of the other place is open already, that one comes forward and nothing
  closes, except a sign-in page that holds no text. Other windows are not touched. A sign-in
  that waits for the system's browser ends with the window that asked for it. A place that
  cannot be opened is `failed`, and the window stays as it is. "Your Account" and "Pages on
  This Computer" in the app's menu give the other place a window of its own: the way to have
  both side by side.
- **In a phone's local place** the shell lists no `account.*`, `signin.*`, `passkey.*` or
  `copies.*` call, and sends neither `account.changed`, `copies.changed` nor
  `unsent.changed` (nor takes the call). The web hides by `has()`. `engine.request` is
  listed in both places and goes to the engine of the place; in the account place it also
  takes `PUT /device/local/api/handover/{account}`.

**Notices.** A desktop shows new notifications and to-dos that are due while the app runs,
also with its windows hidden. The page asks for the bell's count as before; when it has
grown and nobody looks at the window, it reads what came and calls `notify.show`.

- `id` 1 to 100 characters. The shell shows each `id` once while it runs, as every window
  finds the same, and none while a window of that place is in front. `title` 1 to 200
  characters, `body` at most 200, `path` an address as for `places.open`. A click brings a
  window of the place forward and leads it to `path` by `nav.open`, which a shell with this
  call lists; without a window it opens one there. What was shown goes at the sign-out.
- **What it says.** A to-do its name and its space's, as a phone's reminder does. Of
  everything else how many came, or, where the person wants details, what the only one is (the preference `pb.notify.details`, off at first;
  for an account its `details`, on at first, once push is built).
- **`notify.watch {on, unread}`** says whether the person wants notices, and what the bell
  counts now. While the app runs with no window of the place (macOS keeps it in the Dock),
  the shell asks for the count once a minute and shows what came: to-dos by name, of the
  rest how many. It stops with `on: false`, a window and the sign-out.
- **The setting** is the person's preference `pb.notify.app`, on unless it is `false`; the
  system's own setting applies as well, and the shell asks for nothing.
- **What the system does with them.** A shell may list `notices.state`, with the event
  `notices.stateChanged`. One that can read the system's own setting answers by it: `on` or
  `off`. One that cannot answers by the last notice it gave to the system: `on`, it was shown;
  `off`, it was not; `unknown`, none was given yet. Its `off` holds until the app comes to the
  front again, where the person may have changed the setting: from then on it answers
  `unknown`, and sends the event, until the next notice has an outcome. Where the switch is,
  the page asks as it appears and each time the app comes to the front, and on `off` says that
  they are turned off in the system's settings; `unknown` looks as `on`. What was said last is
  kept on the device (`pb.notify.system`, not a person's) for the first frame.
- **No to-do comes twice.** A shell that lists `reminders.set` shows the to-dos from that
  list, and the page leaves them out of its notices. A desktop lists no `reminders.set`:
  there they come from the bell, up to a minute after their time.

**Reminders** (§6.8). A phone shows the reminders that the page hands it; the engine fires
nothing. A shell lists `reminders.set` and `reminders.settings` together, with the event
`nav.open`, and in both places, and the page of each calls them.

- **Whose list.** The local place's is read from its engine. The account's is what the
  window keeps of it ([api.md](../api.md), "To-dos", "In an app"): it needs no request, is
  there without a connection, and has the to-dos of every space. The page sends it only
  once it has read all of them, and `[]` when nobody is signed in.
- **`asOf`**, in the account place: the server's time of that list, as the list's answer
  gives it. The shell keeps it with the list, for the server's notices to a phone: what
  changed at or after it the phone may not know. A shell that has no use for it ignores it.
- **One that repeats** is as many items as there are times: the present one has the
  to-do's id, a later one the id, `-` and its minute since 1970 in base 36. They go on
  while it is overdue, as the server's reminders do. Of an account the list is the 100
  soonest of all, so it is complete up to its last item; of the local place each
  to-do has its first, and what is left of the 100 goes to the later ones.
- **`items` is the whole list of the place** and replaces what the shell had of it; `[]`
  clears it. There is no call that adds or removes one, so the two sides cannot drift
  apart, and a call lost to an ended app is made good by the next. The page sends the open
  to-dos that have a time and are not `lost`, from 24 hours ago on, soonest first, at most
  100: after every change, at each start, after a space was renamed or removed, after a page
  was deleted, restored or moved, once a stored draft or a saved page has another title (or
  first line, without one), and on `app.state` either way.
- An item: `id` the to-do's, or that of one of its times (1 to 64 of `A`-`Z`, `a`-`z`, `0`-`9`, `_`, `-`, each once);
  `at` an instant, RFC 3339 with an offset, so another time zone does not move a reminder;
  `title` the to-do's name as the list shows it (1 to 200 characters); `body` the space's
  name or `""` (at most 200); `path` its page, or `/todos`, an address as for
  `places.open`, at most 500 characters. The page cuts longer names. A payload that is not
  so is `denied`, and the list stays as it was.
- `ask: true` only right after the person set a time. The app has one question about
  notices, for these and for those the server sends to a phone, and asks it here or after the first sign-in
  ("Push", below): where the system's question about notices was never answered, the shell asks it and answers
  afterwards. `notices` says how it stands; `exact`, whether reminders come at the minute
  (always `true` on iOS, and on an Android that needs no permission for it). Calls are
  taken in the order they come.
- `reminders.settings` opens the system's page: `notices`, the app's notifications;
  `exact`, Android's "Alarms & reminders". The page learns what was chosen from its next
  `reminders.set`.
- **The shell keeps the list of each place** in a file of its own, outside the backup and
  outside the folder of the pages, and schedules from both, so the reminders of one place
  come while the other is shown. The same title at the same minute in both is one notice.
  It remembers the `id` and `at` of what it posted and posts none twice. A notice whose
  to-do is no longer in the list is taken away. `account.signOut` clears the account's
  list; nothing of an account clears the local one.
- A notice is shown with the app in front too. It says the to-do's name and its space's,
  also on a locked screen, unless the person's phone hides details there: then it says only
  "To-do reminder" (待办提醒). Android: private visibility, with a public version that says this;
  iOS: a category whose placeholder for hidden previews is the same ("Push", below). An organization has no
  setting for it, and the server's notices to a phone do the same.
- **iOS** schedules the 60 soonest that are still to come, by the calendar in UTC.
- **Android** sets one alarm, for the next due; what is due then is all posted and the next
  one set. Exact with the permission, else both a window of 10 minutes and an inexact
  alarm that runs in Doze, whichever comes first cancelling the other. Set again after a
  restart, an app update, a changed clock and a granted permission; one missed while the
  phone was off is posted at the next start.
- **A tap** opens the place of the to-do at its `path`. Where that place's page is up and
  has sent `app.shown`, the shell sends it `nav.open {path}`; otherwise, also at a cold
  start or from the other place, it loads the place at `path`. So a page listens to
  `nav.open` before it says `app.shown`.

**Push** ([api.md](../api.md), "Push"). The server's notices to a phone whose app is closed. Planned: no
shell lists these yet. A shell lists `push.state` and `push.enable` together, with `notices.keep`, `notices.changed` and
`nav.open`, in the account place only. The page never sees an address or a key.

- **On by default.** After the first sign-in on a device the app asks the system's question about notices once, by
  itself, where it was never answered; the page asks for nothing then. Closed or refused, it is not asked again:
  `push.enable` and the system's settings remain. What the page hands the shell is on unless the person switched it off
  (`notify.watch {on}`, `reminders.set` with the list). A desktop asks nothing.
- **The app registers itself** with `PUT /api/app/push`: after the sign-in when the system allows notices, at each start, and
  when the address, its keys or what `reminders.set` handed it changed. It makes the keys at the sign-in and destroys them
  at the sign-out, where it also gives up its address with the system, so that it is quiet at once without a connection too.
- **`push.state`**: `on`, the system allows notices and the server has the address, or will at the next
  connection; `off`, the person refused them or turned them off; `unasked`, the question was never answered; `unavailable`, the device has
  no Google services, or the server no key for its service. With `unavailable` nothing is asked for push; reminders go on as they are.
- **`push.enable`** only after the person pressed a button that says so. It asks the system's question where it was never
  answered, and registers. It is the same question as that of `reminders.set {ask}`: a permission given there
  registers for push too. The first question asks for everything the app will ever show (on iOS alerts, sounds and the badge), as a later one is not shown.
- **`notices.keep {unread}`**: the ids of all that is unread, as `GET /api/notifications?unread=1&limit=100` lists them; the page asks for it when it
  starts or comes back to the front, and after something was read. The app takes away each pushed notice that is not among them and was shown more than a minute ago
  (one that came while the page was asking is not known to it yet); one without an id goes when the list is empty. Reminders of the phone itself are not touched.
- **With the app in front** no notice is shown for a push; the page is told by `notices.changed`.
- **A tap** leads to `/notifications/{n}`, as `nav.open` or the start, by the rules of a reminder's tap; without `n` to `/notifications`.
- **No to-do comes twice.** The server pushes only what the phone cannot know of, by `asOf` and `until` ([api.md](../api.md), "Push"). `asOf` is handed on with
  each `reminders.set`, and the app works out `until`. After a change of a to-do was answered the page reads the list again and hands it over anew.
- **`reminders` turned off** by the person: the page sends `reminders.set` with `[]`.

**What a locked screen shows.** The app gives the system both: who and what, and the sentence of the group for where contents are hidden. One rule for
reminders and pushed notices; which one is shown is the system's to say.

- **iPhone and iPad.** The setting is the person's: Settings, Notifications, Show Previews: Always, When
  Unlocked or Never, for all apps or for this one. With When Unlocked the sentence stands there until the phone recognizes its owner, and
  then the details. The app registers one category for each group (`shares`, `reminders`, `account`, `announcements`, `results`), with the
  sentence as `hiddenPreviewsBodyPlaceholder`; a scheduled reminder has the category `reminders`. The details are put in by a notification service
  extension, which reads the device's keys from a keychain group that the app shares with it alone. That group holds these keys only, never the credential.
- **Android.** Every channel is made with `lockscreenVisibility = VISIBILITY_PRIVATE`, and every notice has
  `VISIBILITY_PRIVATE` with a public version that says the sentence. The visibility of the notice alone is not enough: Android shows
  contents on a locked screen unless the person or the channel says otherwise. A channel keeps what it was made with, so each has to be right
  in the first release. The person can change it for a channel in the system's settings. The channels are the groups.
- **Browsers** have no second text for a notice. The system decides, by its settings for the browser or the site.

Events (shell to web):

| Name | Payload | When |
|---|---|---|
| `nav.open` | `{path}` | A deep link, a notice clicked, a menu item that opens a page |
| `notices.changed` | none | A pushed notice arrived while the page is up: the web reads the bell again |
| `notices.stateChanged` | `{state}`, as `notices.state` answers | It changed |
| `menu.command` | `{id}`: `preferences`; later `newPage`, `search`, `quickCapture` | A menu item or its shortcut. `preferences` opens the settings, as the item "Settings" ("Settings…" on a Mac) with Command or Ctrl and the comma; nothing happens while they are open. A page that can open them listens to this event, and one that cannot (the sign-in page) does not: the desktop's item is off while nobody listens |
| `app.quitting` | none | Before quit or update; the web saves what is pending, then calls `app.readyToQuit` |
| `downloads.changed` | `{state: 'none' \| 'idle' \| 'active' \| 'paused' \| 'attention' \| 'done', progress: 0..1 or null}` | What the download icon shows changed (§7.7) |
| `update.changed` | The state of the app's updates (§7.9) | It changed; sent to every window |
| `app.focus` | `{focused}` | The window gained or lost focus (the web refetches as on `visibilitychange`) |
| `account.changed` | `{user}`: the id, or `null` for nobody | After sign-in, when the device's sign-in ended, after sign-out |
| `app.state` | `{active}` | The app came to the front or left it (the web refetches when it comes) |
| `net.changed` | `{online}` | The system's network changed: a hint, never proof (§9.6) |
| `copies.changed` | `{space, state}`, or `{}` | A copy's state changed, or the engine is there again or stays stopped (server-spaces-offline.md §7) |

**Signing in.** The page draws the sign-in and every step of it; the shell holds the
credentials and opens the system's sheet. The routes are in docs/api.md, "The sign-in of
an app". A shell that lists `signin.finish` does all of this:

- **The page never sees a credential**, and the shell refuses every request of the page to
  `/api/app/` and `/oauth/`. An answer of a call has only the members named here.
- `account.signIn` comes before each request that makes a session (a password, a code, a
  passkey, an invitation, a registration), also while somebody is signed in: an invitation can be
  accepted there as another person. The shell begins an attempt (`POST /api/app/signin`, without
  the access token), or keeps the open one, and from then on adds `PetalBook-Signin` to
  the page's requests to `/api`. After `409 signin_expired`, on any route, the page calls it once more with
  `again: true`, which begins a new attempt, and repeats the request. When the server refuses the attempt
  (`403 app_refused`) it answers `refused` with the server's code: the page says so, stays where it is and
  sends nothing. Attempts are in the server's memory, so after a restart it knows none of them.
- `signin.external` is for a provider. The shell begins an attempt if none is open, opens the
  sheet, checks `state`, sends the code, and puts the session it gets into the cookies of the
  page; only then it answers `signedIn`. `link` is the ticket of a link: that attempt is begun
  with the access token and gives no session. `canceled` is a sheet the person closed, and the
  page shows no message; `failed` has the server's code. A new call ends the one before, which
  answers `canceled`. The shell answers `failed` when the sheet did not open within 5 seconds,
  and `failed` with `expired` after 10 minutes.
- `native: "apple"` is the page's copy of the provider's `native` (api.md), and the page decides
  nothing by it. A shell for iOS that gets it shows Apple's own sheet instead of the web's, and
  sends the answer to `POST /api/app/signin/apple`; the answers to the page are the same. A shell
  that does not know the member shows the web sheet. `account.reauthenticate` with `tenant` never
  has it.
- The page shows where it goes for 1.2 seconds before it makes the call, with Cancel. Cancel after
  that only takes the page back: a sign-in that is completed in the sheet all the same counts.
- `signin.finish` follows when the page is in a session with `"client": "signin"`. The shell
  asks `finish`, stores the tokens, makes the page's session (`POST /api/app/session`) and
  replaces the cookie before it answers `done`. On `needs` the page shows that step and calls again.
- `account.renew` follows a `401`, one call for all requests that wait for it. The shell refreshes
  if it has to, makes a new session and replaces the cookie. `ended`: the device's sign-in is over, or
  nobody is signed in yet, and the page goes to the sign-in. `offline`, and anything else: nothing is signed out, and the
  page goes on as without a connection. The shell also renews on its own before the 24 hours are over,
  because pictures and event streams do not go through this.
- When somebody else was signed in, their device stays signed in until `finish` succeeds. The
  shell then ends it as `account.signOut` does. Until then `account.renew` answers `ended`, and
  the shell does not replace the cookie by itself, once a session of the new sign-in is in the page.
- `account.reauthenticate` with `tenant` proves the organization's single sign-on, without it
  the same person signs in again, up to and with `finish` and a new session. The page repeats what it was
  asked to verify for.
- Before `account.signOut` the page has asked what is to become of texts that were not sent, so the
  shell asks nothing itself. `keep: true` says that some stay on this device, of this person or of another who
  signed in here before: the shell then leaves the window's localStorage as it is, for their next sign-in
  here, and clears its cookies, caches and databases itself: the last answers of the server (§9.5) are there, and an app
  that ends before the page has emptied `pb.signedIn` would show them at its next start.
- **The page clears the localStorage itself**, in a browser as well (`web/src/lib/leftBehind.ts`), so no shell needs a
  filter. After a sign-out only this stays: the text that no server has (the first list below), whoever typed it, the
  answers that are asked once (the second), and what is the device's and not a person's (language, colors, widths,
  which panels are open). Copies of texts the server has, names of places, what was seen and preferences that were not sent go.
  - Nothing goes before the sign-out is certain. That it was begun is noted first (`pb.signing-out`), and the note stays
    until somebody signs in. When the app ends in between, the next start clears the rest once nobody is signed in,
    and so does every other window that learns of it. If the person is still signed in, nothing goes.
    Where no answer came to a sign-out, or a 502, 503 or 504, the page asks at once whether they are.
  - Which text the person deleted at a sign-out stays noted for 30 days (`pb.letgo.`: ids and digests, no text), or a
    window that still shows it would write it once more.
  - A session that ended by itself clears nothing, until somebody else signs in (`pb.last-in` names who was in last;
    a sign-out removes it).
- A shell that empties localStorage itself keeps the text that no server has, see below.
  A shell in which several accounts share one storage has to list `account.signOut.keep`. One that does not
  gets no payload and takes everything away; the page then does not offer to keep
  them, and calls only once nothing is left or the person chose to delete.
- **Text that no server has** is under these keys of the window's localStorage. The page keeps exactly
  these, and so does a shell that takes the rest away itself when it is told `keep: true`. A new key is added here, in
  `leftBehind.ts` and in such shells together (`web/src/lib/textKeys.test.ts` compares this list with the code, and
  has every other key named as the device's or the person's):

| Key | What |
| --- | --- |
| `pb.draft*` | Of a page: `pb.draft.`, and with a number for a later format (`pb.draft2.`). Not when it is JSON with a text in `confirmed`: then the server has it |
| `pb.source.` | Source text of a page whose header does not read, and that put aside (`pb.source.old.`) |
| `pb.capture.` | A quick note |
| `pb.note-sent.` | What a quick note went out with, when no answer came: without it the note can become two pages |
| `pb.template-draft.` | A template that met a newer version |
| `pb.todo-out.` | What was done to to-dos and not sent |
| `pb.shared.` | Of what another app shared (§7.11): what was changed in an item, and how far its saving is |

- **Answers that are asked once** stay as well, of everybody who signed in here (§6.8). They hold a
  person's id and a mark. A shell that takes the rest away itself keeps the keys that begin so:

  - `pb.keep-asked.`: whether they were asked to keep their personal space here
  - `pb.onboarding.`: whether they did or skipped the introduction
  - `pb.push.off.`: that they turned notifications off for this browser; without it they are on wherever the browser
    allows them
  - `pb.push.asked.`: that the browser's question about notifications was put to them, at their first press on the
    bell or in the settings

- `account.signOut` ends the device (`POST /oauth/revoke`) and removes the cookies. Without a network
  it signs out all the same: the refresh token is kept, marked for revocation and used for nothing
  else, until the server has heard of it (`native-sign-in.md` §12.6). While the page is in
  a sign-in that is not finished it ends that alone, and a device that was signed in before stays so.
  `keep` holds then too; a shell that does not list it is not called while texts are there.
- A desktop shell without a sign-in of its own (no `account.signIn`) lists `account.signOut` and `account.signOut.keep` in
  the account's windows. What it ends is the page's session: it removes the cookies, answers without waiting for the
  server, and sends `POST /api/logout` with the old session once there is a connection. The page does not send it.
  When the shell can neither note that session on the disk nor tell the server, it rejects, and the person stays signed in. The
  account's other windows see `pb.signedIn` emptied and go to the sign-in page, also when the session cannot be asked for.
- A page that uses the engine adds `changes: 'send' | 'export' | 'discard'` (and `'leave'`, below) to the payload, for the
  spaces kept there, which go with the sign-out (server-spaces-offline.md §7).
- **`everything: true`** comes beside `changes: 'discard'`, to a shell that lists `account.signOut.everything`: the
  person was told that nothing can be shown, and has all of it deleted. The shell gives it to its engine as
  `how: "everything"` (docs/api.md, "The engine of an account"), which then deletes an account whose database is
  damaged too. It is for this one call: the shell never notes it on the disk. A sign-out that goes on at the next
  start, and every try the shell makes by itself, is `discard`, which has no exception.
- A rejection has a `code`. `unsent`: there is something that was not sent, or that is not what the person was shown
  before they had it deleted. Nothing was deleted, and the page asks what becomes of it, with the list of now, as often
  as that is the answer. So the shell passes this word on also after `discard`, and leaves the person signed in.
  `canceled` (the person closed the window that saves the files) is a cancellation: the page says nothing, the person
  stays signed in, and the question is there again. `failed`, in an app that keeps spaces (its engine may be broken):
  the page asks whether to delete what is on this device and sign out all the same, or to stay signed in, and only that
  answer calls again, with `changes: 'discard'` and `everything`. It asks the same after `unsent` when the person has
  said "delete" and the engine answers nothing. Then every unsent text of this person is deleted, also one they had
  said is to stay, so `keep` is true only for the texts of somebody else. A first failure deletes nothing. When that call fails too, the page says
  that signing out failed.
- `newer`: a newer version of the app made what is on this device (§6.8, "Files of another version of the app"). Nothing
  was deleted. The page says to update the app, and never calls with `everything` after it. **`changes: 'leave'`** is for
  a shell that lists `account.signOut.leave`: it ends the sign-in as always and leaves the engine's folder of the account
  as it is, without asking the engine. Whoever signs in with that account after the update has it again. Until then
  Settings, Storage lists it for others as "Content left by other accounts". To another shell the page offers only to stay
  signed in. A sign-out that a shell noted and that gets `newer` at the next start is not tried again: the note goes, the
  folder stays.

Mobile only (a desktop shell does not list them; the web does not depend on
them on desktop):

| Name | Kind | Payload | Why |
|---|---|---|---|
| `keyboard.frame` | event | `{bottom, duration}` | Where `visualViewport` is not reliable inside a native webview; the keyboard shell uses it when present |
| `keyboard` | event | `{height, duration, curve, began?}` (§7.8), as the system announces that the keyboard comes, goes or changes its height, before it moves | The page moves with the keyboard, and is told before `visualViewport` says anything. A shell that lists it needs no `keyboard.frame` |
| `keyboard.hardware` | event | `{present}`: a boolean, once to a page that starts to listen and on every change (§7.8) | With a keyboard on the desk none comes on the screen, and nothing else says so: the bar with the tools of a page comes at once then, and not after 4 s |
| `nav.bar` | call | `{active, visible, unread, canCreate, room?, updateReady?}` (§7.6) | The shell draws the bar at the bottom of a phone; the web draws none where this is listed. On a document page `visible` is false for a bar at the bottom |
| `menu.choose` | call | `{entry, choices: [{id, label, detail, icon: {ios, android}, disabled}]}`; answers `{id}`, null when it was closed without a choice (§7.6) | The system's own menu at that entry of the shell's bar, in the order given; `icon` is an SF Symbol and a Material Symbol, and one the app does not have is left out. Asked again while it is open, the first is answered null. Not listed: the web draws the menu |
| `nav.select` | event | `{id}`: an entry of the bar, on every press, also of the entry that is on (§7.6) | The web goes where its own bar would go |
| `statusbar.share` | call | `{on}` | The page takes the whole window, under the system's status too, and keeps its own contents clear of it (§7.8) |
| `insets` | event | `{top, right, bottom, left, row?, controls?, corner?, bar?}`, in CSS pixels, again on every change and once to a page that starts to listen; `row` is `{top, height, right}`, `controls` is `{top, height, left, right}` (§7.8) | What the page keeps clear at its edges, in place of `env(safe-area-inset-*)`. `bottom` is all that the shell covers at the bottom of the page, its own bar included; 0 while the keyboard is up |
| `nav.layers` | call | `{open}`: a boolean; at load and on every change (§7.6) | While `open` is true the shell goes back itself, with its own gesture in place of the web view's |
| `nav.back` | event | `{n, began?}`: a number of its own, and when the finger came down, in milliseconds since 1970; once for each completed gesture (§7.6) | The web closes the topmost layer. For a shell that lists `nav.back.state` it goes back a page when no layer is open |
| `nav.backing` | event | `{phase: 'begin' \| 'move' \| 'cancel', progress, edge: 'left' \| 'right'}`; `progress` from 0 to 1 (§7.6) | The gesture itself: the topmost layer goes with the finger |
| `nav.back.state` | call | `{does: 'none' \| 'web' \| 'shell', asks}`; at load and on every change (§7.6) | For a shell that goes back from page to page with its own gesture too: what back would do now, and whether a question comes first |
| `nav.page` | call | `{key, index, scroll, scope, private?, first?, how?, began?}`; on every other entry and when its scroll has come to rest (§7.6) | Which entry of the history is on the screen, how far it is scrolled, and whose it is, for a shell that keeps pictures of pages |
| `nav.back.done` | call | `{result: 'arrived' \| 'stayed' \| 'asking', n}`; once for each `nav.back` that had a number (§7.6) | What became of that `nav.back` |
| `nav.back.gone` | event | `{n}`: of the `nav.back` whose picture, or the plain ground in place of one, is off the page (§7.6) | The page scrolls and moves by itself again at once |
| `keyboard.accessory` | call | `{hidden: true}` | iOS: hide the system's input accessory bar over our own bar |
| `page.print` | call | none | Prints the page shown, through the system's print dialog, where it can also be saved as a PDF; ends when the dialog is open. `window.print` does nothing in a phone app's web view, so the web offers printing in an app on iOS or Android only where this is listed. **To be made by the apps**: none lists it yet. A desktop's window prints with `window.print`, as a browser does |
| `app.state` | event | `{active}` | Foreground and background; the web refetches when active |

App lock and biometrics have no call at all: the shell covers the window and
unlocks it; the web neither knows nor can bypass it.

**The colors of the palette.** The palette is chosen in Settings for this device,
and what an app draws itself is in it too. `theme.colors` is sent at every load and as
soon as another palette is chosen, always with both forms: the shell takes the
one that `theme.set` (or, for `system`, the system) says, and goes over from one
to the other by itself.

| Color | What it is for |
|---|---|
| `ground`, `text`, `muted` | the page's ground (behind the page, the strip at the top; not the start screen, which has the brand's color, §7.10), text on it, and quieter text and icons, also those of the bar |
| `accent`, `onAccent` | the petal color: a spinner, a link, a button that is filled; and what is written on it |
| `bar`, `chosen`, `onChosen` | the bar at the bottom where the shell draws its ground, the capsule of the entry that is open, and its icon and name; a bar of the system's own material takes only `accent` for the entry that is open |
| `danger`, `onDanger` | a count |

The colors are written in lower case. The shell begins to change its own as soon
as the call arrives, over 200 ms with `ease-out` like the page (at once with
reduced motion; a frame or two beside the page is fine), keeps the last ones and starts with them. Before the first call
ever it has the default palette's.

### 7.3 Rules for the bridge

- **Only these origins may call it**: the local place's own (§6.4), the server's
  and, on iOS, `petalbook://app`; only in the top frame, and only for pages the
  shell served from the device. The main process checks every
  call's sender (`event.senderFrame`: the top frame of a window it made, with
  an allowed origin) and refuses anything else as `denied`, whatever else is
  configured. The preload is not run in subframes, which is Electron's default
  and stays so.
- **Nothing in it reads or writes files, starts programs, or returns secrets.**
  `link.openExternal` accepts only http, https and mailto, and the shell shows
  links to other hosts in the system browser, so the worst a hostile page can
  do through it is open a web page or show a notice.
- **Payloads are checked by the shell** (types, lengths, a path must start with
  `/` and not `//`), as the server checks request bodies.

### 7.4 Versions of the contract

- `bridge` is a major version. A call is never changed in place: a new shape is
  a new name (`notify.show2`). From version 1 on, the old name stays while any
  supported shell may lack the new one (§10).
- Adding a call or an event does not change `bridge`; the web finds it in
  `calls` and `events`.
- `bridge` changes only when the envelope itself changes (how `call` and `on`
  work). From version 1 on, the interface then keeps both majors until the minimum
  client version (§10) has passed every shell of the old one.
- An interface names the oldest shell it works with. A shell never loads one that
  needs more than it has.

### 7.5 The title bar

A window has no title bar of its own: one row at the top of the page takes its
place, and the system draws its window controls over that row. The shell lists
`titlebar.set` exactly for such a window, and the web changes nothing without
it. In Electron this is `titleBarStyle: 'hidden'` with `titleBarOverlay`.

**Where the controls are.** The web reads the area they leave free, from
`env(titlebar-area-x)` and `env(titlebar-area-width)` in the stylesheet and
`navigator.windowControlsOverlay` in the script (again at every `resize`: on
Windows `geometrychange` may come before the page has its new width), and never
from the name of the system: macOS has them at the left, Windows at the right, Linux at either side
or both, as the person set it. A side with no controls, and an empty area (full
screen on some systems), leaves nothing free at that side. Where the area stays
reduced in full screen (Windows), the room stays. While the window is pulled the area
is wrong for a moment at every step: macOS first says its buttons stand where they usually
do, and a moment later where they really are. So the script holds the room (`--held-l`,
`--held-r`): another one counts once it has stayed for 120 ms of drawn pictures, and at once only when the
whole area or the controls at the left come or go, or the zoom changes. When the controls at the left go or
come, what stood beside them moves to its new place with the app's own motion
(`lib/titleBarShift`): not on the first paint, not on a change of size, not for
less motion. The web learns of it from the area alone, so the motion begins when
the area changes. macOS holds the page for about half a second while it takes the
window there or back, so the motion goes by the pictures that were drawn and not by
the clock. As the controls come back, the room they had before is used until the area
has said another one for as long.

**The row.** The window's top 52 px, or 56 where a finger is the main pointer
(`--top-row`), belong to one row, and only these reach it:
the docked sidebar's head, the top bar, the notice at the top, or, on a page
with none of them (sign-in, errors, loading), a bare strip
in the page's own color, which what scrolls goes under. In the administration
its own sidebar's head and the trail beside it are the row, on a narrow window
its header. Everything that floats (the phone's drawer, sheets,
the peek over the page, settings on a narrow window) starts below it, and a
centered dialog keeps clear of it, so no close button is under the controls.

Each row clears only the controls over its own part. The sidebar's head clears
the left while the sidebar is open beside the page; the top bar clears the right,
and the left by what of the controls reaches past the sidebar. A side panel
docked beside the page sits under the top bar and clears nothing. The notice at
the top (motion.md) is that row while there is one: as tall, across the whole
window, clear of the controls at both sides, and what drags the window; the rows
under it clear nothing and do not drag. It counts while it is drawn.

**The window's buttons.** The menu (where the shell has one), the sidebar's
button, Back and Forward, in this order and of one size. A desktop window has no
Back and Forward of its own; each is off when the history has nothing on its side
(the Navigation API), and its tooltip names the shortcut, which the shell's menu
has: `⌘[` and `⌘]` on macOS, `Alt+←` and `Alt+→` elsewhere. A browser shows
neither: its own are enough. Under a finger there may be none in sight, so from
768 px a browser or a shell without this row, on a screen that is mainly
touched, has one Back after the sidebar's button on a page that can go back,
never on home, nor in the administration, which has a frame and a way back of
its own. A window with this row has its group and no second Back, also
under 768 px, where its sidebar's button stays on every page.

- With controls at the left all of them follow the controls as one group: in the
  sidebar's head while the sidebar is open, else at the start of the top bar, at
  the same place in the window, so that nothing moves as the sidebar opens and
  closes. The space switcher is on the next line, as far from the buttons as the
  lines below are from each other.
- With controls at the right, or none, the sidebar's head stays one line (the
  menu, the switcher, the sidebar's button), and Back and Forward start the top
  bar. While the sidebar is closed the whole group does.

- The administration has the same row with the menu, Back and Forward; its
  sidebar folds from its foot. With controls at the left the buttons stay at
  their place while it folds, and the trail then starts at the window's edge,
  above the narrow sidebar. On a narrow window the button of its sections stands
  where the sidebar's button does. Under the notice, Back and Forward start the
  trail.
- The sidebar's head is as tall as the top bar, under the notice and in a browser
  too, so that what is in both stands level.

In the top bar the names of the trail give way last: a short one is shown whole
even when the bar has nothing left to fold, as the room to grab gives way to it.

**Dragging.** The row drags the window. Every control in it does not, nor does a
popup over it; while a menu or a list is open nothing drags, so that a press on
the row closes it. Text in the row is not selected. The top bar keeps 80 px free
of controls to take the window by: it folds for them as it does for a button,
and gives them up only on its last step, where nothing is left to fold, to a
trail of up to 128 px (192 px where all of it is shown); after them the title gives way, so that no button comes
under the controls. For the row
to have what it needs, a window is at least 600 px wide, and wider when the page
is zoomed in: at least 380 CSS px stay free of the controls, as far as the screen
has them.

What drags is set only on a row, and what does not only on a control in a row
and on popups, each by name. The property is inherited, an element with
`no-drag` cuts its whole box out even where its scroller hides it, and an
explicit `none` counts as `no-drag`: a rule that reaches the page's content makes
holes in the row above it.

**Height.** `titlebar.set` sends 51 CSS px, or 55: the bar is one more with its
line, which so runs on under the controls. The controls keep their own size when the page
is zoomed, so the shell multiplies the height by the window's zoom factor, and
the web calls again after a zoom. The call applies to the calling window.

**Colors.** The web sends the color behind the controls (the page's ground, or a
colored row's) and the color of the controls' symbols, again when the theme, the
palette or such a row changes. The symbols are muted while the window is not the
one in use (`app.focus`, or the page's own focus where the shell does not send
it). A shell that draws a ground behind the controls draws it transparent, so
that the row shows through. `theme.set` tells the shell the chosen mode, for
what it draws itself.

**The menu.** Where the system shows no menu bar (Windows, Linux) the shell lists
`menu.popup` and the web puts one menu button at the start of the row (after the
controls, where they are at the left), the notice's row included; a press of Alt alone opens it too. The shell owns the
menu and opens it at the given point (times the zoom factor), and the call
answers when it closes. The call is `denied` for a window that is not in front,
and while the window's menu is open. macOS keeps its menu bar, and its shell does
not list the call.

### 7.6 The bar at the bottom of a phone

Under 768 px there is one bar at the bottom, in a phone's browser as in the apps:
**Home, Search, New, Activity, Me**, in this order. New offers a page or a quick note.
In an app the shell draws it natively; in a browser the web draws it
(`web/src/components/layout/BottomBar.tsx`). There is never more than one.

- **One description.** `web/src/lib/navEntries.json` has the entries: id, icon on
  each platform, and label in each language. The web and the shells read this
  file; none of them keeps a list of its own.
- **What the web tells the shell**, with `nav.bar`, at the start and on every
  change:
  - `active`: the id of the entry that the page belongs to; `search` while the search is open.
  - `visible`: whether the bar is on the screen. False on the pages around the app
    (sign-in, consent, print), under a dialog or a sheet, while the keyboard is
    up, and from 768 px. With the bar at the bottom it is false on a document page,
    reading or editing, and in the settings too; at the side it stays true there.
    The search does not change it, nor does the keyboard while the search is open
    over a bar at the bottom: the bar holds still, and the keyboard lies over it.
    The shell keeps its bar hidden until the first `nav.bar`.
  - `unread`: the count on Activity; 0 shows none, and from 100 it reads
    "99+".
  - `canCreate`: whether something can be made here. The shell dims New
    when it is false and still sends the press: the web then says why.
  - `room` (optional): whether the page keeps the bar's height free. It is false
    on a document page, also with a dialog or the settings over it, and from
    768 px; it stays true on another page while a dialog only hides the bar.
  - `updateReady` (optional): a new version of the app is ready and was not put
    off (§7.9). The shell shows a small dot on "Me", as the web's own bar does;
    one that does not know the field shows none.
- **What the shell tells the web**: `nav.select` for every press, and `insets` with
  the height of its bar in `bottom`. Pages, notices and floating bars end above it.
  A bar that floats counts from the window's edge to 8 px above it. What scrolls
  behind it fades into the ground there; the shell draws that with its bar, and
  only the bar itself takes a press.
- **Where the bar is** is the shell's: `bar` in `insets` is `side` where the
  entries stand in a strip beside the page (a folded phone whose clock and camera
  take that strip anyway), else `bottom`, which is also what a shell that does not
  send it has. Hiding a bar at the side would give the page no room, so it stays
  in a document and in the settings, however deep. A dialog, a sheet or a menu that covers the page still hides it,
  also over the settings. The rule is the web's alone:
  when `bar` changes, the web works out `visible` again and sends it. The shell
  tells nothing else apart.
- **A document page**, reading or editing, has no bar at the bottom: Search, New page and
  Quick note are in the page's "…" menu there, right after "Go to folder". The last two are dimmed, with
  the reason, where nothing can be written. (With a bar at the side they are in that,
  and not in the menu.) The shell hides its own when `visible` is false there, and
  sends `insets` without its height when `room` is false. While only `visible` is
  false it keeps the height, so that the page behind a dialog holds still.
  When `room` is true again the web takes the height the bar had at once, so that a page
  left at its end stands there from its first frame; the next `insets` counts, and
  without one within a second the last ones do.
- **The top left of a document** is one Back, in a browser as in the apps: to the
  page before in the app, else to the page's folder, at the top level to the
  space's home; an open dialog, search or history view closes first. There is no
  sidebar button and no path; "Go to folder" is the first item of the page's "…"
  menu. The page's name is beside Back, on a touch screen in a capsule of its own,
  once the big title has scrolled out of view. **A folder** has the same, with its
  name over the list, and Back leads to the folder above where nothing is before it;
  the bar at the bottom stays.
  To-dos and Drop have the same Back beside the sidebar's button. **Every list**
  has its big title over the page and its name in the capsule at the left once
  that has scrolled away. Nothing stands in the middle of the bar.
- **A space's home**, on a window narrower than 768 px, has a capsule at the start
  of its bar, there at any scroll: the space's own icon (a plain book where it has none
  or the picture cannot be loaded), its name and, where there is something to switch
  to, a chevron; a tap opens the sidebar's space menu under it. It stands as far
  from the side as the buttons at the end of the bar, and takes the place of the
  sidebar's button in a browser (home has every place the drawer lists). A space
  switched off or being restored has it too. A space chosen there opens at its home,
  as a move between places at one level, and its capsule takes the focus.
- **What a press does** is the web's part, the same in both: another entry comes back
  to where the person was in it, with its scroll; the entry that is on goes to its
  first page, and from there to the top. A document is not a place that is come
  back to: an entry leads to the last page in it that had the bar. Beside the
  settings, New and Search bring back the page under them first. Beside the search,
  Search does nothing, the entry of the page under it closes the search, and any
  other leaves both.
- **What New offers** is drawn by the web, over a shell's own bar too (`NewMenu.tsx`), so that
  one list says what can be made: a page, in the folder that is open or else at the top of the
  space, and a quick note. It stands 10 px from the middle of the bar, where New is, and takes
  the corners of the system. The bar stays (`visible` is true); New pressed again closes it, and
  any other entry closes it and leads on. The shell only sends `nav.select`.
  **A shell that lists `menu.choose` shows the system's own menu instead**, as the apps for iOS and
  Android do: beside a real bar an imitation looks foreign, and a page cannot draw iOS's glass. The
  web still says what is in it, after the same `nav.select`: an option that is added later needs no
  new app. The menu stands at the entry, and is closed as the system closes its menus. Where the
  call fails, the web draws its own, that time only: the next press asks the shell again.
- **The words of the shell** (the bar's, its menus' and its own pages') are in the language of
  `language.set`, which can differ from the system's. It is kept for the next start; before the
  first one, or for a language the shell has no words in, the system's order of languages decides.
- **Shell without `nav.bar`**: the web draws its own bar.
- **Back with a layer open** (a dialog, a sheet, a menu, a popover, the search,
  the version history). In a browser, and in a shell that does not list both
  `nav.layers` and `nav.back` (Android goes back through the web view's history),
  each layer under 768 px, or on a touch screen, is a step of the history, and
  the system's back closes the topmost. In a shell that lists both the shell goes
  back itself, and there a layer is no step of the history. The web view's
  gesture skips entries made without a touch, such as a search opened from the
  bar the shell draws, and shows the page it goes to while the finger moves.
  - `nav.layers {open}` is sent once at load, then on every change. `open` is true
    while there is a layer that `nav.back` would close; a menu that gives way to
    the dialog it opens is no change. A new document counts as not told, so the
    shell starts each one, also after its process ended, as with `open` false.
  - While `open` is true the shell turns the web view's back gesture off and uses
    its own gesture from the edge, the one on the side the system's reading
    direction goes back from. There is no forward gesture then. While `open` is
    false, or before the first call, the web view's gesture works as always.
  - A completed gesture sends `nav.back` once; one that is given up sends nothing.
    The web closes the topmost layer. A layer that refuses (it is submitting, or
    asks first) stays, and the page does not move.
  - **One gesture, one effect.** `began` is when the finger came down. The touch
    that begins the gesture may itself close a layer (a press beside a menu): the
    web ignores a `nav.back` when a layer closed at or after `began`. Without
    `began` (a screen reader's gesture, a key), or with one later than the web's
    own clock, the topmost layer is closed.
  - The width does not matter on a touch screen: a tablet and a phone on its side
    are as a phone upright. In a window from 768 px with a mouse a layer has never
    been a step, and `open` stays false, except for a shell that lists
    `nav.back.state`, which is given every back of the system: there every open
    layer counts. A layer that was told of stays so until
    it closes, whatever the window becomes meanwhile.
  - A layer that opens while the web view's own gesture is under way, or before
    the first `nav.layers` has arrived, may not stop that gesture from leaving the
    page.
- **The layer goes with the finger.** A shell that lists `nav.layers`, `nav.back`
  and `nav.backing` also says how far its gesture has come. How each kind of layer
  moves is the web's ([motion.md](motion.md#back-that-follows-the-finger)). A shell
  without it sends only `nav.back`, and the layer then closes as by its own button;
  a web that does not know it ignores it.
  - `begin` once, with the first progress above 0: a press of the system's back
    button also reports the start of a gesture on Android 14 and 15, and never
    goes further. Then `move`, and at the end either `nav.back` or `cancel`, never
    both.
  - `progress` is how far across the window the finger is, from 0 to 1, and `edge`
    the side it came from. It is what the finger does now, not eased by the shell.
  - **The shell repeats the last progress every 300 ms while the finger rests.**
    After 1 s without news the web takes the gesture for ended and puts the layer
    back. A `nav.back` that comes after all closes the topmost layer.
  - On Android the system runs the progress back to 0 before it says that the
    gesture was given up; `cancel` then finds the layer in its place. Elsewhere
    the web takes it back, within 200 ms.
  - It is sent only while `open` is true (with `nav.back.state`: while `does` is
    `web`). iOS keeps the system's swipe for everything else.
  - The layer is chosen at `begin` and stays chosen. If it closes meanwhile, or
    another opens over it, `nav.back` closes nothing. If the touch that began the
    gesture had closed a layer already, nothing moves, and `nav.back` closes nothing.
  - A layer that would ask first, or refuse, moves a little; at `nav.back` it goes
    back to its place and is then asked to close.
- **From page to page** (for Android, whose system hands the app every back). A
  shell that lists `nav.back.state` besides `nav.layers` and `nav.back` goes back
  with its own gesture always, and the web view's stays off.
  - `does` is `web` while a layer is open, and where back is a step inside the page
    that the web draws: out of the settings, from the moment their address is there, or out of a page beside its list. It is
    `shell` where back leads to another page, and `none` where there is nothing in
    the app to go back to; the shell then leaves back to the system. `asks` says
    that the page or the layer would ask first, as far as is known without trying.
    The shell needs it for pages, and there it is told on every change. For a layer
    whose answer follows what is typed it is brought up to date only when a finger
    comes down; how the layer moves is the web's in any case. `asks` may be true
    although no question follows (the page before is the same one with another
    query): the shell then only waits for nothing.
  - **Where a shell lists both, `nav.back.state` counts** for what its gesture does,
    and `nav.layers` is sent as well. They never contradict each other: while
    `open` is true, `does` is `web`; `does` may be `web` with `open` false.
  - **A new document has told nothing.** Until its first `nav.back.state` the shell
    keeps its own handling off and leaves back to the system. It never uses the web
    view's own back, nor asks whether the web view could go back: before the app's
    first page there may be a sign-in page, or another document. (A shell with
    `nav.layers` alone starts each document as with `open` false, as above.)
  - The shell goes by the state **as it was when the finger came down**, for the
    whole gesture: a press beside a menu closes it before the gesture is known to be
    one. The web keeps `does` at `web` for as long as such a touch lasts, or 3 s
    where the system has taken the touch over and its end is not told.
  - `nav.back` with no layer open is one step back in the web view's history, and
    never past the app's first page. The rule of `began` holds here too. The shell
    never goes back by itself.
  - **A `nav.back` is not lost because the one before is still on its way.** It is kept, and taken
    when that one is done. It then closes the layer that is open by then, or goes back one more
    page, or finds that there is none before.
  - **`nav.page {key, index, scroll, scope, private?, first?, how?, began?, ms?, curve?}`** is sent when another entry of the history is on
    the screen, the settings' too, and 150 ms after its scroll has come to rest.
    - `key` names the entry. The same page opened twice has two, and so has a page that was
      gone on in by the address of a heading. Back from there is a step like any other:
      `nav.back.state` says so, and it has its answer.
    - `index` is the entry's place in the history, a whole number from 0 for the app's
      first page. A step deeper is one more; an entry that takes another's place has its
      index. An open layer changes nothing. It is the same number as `history.state.idx`,
      which a shell may read from a web that does not send it.
    - `scroll` is how far the page is scrolled, in the window or in its own box (§7.8), in
      whole CSS pixels. For a page that is come back to it is the place it is being put
      back to; if the page has become too short for that, the real place follows.
    - `scope` is an opaque text. It changes with the person, the organization, the space,
      the rights in it, light and dark, the palette and the language, and when the app is
      left for the sign-in; every document has its own. It says nothing about any of
      them, and one that was left does not come back. The shell drops every picture that
      it keeps when it changes. The picture that lies over the page at that moment stays
      until its `nav.back.done`: going back to another space changes the scope on the way.
      As a page loads the scope may change a few times.
    - `private: true` is there while the entry shows a secret once: a token, a one-time link or
      code, in the page, in a dialog over it or in the settings. The shell keeps no picture of
      such an entry and drops the one it has under that key; for the back gesture a plain
      ground stands in its place, and the system's picture of the app in the list of recent
      ones is treated likewise. It is sent before the secret is painted, and `nav.page`
      without it when nothing of the secret is on the screen any more, 0.4 s after what
      showed it has gone. A page that comes in those 0.4 s is private for as long. An
      entry that was left while it was private stays so until it is told of again. A part
      of the web that draws such a secret says so with `usePrivate` (`web/src/lib/privateEntry.ts`).
    - `first: true` is there on a phone for Home, Activity and Me: the gesture from the edge of
      the window goes to no page before them. In a wide window, the one with the sidebar, it is
      there for every page, as that is used like a computer; not for a shell that lists
      `nav.back.state`, whose system has a back of its own. The list of the settings is opened from Me, and the
      gesture leads back there. It is about the gesture alone:
      the way back in the page stays, an open layer is still closed by the gesture
      (`nav.back.state` says `web`).
      Android's own back does not go through the places that were pressed before: from Activity
      and Me it leads to Home (`does` is `web`, and the web goes there in place of the page), from
      the settings to the page they were opened from, or else to Me, and at Home `does` is `none`:
      it leaves the app.
    - `how` is there only where another entry has come on the screen, so that what the shell draws
      itself (its bar at the bottom) can move in step with the page: `'open'`, the page comes in from
      the right; `'back'`, the page goes out to the right; `'none'`, no motion of a page (the page is
      simply there or fades in: less motion, a wide window, between the places of the bar, the settings
      where their code is still being read). On a phone the settings and their pages, and the
      administration, come and go as pages do. `began` comes with `open` and `back`: when the motion
      started, in milliseconds since 1970, as in `nav.back` and `keyboard`. `ms` and `curve` come with
      it: how long the motion takes, and its cubic Bézier as in `keyboard` (§7.8). A web that does not say them has
      320 ms and `[.32, .72, 0, 1]`.
      The message is sent as the motion starts, and `nav.bar` follows right after it where the bar
      changes. A message without `how` moves nothing.
    - Without a first `nav.page` no picture is kept. None is sent while the phone's
      keyboard is up and the page scrolls in a box of its own.
  - **Each `nav.back` has a number, `n`**, which the shell chooses: a whole number, one more each
    time, for as long as the app runs (also over a new document). The web only repeats it. All that
    is said of one back names it, so nothing has to be guessed where messages cross. No other
    message has a number: `nav.back.state` and `nav.page` say how things are, and answer nothing.
  - **`nav.back.done {result, n}`**, for a shell that lists it: every `nav.back` with a number has
    one answer, whatever it was for, and the answers come in the order the backs were sent.
    - `arrived`: it led back one page, and the page is there with its content, stands at its place
      and is painted; not when the address has changed. A document is read again first, so this may
      take long. Out of the settings, or into them, is a page as well. Where another `nav.back` was
      sent meanwhile, the page the last of them leads to is the one that has arrived, for each.
    - `stayed`: it led to no other page. It closed a layer, or was meant for one that had closed; a
      layer had opened since the finger came down; or there is no page before. Also where the web view
      has not taken the step after 4 s.
    - `asking`: a question lies over the page, or will in a moment, and nothing else came of it. The
      shell puts the page back and takes its picture away, so that the question is seen. If the
      person then agrees, the web moves the page itself, and says nothing more: that is no
      `nav.back`. A back made before anybody could see the question (until 0.4 s after it was
      painted; with `began`, a finger that came down before then) does not answer it, and does not
      ask again: it has `asking` too. A later one closes the question, as a "no", and has `stayed`.
    - After `stayed` and `asking` the page on the screen is the one that was there: the shell moves
      its picture back.
    - A new document answers no `nav.back` of the one before. Its first `nav.page` says that it is
      there; the shell then waits for no older answer.
  - **The shell's picture lies over the page until the answer, for 4 s at most**, counted from its own
    `nav.back`. The web takes a `nav.back` with `began`, that was for a page when the finger came
    down, as one whose page the shell has moved: while the picture is there it draws no motion of
    its own, and a touch does not count as the person's scrolling. Only the last picture counts: one
    that comes takes the place of the one before, with 4 s of its own. A back that moved no page (a
    layer's, or a button's) changes nothing of it.
    - A shell that lists the event **`nav.back.gone {n}`** sends it when that picture, or the plain
      ground in place of one, is off the page: after `arrived`, once it has faded, or when its time
      was up. From then on the page scrolls and moves by itself. The web holds the page still until
      then, for the 4 s at most; it does not wait for it after `stayed` and `asking`. With the
      number of an earlier picture, or sent twice, it changes nothing.
    - In the background the page's timers stop and the shell's may not. A shell that could not
      deliver the event sends it when it comes to the front again.
    - For a shell that does not list it the picture's time ends with the answer.
    - The end of the 4 s, or of the picture, is not the end of the wait: the answer still comes.

    A finger that stays down longer counts from where it is when the picture goes. Without `began`
    (a button, a key) nothing has been moved, and the web moves the page
    ([motion.md](motion.md#from-page-to-page)).
  - **In short, for the shell.** Send `nav.back {n, began}`, and show the picture of the page before
    if `does` was `shell`. Wait for `nav.back.done` with the `n` sent last: earlier ones change
    nothing on the screen any more. On `arrived` fade the picture and send `nav.back.gone {n}`; on
    `stayed` or `asking` move it back. After 4 s take it away in any case, and send
    `nav.back.gone {n}`.
  - **A shell that sends no numbers** has the answers of the first version of this contract: only
    where a `nav.back` was for a page, without `n`, and one answer for all that wait together:
    `asking` if one of them came to a question, else `arrived` if one led to a page, else `stayed`.
    It does not list `nav.back.gone`.
- **The sidebar on a phone** has only the space, its places and its folders, and
  the web has no button for it where the shell draws the bar, nor on a document or a folder. Everything in it is
  also reached without it: the places from Home; the person, the spaces, the settings, the
  administration, help and the appearance from Me (`/me`).

### 7.7 Downloads

The shell keeps the list of downloads and draws it itself. The web draws one
icon in the top bar, before the bell, and learns two things only: a state and
how far the downloads are. It never learns a file's name, a count or a path.

The web shows the icon only where the shell lists both `downloads.show` and
`downloads.changed`. With `downloads.state` listed it asks once, at the start;
an event that comes before the answer wins over it.

**The state** is one for the whole list; which wins where downloads differ is
the shell's choice.

| `state` | Meaning | The icon |
|---|---|---|
| `none` | The list is empty | Not there, and no room is taken |
| `idle` | The list has something; nothing is under way and all of it has been looked at | The plain arrow, with no ring and no badge, in the color of its neighbors |
| `active` | Something is coming | A ring as far as `progress`; with `progress` null, a part of a ring that turns (broken all the way round with less motion) |
| `paused` | Stopped, can go on | Two bars in place of the arrow, the ring muted |
| `attention` | The person has to do something | A badge with an exclamation mark, the ring in the color of danger |
| `done` | Finished, not yet looked at | A badge with a tick, a full ring |

`progress` is a number from 0 to 1, or null where the size is not known. The
shell sends an event on every change of either, and no more often than a person
can follow (a few times a second is enough). It sends `none` only when the
list is empty: once everything has finished and been looked at, it sends
`idle`, and the icon stays, so that the list can be opened again.

**The names** of the icon are "Downloads, 45%", "Downloads, in progress",
"Downloads, paused", "Downloads, needs attention", "Downloads, complete" and,
for `idle`, "Downloads" ("下载，45%", "下载，进行中", "下载，已暂停",
"下载，需要处理", "下载，已完成", "下载").

**A press** sends `downloads.show` with the rectangle of the icon, four numbers
and nothing more; the shell multiplies them by the window's zoom factor and
opens its list by them. The web does not know whether the list is open: a call
while it is open closes it, also where the press itself has just closed it (a
list that closes when it loses the focus must not open again at once). The
shell answers `denied` to a window that is not in front; the web says nothing.

The icon does not take part in the folding of the top bar. It comes and goes in
200 ms, its ring moves in 250 ms, and from `done` to `idle` the ring and the
badge fade out in 200 ms; all at once with less motion.

### 7.8 The edges of the window

The page's grounds reach every edge of the window, and what is in them keeps
clear of the clock, the camera, the round corners, the shell's own column or bar,
and the keyboard. This goes by what the shell reports and by the size of the
window, never by the name of a device.

**The call.** Where a shell lists both `statusbar.share` and `insets`, the web
calls `statusbar.share` with `{on: true}` at the start of every document, on every
phone. The shell then lays the page out over the whole window and draws nothing
behind the status itself. Without it the shell keeps the page below the status.

**The fields of `insets`.** The web uses the numbers as they come and has none of
its own.

| Field | Meaning |
|---|---|
| `top`, `right`, `bottom`, `left` | How far in from that edge the shell or the system covers the page. A column of the shell beside the page is in `right`, or in `left` where the window is mirrored |
| `row` | Only where the status lies flat at the end of the top row and leaves room beside it: `top` and `height` of that row, and `right`, how much of its end the status takes. Absent or null elsewhere |
| `controls` | Only where the system's window buttons stand in the page's top row (a window on an iPad): `top` and `height` of the part of the window's top they stand in, in the middle of its height, and `left` and `right`, how much of its two ends is theirs (0: none at that side). Absent or null: no such buttons. `top` of the whole is not made smaller for it |
| `corner` | How far in the round corners reach at the height of the first row. Also without `row`, on a screen with round corners and no status in the row |
| `bar` | Where the shell draws its bar: `side` or `bottom` (§7.6). Absent: `bottom` |

The shell sends the whole set together, once the window has come to rest, and
again whenever one of them changes. (`controls` is sent at every step of a window that is being resized, as the
numbers come: below.)

**Who does what.**

- **The shell** reports, draws its bar or column and the status over the page, and
  keeps `viewport-fit=cover` working.
- **The web** keeps the numbers as variables of `<html>` (`lib/windowEdges.ts`) and
  lays everything out by them in one stylesheet (`edges.css`). `env()` is not 0
  while the window is shared, so the web takes the one or the other, never the sum:
  the shell's numbers where it shares the window, else `env()`. A shell without the
  call has only its `bottom` taken, as before.
- **Dialogs, sheets, the search and the settings** are one of three layers
  (`data-layer`). Their dimming covers the window; one that touches an edge has its
  ground go on to the edge, with its contents and close button inside the insets. A
  caller limits the height with `--layer-cap`. `edges.test.ts` fails for a new fixed
  layer that uses neither a layer nor the variables.

**The bars.** A bar's ground reaches the edge; its first and last button keep clear
of the larger of the inset on that side and `corner`, and of 12 px where both are
less. This holds for the top bar, the format bar, the bar above the keyboard, the
sidebar's first row and foot, and the panels. The sidebar's foot stands above
`bottom` in a browser too.

**The row.** With `row`, the top bar and the head of the sidebar stand on the
status's own line; the bar ends 12 px before the status and starts no nearer to the
edge than `corner`; the page begins at `top`. While there is a notice at the top
(motion.md) it is that row.

**The system's window buttons.** With `controls`, the page's first row is the row they
stand in, as in a window without a title bar (§7.5): the same variables say what the
buttons take (`--tb-l`, `--tb-r`) and the same state says that they are there
(`lib/titleBar.ts`). Only the rest of a title bar is not there: nothing drags, no colors
are sent, and there is no group with Back and Forward. A window with `titlebar.set`
takes its controls from the free area alone, and `controls` is not used there.

- The row is 56 px high about the middle of `top` and `height`, so a 44 px button
  stands on the line of the system's. It begins 8 px after `left` and ends 8 px before
  `right`.
- That row is the notice where there is one, and what is below then
  has the whole width; else the top bar, the head of the sidebar (its button follows the
  system's, and the space switcher is on the next line), or the head of the administration.
- What lies over the page and reaches the window's top (the settings and the search in a
  narrow window, a dialog that is the whole window, a panel from the side) has its first
  line in that row too. What scrolls goes under a ground and not under the buttons.
  Everything else over the page (centered dialogs, menus) goes on keeping clear of `top`.
- The row runs to its new place in 200 ms when the buttons come or go, and is there at
  once with less motion. The layout itself changes at once, so a window that is being
  resized is followed without a delay.

`top` stays what it is without `controls`, for two reasons: a web that does not know the
field goes on beginning its page below the buttons, and a new layer that forgets the
buttons stands below them, not under them. So neither side has to declare anything: a
shell sends `controls` to every page, and a web that gets none does what it always did.

On an iPad (iPadOS 26 and later) the numbers are those of the safe area adapted to the
window's corners, horizontally and vertically: `top` of the whole is the vertical one's
(53, or 75 under the status), `controls.top` the horizontal one's (10, or 32),
`controls.height` the difference (43), and `controls.left` the horizontal one's left (66).
Where the two tops are the same there are no buttons, and `controls` is null, whatever the
left is: in full screen it is 9, for the round corner.

On a touch screen the bar has no line, here or anywhere: the page fades out under it
([editor-and-frontend.md §8.8](editor-and-frontend.md#88-the-bars-on-a-touch-screen)).
For a mouse the line is hidden where the row is shared until the page is scrolled, and
fades in 200 ms, at once with less motion: there it would run under the clock with
nothing above it to part from the page. Everywhere else it stays, as it does beside
panes that scroll by themselves.

**The keyboard.** A dialog is centred in what the keyboard leaves in view and
scrolls inside itself where it is taller; a sheet ends above the keyboard; the field
with the focus is scrolled into view inside its layer, also when the keyboard
changes its height or the window is turned. The page behind does not move, also after
a turn with the keyboard up, once the keyboard has gone. The web
takes the keyboard from `keyboard.frame` or `keyboard` where the shell lists one,
else from `visualViewport`, in the apps as in a browser.

**The page behind a field of a layer.** WebKit moves the whole view for every field that
takes the focus, so that the field stands in the middle of what the keyboard leaves. It
goes by where the field was before the sheet went up, and on a phone moves it also where
it is in view already: the page behind went up by the height of the keyboard. It moves
nothing for a focus with `preventScroll` (since Safari 15.5), so what is written in inside
a layer gets the focus that way, in the apps as in Safari (`lib/stillBehind.ts`): once
more at the click, after WebKit's own focus, and from field to field before it. What moves
all the same (a script or Safari's arrows from one field to the next, a keyboard that gets
higher) is put back to where the page was, for a second after the focus or a change of the
keyboard, and never against a finger or a zoom. `interactive-widget` would not do: Safari has it from 27.3 only, and it does not
stop this movement. A web view can do all of this itself, so a shell has nothing to add.

**A field of the page itself**, on an iPhone or iPad, in the apps as in a browser
(`lib/fieldInView.ts`). Nothing moves where it is in view above the keyboard, with the
button that sends it or the list it opens. Where it would be hidden the page scrolls by
what that takes and 12 px, with the time and curve of the keyboard, at once with less
motion. Where a long text and its button are too much for the room, the line with the cursor
and the button stay in view and the first lines go up; the line alone where the button is too
far. A field that grows as one types stays in view. Such a field gets the focus with `preventScroll` too, and
the page waits for the first news of the keyboard: the event `keyboard`, or the size of
`visualViewport`. Near its end the page has room to scroll in (`--field-room`) until the
keyboard is gone; it stays where it is then, and goes back only out of that room. Left to
the system are a field that a scroll of the page does not move (in a popover, or fixed to
the window), a page that is zoomed, and every other system. The editor's page in an app and
the text itself have their own ways (below), and sign-in too. The attribute
`data-page-still` is never set for such a field: the shell would hold back the page's own scroll.

**The movement of the keyboard.** A shell on iOS or Android that lists the event
`keyboard` sends `{height, duration, curve, began?}` each time the system announces a
movement of the keyboard (iOS: `keyboardWillChangeFrame`; Android: the start of the
animation of the window's insets for the keyboard), before anything has moved:

- `height`: how much of the web view the keyboard will cover from its bottom when the
  movement is over, in CSS pixels; 0 when it goes. What does not cover the bottom (a
  floating keyboard, one split in two, one in another window) is 0. The row of keys
  above a hardware keyboard may be told as high as it is or as 0: the web makes no room
  for less than 120. Where the shell makes the web view
  itself smaller for the keyboard, nothing of it is covered, and that is 0 too.
- `duration`: how long it takes, in milliseconds; 0 where it does not move (less
  motion, a turn).
- `curve`: the four numbers of a cubic Bézier, `[x1, y1, x2, y2]`, with `x1` and `x2`
  from 0 to 1, or `"system"` where the shell does not know them. The keyboard of iOS
  moves as a critically damped spring, for 383 ms: `1 - (1 + 9.03 s) e^(-9.03 s)`, `s`
  from 0 to 1. For it the shell sends `[0.3, 0.54, 0.09, 0.99]`, the nearest four, at
  most 2.6 % away (about 9 px). The web knows these four numbers, and draws the spring
  itself where the browser has `linear()`.
- `began`: when the system announced it, in milliseconds since 1970, by the clock the page
  has too (as in `nav.back`). It may be left out. The message takes some milliseconds to
  the page (3 to 38 on a simulator), and the keyboard does not wait: with `began` the web
  knows how far a movement down is. The bar does not leap to where the keyboard is by then:
  between them is the text of the page.
  A time that lies ahead, or more than 300 ms back, is not used.

The keyboard lies over the page, so what is behind its edge is not seen, and what is ahead
of it leaves a hole. A movement up begins 50 ms after the message for that: the system
announces the keyboard some 20 to 60 ms before it comes up.

A page that begins to listen while the keyboard is up is told of it at once, with a
`duration` of 0. While a phone turns, the system may say for some milliseconds that the
keyboard is gone: the shell holds a 0 without a duration back for 100 ms, and does not
send it if the keyboard is there again by then.

It is sent again for each change on the way, a turn back included: the last one
counts. While the movement lasts and 200 ms longer the web goes by the message; then
by `visualViewport` again, and by the message where that has said nothing since. So
the shell does not hold back what the web view says of itself. Where the focus goes from
a field to nothing, or to what is not typed in (a button, the page itself), the web
begins the way down before the message, as the keyboard moved last (the bar above the keyboard
waits up to 100 ms for the message, so as not to be behind the keyboard): the shell sends its message all the same, and the web follows it where it says
something else. An event with a
`height` that is no number of 0 or more is not used; without a `duration` or `curve`
of this form 0 and `"system"` are taken.

**A keyboard on the desk.** Where one is connected, the system shows none on the screen, and
where it announces that at all the height did not change, so the shell has no `keyboard` to
send. A shell that can tell lists the event `keyboard.hardware` and sends `{present: true}` or
`{present: false}`: once to a page that starts to listen (the web listens once, and keeps the
last word for as long as the page is there), and again each time one is connected or taken
away. The web then shows the bar with the tools at the bottom as soon as the text has the focus.
`present` says that such a keyboard is connected, not that something was typed. Where the
system shows its own on the screen all the same, `keyboard` tells of that as ever, and the bar
goes to it. A `present` that is no boolean is not used. A shell that does not list the event
is waited for: the bar comes with the first key, 0.8 s after a `keyboard` with a height under 120,
or after 4 s.

**When the shell may hold its native scroll view at 0.** The system pans the page to
show what is written in, and on some pages nothing else does. So the shell may keep the
native scroll view at 0 only while `<html>` has the attribute `data-page-still`, and
must leave it alone at every other time, however short the document is: a
list with a search field scrolls for it by itself, and a field in a popover is shown by the system's pan. The
pages around the app (sign-in and its like) have it all along: they scroll in a box of
their own and are laid out above the keyboard. Elsewhere the web sets the attribute while the page on the screen scrolls in its own box (below) and
the focus is in that page, in a dialog or sheet over it, or nowhere; and on any page that
is at its top, while a field of a dialog or sheet over it has the focus. (Not over a page that is
scrolled: at 0 it would jump to its top.) It then makes room
for the keyboard and scrolls what is written in into view itself: the text, the title,
the subtitle, the tags, the sources, the properties and the Markdown source. The
attribute is there before the keyboard moves (it is set as the field takes the focus)
and may go while the page is open, when a popover takes the focus: the shell looks at it
each time the keyboard is about to come, or watches it. To hold the view is not
required: without it the web takes the pan back, which is seen for a moment.

**While the app is in the background** or the phone is locked the shell sends what the
system says as ever. The web takes no notice of it until the return: where something is
being written in, the page stays laid out for the keyboard as it was, and stands so in
the first frame. What the keyboard does in the second after the return, the page takes
over without a movement. If it has not come by then, it is gone. The signs of the return
are `visibilitychange`, `pageshow` and the window's `focus`, in any order.

**A page that is written in scrolls in its own box** in an app on iOS or Android, from
the moment it is opened ([editor-and-frontend.md §8.6](editor-and-frontend.md#86-phone)):
the document is as tall as the web view and never scrolls, with the keyboard or
without. So the native scroll view stays at 0 there, and a tap on the system's status
finds nothing to scroll. Every other page scrolls with the document.

#### No device is written into the layout

A phone that comes next year has another cut-out, other corners and another shape. So neither the web nor a shell knows
devices:

- **Ask the system** for whatever covers or cuts the window: safe areas, corners, the regions it keeps for itself, the
  buttons of the window, the keyboard with its height, time and curve. A shell hands on what it was told, and the web lays
  itself out by that. No model name, no list of screens, no height of a status bar or a camera.
- **Measure whether something fits**, with the text as large as it is, rather than guess it from the height of a screen
  (the mark of the sign-in: `useMarkRoom`).
- **Limits that belong to the design** are allowed, as they say nothing of a device: from 768 px the wide layout, 44 px for
  a finger, 16 px at the sides.
- Where a system does not say something, the number that stands in for it has its reason beside it, and goes once the system
  says it.
- **Tests use made-up windows** besides the real ones: no status area and a very tall one, a camera at a side, low and
  narrow windows, large text.

### 7.9 The app's own updates

An app that updates itself does the looking, the download and the
installation: the desktop app (PetalBook-Desktop, `docs/updates.md`, which
fixes the state and its fields), and the build of the Android app that comes
from the website (PetalBook-Android, `docs/updates.md`). The build for Google
Play and the app for iOS have none of it: their store updates them. The web
shows it wherever the shell lists `update.state`, `update.check`,
`update.download`, `update.restart` and `update.changed`, whatever the
`platform`, and nothing at all while the state's `mode` is `off`
(`lib/appUpdate`). A shell may list `update.store` too, as the website's build
does for an app that is too old (§10); the page then offers its own updates.
A version got by hand comes from <https://petalbook.app/download/>.

- No card and no dot while it looks or downloads. At `ready`: a card at the foot of the
  sidebar (on a narrow window, on "Me"), and a dot on the button that leads to it
  while it is out of sight (a shell's own bar is told by `nav.bar`, §7.6). It can be put off until the next start.
- A restart first sends the editor's unsent text, then waits for uploads,
  imports, exports and saves that are under way, repeats included, and names
  them. Text typed into another field that nothing keeps is asked about before
  the app is restarted. A window that is closed with such work, or with such
  text while a version is ready, refuses (`beforeunload`), so the app's own
  question covers the other windows.
- The app restarts only from the window in front: a restart it denies to a
  window behind waits there and is asked for again when the window is back.
- The page's scroll place is noted when the window really closes (not when the
  app only asks whether it may) and taken up again, unless the address names a
  heading; the app brings back the windows and their pages.
- Settings > About shows the version, the last look, a button to look again and
  what the state says. A version that is known stays offered when a later look
  fails, with the reason under it.
- The first start of a newer version says so once.
- The state may carry `news`, an https address of what is new in `next`. The
  app's list has no such field yet, so no link is shown today.

### 7.10 The start of a phone app

From the press on the icon to the first screen a phone app shows the mark, never an
empty page.

- **What moves.** On the brand's magenta (`#be185d`, in light and dark) the bud grows
  from its foot (from 0.35 of its size, fading in, 450 ms from 100 ms on), then the two
  leaves unfold from their common foot (from 48° inward and 0.2 of their size, 450 ms
  from 280 ms on), both with `cubic-bezier(.22, 1, .36, 1)`. The mark is the flat one of
  the brand (`icon-small.svg`) without its square, 132 px high and wide on the screen's
  middle. The system's own launch screen, which cannot move, has the same ground and no
  mark, so that nothing jumps.
- **Then the mark stands** until the page has something to show, however long that is.
  It leaves with its ground in 250 ms, fading and growing to 1.12, with the page already
  whole under it.
- **When it leaves:** both its motion has ended and the web has said `app.shown`. The web
  says it once for a page load, after it has painted the first screen with its content,
  the sign-in, a page that says the server cannot be reached, or what it shows when it
  breaks. Where the content takes more than four seconds, it says it with the shapes
  that wait for the content. A few pale bars on an empty screen do not count: there the
  mark stands on until the page says that it takes long, with a way to try again, which it
  then does after five seconds. If nothing has been said ten seconds after the
  start, or the app shows an error page of its own, the app takes the mark away by itself.
  Where the page's process ends meanwhile and the app loads the page again, the mark stays
  for the `app.shown` of the new load, within the same ten seconds. (`app.ready` is another matter:
  whether a new interface is good.)
- **Only at a cold start**, also after the system ended the app in the background. A window
  made anew during the motion (a phone that is folded) shows the finished mark and does not
  play it again. Not when the app comes back from the background, nor when the
  page is loaded again. It lies over the page and the bar, takes no press, and is hidden
  from a screen reader. A question of the system or the page is above it. The page loads
  meanwhile: the motion never delays it.
- **With less motion** the mark stands whole from the first frame and only fades.
- The interface comes with the app, so its first paint needs no network. What is in it
  comes from the server until the app has its engine (§8), and then from the device.

### 7.11 Sharing through the system

Sending a page to another app, and receiving from one, on the desktop as on a phone. What a shell does not list is
not shown.

**Sending**

| Name | Kind | Payload | Result |
|---|---|---|---|
| `share.open` | call | `{title?, text?, url?, files?, pdf?, at}` | none, once the system's sheet is open |
| `share.open.pdf` | ability | not called: listed in `calls` by a shell whose `share.open` takes `pdf` | |

- `at`: `{x, y, width, height}`, CSS px of the page: what was pressed. A shell that shows the sheet at a place uses it.
- Either `text`, `url` or both, or `files` alone, or `pdf` alone. `title` (at most 300 characters) names it for the sheet and is not
  part of the text.
- `text`: 1 to 50,000 characters. `url`: `http` or `https`, at most 4,096.
- `files`: 1 to 20 of `{path, name}`. `path` is an address of this place, as the page would open it:
  `/api/spaces/{space}/files/…`, `/api/shared/{space}/{page}/files/…` or `/device/api/spaces/{space}/files/…`, or the
  export of one page (docs/api.md, "Exports and downloads"), exactly `/api/spaces/{space}/export?page={page}&format=md`
  or `…&format=html`, also below `/device/api`; no other query, no `..`,
  no host. An export may be a zip: `name` then ends in `.zip`. The shell fetches it as the page would, with the page's session, into a folder of its own. Together at most
  100 MB. The folder is emptied at the next start and after a day, not right after the sheet: the other app may still
  read.
- `pdf`: `{name}`, only where `share.open.pdf` is listed: a file name of at most 200 bytes of UTF-8 that ends in
  `.pdf`, with no `/`, `\` or control character. The shell renders the page shown, with its print layout (the
  `@media print` of the interface, what `page.print` would print), into a file of that name in its folder, and opens the
  sheet with it. The page has made itself ready before the call (light colors, pictures and diagrams drawn) and stays so
  until the answer: **the shell answers only when the file is whole** and it will not read the page again, then the page
  puts its own look back. A rejection says the same: the page is no longer read. A shell that cannot make the file
  rejects with `failed`.
- The page never learns what was chosen, nor whether anything was.
- Rejects with: `denied` (payload, or the window is not in front), `offline`, `gone` (404), `too_large`, `disk_full`,
  `failed`.
- Without it: the browser's `navigator.share` for text and address, where it can; else nothing is sent. In a shell the
  web never uses `navigator.share`. Files and PDF go to a sheet in a shell only: a browser downloads the files and has
  the print view for a PDF.

**Where it is in the interface.** One entry, "Share…" in the page's menu (and the Share button), opens one dialog with
two parts: **Share a link** (people, general access, the link; **Send link** takes the place of Done where there is a
sheet) and **Send a copy**. A way is chosen among the rows and the foot acts on it: **Send** (the sheet), **Download**
(a plain link, beside Send for Markdown and HTML in a shell), or **Open print view**. Attachments are a second step.
A server without accounts has the page's own address in the link part; where there is no address for others, and in a
view as another person, the dialog has the copy alone. A page in a peek has no PDF of the shell (`pdf` would print the
page under it): the print view is its way.

**Where nothing may leave as a copy** (`canExport` false, or a view as another person) the copy part says only why. No
PDF, print view, download, text or attachments, and a print of the interface (`page.print`, a desktop's own print) gets
only that sentence from any page of the space. A page opened by a link or shared by name does the same by the
`canExport` of its own answer, and there an absent value allows nothing. A shell adds no way of its own around this.

**Receiving.** A shell lists all of `share.list`, `share.done` and the event `share.waiting`, or none.

| Name | Kind | Payload | Result |
|---|---|---|---|
| `share.list` | call | none | `{items: Item[]}`, oldest first |
| `share.done` | call | `{id}` | none, once it is deleted. An id that is not there is no error |
| `share.waiting` | event | `{count}` | |
| `share.targets` | call | `{drop?, spaces, folders?, chosen?, maxFile?}`, below | none. Listed only by a shell whose own sheet chooses the destination |

```ts
// Where shared content goes, always of this place.
type ShareTo =
  | { kind: 'drop' }                                    // the person's drop area
  | { kind: 'space'; space: string; folder?: string }   // no folder: its inbox; '' is the root of the space

interface Item {
  id: string              // of the shell's making: 1 to 64 of a-z, 0-9, -
  at: number              // when it was shared, ms since 1970
  checked: boolean        // the person has seen it and pressed Save
  to?: ShareTo            // what they chose; always there when checked. Without checked: what the box starts with
  text?: string           // at most 200,000 characters
  html?: string           // only where there is no text; the same limit
  url?: string            // http or https
  title?: string          // of the link; at most 300
  files: { n: number; name: string; type: string; size: number }[]   // at most 20
  refused?: { name: string; why: 'too_large' | 'unreadable' | 'too_many' }[]
}

interface ShareTargets {
  drop?: { maxFile: number; room?: number; days?: 0 | 1 | 7 | 30 }  // absent: there is none here. 0 days: never deleted
  spaces: { id: string; name: string }[]                            // at most 50, each with an inbox
  folders?: { space: string; folder: string }[]                     // at most 5 chosen lately, of the spaces above
  chosen?: { files?: ShareTo; text?: ShareTo }                      // what each kind starts with
  maxFile?: number                                                  // the largest file of a page
}
```

- A shell puts an item in place with one rename, after its files and itself are flushed, and only then says that it is
  kept. It keeps an item until `share.done`: there is no expiry, as it may be the only copy.
- `GET /device/share/{id}/{n}` gives the bytes of a file: `application/octet-stream`, `nosniff`, `no-store`. The shell
  answers it, not the engine, and only to its own page in the top frame. `404` for all that is not listed for this page.
- **Which items a page gets:** those that name a place, in that place only; those of a person, only while that person is
  signed in; the others in either place.
- `share.waiting` is sent when an item was added and when the app comes to the front with some there. It is a hint: the
  page also asks at its start, after a sign-in and after its connection is back. `share.done` sends none.
- The page calls `share.done` only when all the person wanted has arrived: in the drop area on the server, or as a page
  with its files on the server or on the disk of the engine; or when the person deleted the item.
- An item that is not `checked` is never saved without a press.
- `share.targets` is the whole list of this place, replacing the last. Sent at the start and when it changes. Only spaces
  where the person may write; names at most 200 characters, folders at most 1,024. Sizes in bytes. `room` is what was
  free when it was sent: a sheet may warn by it and never refuses by it.
- An item is of the kind `files` when it has a file, else `text`. A sheet starts with the destination of the newest item
  of that kind that still waits, else with `chosen`, else with the drop area for `files` and the first space for `text`.
- A sheet that lets the person choose in the app puts the item in place with `checked: false`.
- A `to` that is not to be had here (no drop area, no such space or folder) makes the item one that is not checked. A
  missing folder is never made for it.
- A file is at most 100 MiB in the outbox, an item 250 MiB, all that waits 500 MiB and 50 items.
- `account.signOut` clears the targets of the account. Without `keep` it deletes the items of that person too.
- Errors: `denied`, `failed`.

**What the web does with an item.**

- A checked item is saved by itself. Any other opens the box "Save shared content", once by itself, after whatever
  dialog is open; from then on a row on Home leads to it. A change in the box holds the item until Save is pressed again.
- "Save to" starts with the drop area for files and the person's own inbox for text, then with what was chosen last for
  that kind. A part that does not fit its place is said at its row, with the other place where it fits there.
- As a page: the page is made with the text, the files are attached and the lines for them saved; no folder is made for
  it. In the drop area: each file and the text as they came, under the keys `<item>-<number>` and `<item>-t`.
  A text that finds another one under its key (it was changed after it was sent without an answer) goes under
  `<item>-t-2`, and so on.
- Without an answer the part is looked up before anything else: by its key in the drop area; for a page by its write id,
  later by its exact text in that folder, and else the person is asked. A page of files alone has no text to look for.
  Where the looking up is refused for good (no drop area any more, no access to the space), another place can still be
  chosen: the person is asked first where the old one may have it.
- A refusal that waits (the network, `429`, `503`) is tried again, ever less often; any other opens the box.
  Where the device has no room for the journal, nothing is tried again before Save is pressed or the app starts.
- While somebody signs out nothing is saved, and waiting items are counted with the texts that were not sent.

**Keys.** `pb.shared.` is text that no server has: what was changed in an item, and how far its saving is.
`pb.share-to.<person>` is the last choice for each kind: a preference of the person, as `pb.move-to.` is, and it goes at a
sign-out. Each joins the table of §7.2 together with the code that writes it.

## 8. Sign-in for native clients

The build design is
[milestones/native-sign-in.md](milestones/native-sign-in.md). Where it is more
exact than this section, it decides.

### 8.1 The choice

| Compared | Every sign-in inside the window | Every sign-in in the system browser, authorization code with PKCE |
|---|---|---|
| Providers | Google refuses sign-in in embedded webviews; other providers may; organizations' SAML pages work but without the person's password manager | Every provider works as in the browser, with the browser's saved passwords, passkeys and the identity provider's existing session |
| Passkeys | Depends on the shell's webview (**to verify** for Electron on each system) | The browser's own |
| Trust | The person types the password into our window, which they cannot check is the real site | The person sees the real address in their own browser |
| Where the credential lives | The window's cookie store on disk, unless the app gets a credential of its own | The system's credential store (§8.4) |
| Server work | None with the window's cookies alone; some for a lasting credential | Some |

**Decided (owner, 2026-12-21): the app shows the sign-in itself; the system
browser opens only for a third-party provider or an organization's single
sign-on.** It opens after a short transition that names the destination, and also
for passkeys where the system offers the app none (Linux, unsigned builds). The
redirect is loopback on desktop and a claimed https link on phones. What is given
up against RFC 8252 is recorded in
[native-sign-in.md §4](milestones/native-sign-in.md#4-the-flow).

### 8.2 The flow

See [native-sign-in.md §4](milestones/native-sign-in.md#4-the-flow).

### 8.3 The server's side

See [native-sign-in.md §9](milestones/native-sign-in.md#9-endpoints).

### 8.4 Keeping and ending the credential

- **The refresh token is protected by the system's credential store**:
  Electron's `safeStorage` encrypts it with a key held by the macOS Keychain,
  Windows DPAPI or the Linux Secret Service, and the encrypted value is kept in
  the app's data directory. On Linux without a real backend (`safeStorage` can
  fall back to a fixed key; detection **to verify**) the token is not written
  and the person signs in at each launch. Access tokens and the secret of a
  sign-in under way live in memory only.
- **The window's cookie** for an app session lasts at most 24 hours; the shell
  asks for a new one at each launch and whenever it ends.
- **Sign-out in the app.** The page first settles unsent text (§6.8). Then the app
  revokes the refresh token (`POST /oauth/revoke`), ends the session, deletes the
  stored token, clears the account's cookies and storage (its partition; not the storage
  when texts are to stay, `keep`) and
  removes the account's offline copies.
- **Revocation elsewhere** (the person signs the device out on the web, an
  administrator ends their sessions, the account is disabled): the next refresh
  fails and says why, the app shows "Sign in again" with the reason, and the local
  spaces are untouched. Offline copies stay, read-only, unless their removal was
  asked for.

### 8.5 Step-up, single sign-on, app lock (later)

- **Step-up.** The account pages in the app ask for re-verification as on the
  web. Password and a mailed code work everywhere; a passkey where the window
  supports WebAuthn for the server's domain (the web already hides it
  elsewhere, `web/src/lib/webauthn.ts`). "Verify with the organization's
  sign-in" calls `account.reauthenticate`: the browser path of
  native-sign-in.md §4.3, which adds the proof to the sign-in the app has. Most
  acts that count single sign-on are administration, which is not in the app.
- **Single-sign-on-only organizations.** Their sign-in runs in the browser, so it
  meets the rule, and the grant records that proof. When the rule is turned on
  later, the gate of browser sessions refuses a grant made without it, for that
  organization only, and the app offers its sign-in.
- **There is no app lock in the first releases, on any platform.** It is added
  once the apps are stable. What holds for it then:
- **App lock gates the interface; it is not the credential.** It covers the
  window at launch and after a chosen idle time and unlocks by the system's
  authentication. The server does not know about it; while locked, the shell asks
  for no session.

## 9. Offline and sync

### 9.1 What the engine and Git give now

- **A local space in single-user mode works fully offline**: repository,
  index, drafts, history, all on the machine.
- **A local space syncs with a repository of the person's own** (E2, §9.2): fetch, merge
  and push, with a three-way merge per page by its ID, conflict copies, and "a change
  beats a deletion"
  ([storage-and-sync.md §4.7](storage-and-sync.md#47-two-devices-using-the-same-repository-of-their-own-owner-2026-11-23)).
  In accounts mode the remote of a space is "the truth" (§4), so the server refuses a write
  while it cannot be reached (`UnavailableError`, state `offline`).
- **An app keeps spaces of the account** (§9.3, §9.4; `client/copies`), and shows what it
  read before (§9.5).
- **Partial clone** (`--filter=blob:none`) and the attachment repository with a
  bounded cache exist on the server (3.1). The clone is engine code; the cache is
  server code.

What a desktop client lacked at first:

| Gap | Why it matters | Where it was closed |
|---|---|---|
| A client-only engine | The client may not ship server code | E1 |
| Several spaces in one engine | One process per space is not a release shape | E2 |
| Sync for a local space (the mode of storage-and-sync §4.7), with the per-page three-way merge and conflict copies | Own-repository sync, and the base for server spaces offline; without the merge any sync either refuses or loses one side | E2 |
| Drafts | A draft in the app's engine is local; it becomes a commit locally and syncs as a commit. Server drafts of the same person are not seen offline (correct: they are the other device's typing) | E1 (the draft engine moves down) |
| Attachments | Offline only what is cached; the server's bounded cache is server code, so the engine has its own (`client/copies/cache.go`) | With server spaces offline (§9.3) |
| Notifications | Server-only (`/api/notifications`); a local place has none | Not needed |
| Search index | Already local per space | Nothing to add |

### 9.2 First: local spaces and the person's own repository (E2)

Built: the storage-and-sync §4.7 mode in the engine ([api.md](../api.md), "Your own
repository"): a space whose repository follows a remote
**later**, not at once. Each change is a local commit; sync is fetch, merge per
page, push, at open, on a timer, after an edit and by hand; a rejected push
fetches and merges again; never a forced push. It needs no server change and no
sign-in, it is what local mode with "connect your own repository" already
promises, and the merge it needs is the same merge server spaces offline need.
The merge lives in the engine packages, as that section says, so the server uses the
same code for its drafts later.

### 9.3 Then: server spaces offline on desktop

The build design is
[milestones/server-spaces-offline.md](milestones/server-spaces-offline.md). It
keeps choice C and makes two changes, both included below: a write sends files
instead of a Git bundle, and both sides merge, with the server's version keeping
the page. The device side is built, and most of the server's (§4). It takes personal
tokens and the app's own sign-in.

The app keeps the person's personal space, through a switch in the
introduction that is on by default (§6.8), and the spaces they mark "Keep on this
device", shown in the account's window, with a sync state per space. They are kept
by the account's engine (§6.3), which is the phones' engine (§9.4): folders of
files and no clones, so it reads with `changes` and not by Git, and an older
version of a page needs a connection, as on phones. Options that were weighed for
how to talk to the server:

| | How | For | Against |
|---|---|---|---|
| A. Clone the provider's remote directly | The space's GitHub or other remote, with the person's own credentials | No server work | Does not exist for server-local spaces; bypasses the server's permissions, history rules and author attribution |
| B. Git smart HTTP on the server, both ways | `upload-pack` and `receive-pack` per space | Standard tools | A push would write the repository behind the write path: no journal, no index update, no validation, no quota, no author check, no push on to the provider |
| C. Fetch by Git, write by an endpoint | `upload-pack` only (read), and `POST /api/app/spaces/{space}/apply` taking the changed files on top of a commit the server has | Reads are cheap and standard (partial clone works); every write goes through the same write path as the web (txn, journal, index, validation, quotas, push to the provider), merged per page by the shared merge | Two routes to build and secure |

**Decided: C.** The server checks the files before it applies anything: their
base is a commit of the space, they change only allowed paths, every page
validates, sizes are within the tenant's limits, and the author recorded is the
signed-in person (`Changed-via: offline`). It applies them as file writes on top
of the current tip with the per-page merge; what does not merge becomes a
conflict copy; the answer lists the new tip and the conflict copies.

**What authorizes it**: a personal write token, or the `app` grant. The app's
access token gets a second audience for the offline routes, and each request is
held to the person's permission in the space as a member of it (read for fetch,
write for apply) and to the organization's gates, exactly as a session's request
is. Removing the person from the space stops the next fetch; a copy without
unsent changes is then deleted, and one with unsent changes stays read-only,
marked "No longer shared with you", so the person can export them first. What
every other ending does to the copies is one table in the build design (§3.6
there), and an organization's administrators can have copies of its spaces
removed (§3.7 there).

**Conflicts are shown** as on the server: a conflict copy is a page next to the
original, named so it sorts beside it, with a notice in the space and in the
space's sync state ("2 pages were changed on both sides; both versions kept").
Nothing is overwritten and nothing is silently combined, so the rule "never
implicitly drop a draft" holds offline too.

Offline content is never evicted while it has unsent changes, whatever the
cache limit. Unsent changes are deleted only by a removal that the person or an
organization's administrator asked for, where the dialog says so, or when the
account itself is deleted.

### 9.4 Mobile: what is decided, what is open

**Decided (owner, 2026-12-21): a thin native shell around the web app.** It
replaces the wider native part of 2026-12-03 (page lists, search and settings
were to be native too).

- **Native** in PetalBook-iOS and PetalBook-Android: the bottom navigation (§7.6; the
  web has the same bar in a phone's browser), notifications, share, quick capture
  and the system's back. The top bar and the sidebar are the web's. For sign-in the native part only opens the
  system's sheets: the browser sheet, the passkey sheet and Apple's.
- **The web app does everything else**: Core's bundle in a native webview, the
  sign-in page, the page lists, search, settings and the editor included. The web's phone editor
  (the keyboard shell, the bar, the sheets; §3) carries over, the native shell
  removing the system's accessory row (`keyboard.accessory`, §7.2).
- **A new feature is written once, for the web.** A single screen becomes native
  later only if it is not good enough on a phone.
- **Laid out by the size of the window, never by the device or how it is held.**
  The same on iPads, Android tablets, foldables, in split screen and in small
  floating windows. Under 768 px it is the phone's layout with the native bar at
  the bottom; from 768 px the web's own sidebar, and no bar.
  - The window may change at any time: turned, unfolded, split, dragged. The page
    is not loaded again; what is being typed, the cursor and the scroll stay.
  - The narrowest window is 320 px. In a low one the line being written stays in
    view.
  - Half folded, no menu or dialog lies across the hinge. There is no layout of
    two pages.
  - The title bar of a floating window is part of `insets`.
- **Keyboard, mouse, trackpad and pen work as on a computer**: shortcuts, Tab with
  a visible focus, Esc, hover, the right button. They can come and go while the
  app runs. Where the screen also takes touch, targets stay 44 px.
- **Official store builds connect only to the official server**
  ([native-sign-in.md §2](milestones/native-sign-in.md#2-official-builds-connect-to-the-official-server-only)).
- **Both store reviews must pass**, Apple's and Google's: what the shell does
  natively has to be enough for an app that is more than a web page, and the
  requirements of
  [native-sign-in.md §8](milestones/native-sign-in.md#8-platform-and-store-requirements)
  hold from the first submission. The native navigation, share sheet,
  notifications and quick capture are what guideline 4.2 (more than a
  repackaged website) is met with.
- **Without a connection** the spaces kept on the phone can be read and edited through its
  engine, and so can pages that were opened before (§9.5).

**Decided (owner, 2026-12-23): a phone holds the engine, without Git.** The engine
is a library inside the app. A space on a phone is a folder of Markdown files and a
small database with what the server has; what is unsent is kept apart from both.

- **The server does what needs Git**: merging, history, checks. The phone reads with
  `GET …/changes` and writes with `apply`, where each file says which commit it comes
  from (docs/api.md, "Offline copies: the routes of a device";
  [server-spaces-offline.md §8](milestones/server-spaces-offline.md#8-phones-what-carries-over)).
- **No Git library on phones.** The measurement that was planned here is not needed:
  a phone needs neither commits nor a history of its own.
- **No temporary folder is needed**, which an app on Android does not have, and the
  first copy of a space is written in short parts
  ([storage-and-sync.md §4.13](storage-and-sync.md#413-no-temporary-files)).
- A phone reuses the web editor, the bridge (§7) and the sign-in (§8, with its own
  redirect form).

### 9.5 Show, then renew

Connected, the server answers; not connected, the copies do (§9.3). Beside them an
app keeps **the last answers it showed** for pages and lists, in the account's
storage: at most 50 MB, least used first out, and nothing that was of no use in the 30
days before the server was last seen. A page with a text that was not sent stays,
whatever the limits.

- A page or list seen before **is shown at once** while the server is asked.
- **Telling it apart.** For the first second there is no mark, to avoid flicker.
  Then a page says in the notice at the top "This is the version from 14:20 on this
  device. Updating…". Lists have no mark: the row of §9.6 says when there is no
  connection.
- **Nobody edits old text unknowingly.** The page can be read but not edited until
  the server confirms the same version of page and draft. If it differs, the new
  text replaces the old at the same place, and then editing opens. This is
  normally well under a second.
- **If no confirmation comes**, a kept space continues on its copy and can be
  edited. Any other page that was opened before can be edited too once the app counts as
  not connected, marked with the time it was last renewed (below).
  A page with the person's own unsent text stays editable
  ([server-spaces-offline.md §4.3](milestones/server-spaces-offline.md#43-online-and-offline-in-the-window)).
- Actions in a list carry the version they refer to, so the server refuses one
  based on an old state.
- **Without a connection** (owner, 2026-12-21) any page opened before can be read
  from this store on every platform, whatever its space, and says when it was last
  renewed. Pages never opened open only in kept spaces.
- **Such a page can be edited** (owner, 2026-12-27) by whoever may write there: "This is
  the version from 17:52 on this device." That what is written is kept and sent later stands in
  the bar at the top of the window. The rules are below ("Written on without a connection").
- **A start opens what is on the device, however long ago the server was seen**
  (owner, 2026-12-24). Without a connection nothing here grows old, and the session,
  the settings and the list of spaces are under no limit. How long a sign-in lasts
  (`apps.idleDays`, `apps.maxDays`) is judged by the server when it is reached
  again; the device ends none by itself.
- **It is cleared** on sign-out, when the server ends the sign-in, and on removal.
  A space's part goes when access is lost. Nothing is stored for organizations that
  forbid offline copies. Browsers keep nothing.
- **What another account left** (what could not be sent when its sign-in ended) stays until
  the person deletes it on the "Storage" page, after a question that says it is lost; the
  page never says whose it is ([api.md](../api.md#the-room-a-device-gives-deviceapistorage)).

**Built** (`web/src/lib/lastAnswers.ts`, `answerShelf.ts`). An app also starts from
this store: the session, the settings, the list of spaces and the lists are read
before the first screen is drawn (it waits 500 ms for them at most), and each is
asked for again as it is shown.

- One table of the web view's IndexedDB, a row for each question, under
  `person|organization|space|question`: a space, an organization or a person goes
  with one range delete. The sizes are in an index, so room is made without a text
  being read. Answers that come together are written in one transaction, and one that
  has not changed is not written again within a day.
- Nothing of an organization is written before its settings have been read in this
  start: they say whether copies are allowed.
- A start uses it only while the device says that this person is signed in. A session
  that ended, or another person's, empties it.
- Of a long list the first part is kept; a search and what an administrator only views
  are not. Texts that were not sent are stored elsewhere, and its limits do not touch
  them.
- **The files that were opened are kept beside the pages** (`web/src/lib/openedFiles.ts`,
  `fileShelf.ts`), so that a page opened before has its pictures, its cover and its
  attachments without a connection. That is so in a space that is not kept on the device; a
  kept one has its files from the engine.
  - Kept is a file that was shown in a page or as its cover, or opened by its link; no film
    and no sound; at most 25 MB a file and 200 MB together, in a database of their own
    (`pb.opened`), so that no file takes the room of a text. The least recently opened goes
    first. A device without room for one is no fault that is told.
  - They are shown only while the server cannot be reached. With a connection the file is
    always the server's, and takes the place of the kept one when the connection is back.
    One that is not here is said to be so, as before.
  - Their keys begin as those of the pages do, with the path from the root of the space at
    the end; the version (`ETag`) is beside it. They are kept on the same conditions and go
    with the same events: a sign-out, a session that ended, another person, a space or an
    organization that is lost, an organization that allows no copies. A file the server
    refuses goes, as do those added to a page that was deleted or refused. What was deleted
    or moved here since is applied when a file is looked for.
  - **A picture is not downloaded twice where that can be avoided.** Once it was shown, the
    page asks the web view for the answer it still has (`only-if-cached`), which asks nothing
    of the network. A shell that caches none, as on iOS, has no such answer. Then, and for
    every file that is opened by a link, the server is asked once more, some seconds later:
    with the version where the file is here already. (After a link the web view may still
    have an older version than the one that was opened.) Where the web view says that the
    connection is metered, nothing is downloaded for this: a new file is not kept, and one
    that was replaced goes. WebKit does not say so. Where the server's version is the one the
    web view has the answer of, that answer is kept, on any connection.
  - **What is here is confirmed by the server alone.** An answer the web view had never takes
    the place of a kept file and does not make it newer. The time that is kept with a file is
    when the server was asked for it, so that what is deleted here while it comes is later.
  - At most two files are fetched and written at once, and two read. The database
    is waited for 0.5 s to say what is there, 2 s to read a file and 5 s to write; after that
    it counts as failed, and nothing else waits for it. The time of a read begins with its
    turn.
  - Covers and the pictures of the text are watched by the same code
    (`web/src/lib/brokenPicture.ts`): one that fails is asked about, and the kept one stands
    in only when the server does not answer. When the connection is back the server's picture
    is loaded beside it, and takes its place once it is there. One that fails three times so
    while the server answers is said to be unavailable, with a button to try again.
  - The address of a kept picture (`blob:`) is good in one window only. A copy of a text has
    the server's address in its place, and a page never takes in such an address
    (`web/src/lib/keptPicture.ts`).
  - **For the iOS shell:** it should keep the pictures it has just served in a small cache in
    memory, and answer a request that says `only-if-cached` (its cache policy is
    `returnCacheDataDontLoad`) from there, or fail it at once without the network. Then no
    picture is fetched twice there. Until it does, WebKit fetches each a second time. The
    cache goes with a sign-out.
- **What was written on this device after an answer is shown in its place**
  (`web/src/lib/ownTexts.ts`), also in a space that is not kept. The lists take title and
  first words from the texts here, and a page made or written here that a list lacks is
  added to it. A page the server has the text of opens with that text. For this
  the text of a page that was left, or was sent by itself, stays here: in a space that is not
  kept, of the last 20 such pages. An answer that came later than the text stands as it is.
- **Written on without a connection** (`openedPage` in `web/src/components/editor/unreadPage.ts`,
  `web/src/editor/openedCopy.ts`). There is no second store and no second way to send: the first
  key begins an unsent text ([connection.md](connection.md), "A page with unsent text") on the
  file and the draft that the kept answer has.
  - It opens once the app counts as not connected, never while the server may still answer.
    Only looked at, nothing is stored and nothing counts as unsent; after the return the page is
    shown as the server has it by then, or as not found.
  - The text notes that it was typed on such a page (`opened`), and always has the body, also
    where only the title was written. If nothing of it was ever sent and there was no draft, it is
    stored on the file it was typed on, as by an editor that was open all along: the server
    merges it with what others saved, and what cannot be merged is asked about.
  - A text of which only the title or the properties were written has no body. In the apps it says
    which one it was written over (`under` in `web/src/editor/draftStore.ts`), as that was on
    screen: at most what a change of the body stores anyway. Where there is no room it goes, after
    the spare copies of other pages and before what the person wrote. Without that the body is taken
    from the kept answer only where this is proven to be of the same file and the same draft, or none
    (`bodyUnder`): a draft comes and goes without a new file. Else the page stays to be read, and the
    usual question decides after the return. The same holds in a space that is kept on the device,
    and for the page that is shown to be read. A page deleted elsewhere is put back with that body.
  - A copy that the server confirmed always counts as going on from that draft (`parseDraft`), also
    where it was sent without an editor: a draft discarded elsewhere does not come back unasked.
  - Where the server gives such a draft merged with what others wrote, and nothing was typed since,
    the editor shows that before it goes on.
  - With a draft in the kept answer, the text goes on from that draft. Another draft there by
    then, or none and a file that is not what the draft said, is asked about.
  - It stays to be read, with the words there are, where the person may not write, where the
    kept answer does not say its file or its draft, and where there is an unsent text of the page
    that cannot be opened, or its source text.
  - The title, the properties, the checkboxes and the source view are parts of the text and
    work. What needs the server fails with its message: moving, deleting, sharing, history, a
    version, the icon and the cover. So does adding a picture or a file: its address comes from
    the server, and until then nothing of it is in the text.
  - A page that is shared on its own is not kept, and does not open without a connection.
- **What this device deleted or moved is right at once**, in every space, also after the app
  was killed. Each such change is noted in its order when the server, or the device, has
  taken it (`web/src/lib/sinceDevice.ts`, the record that corrects the lists of a kept
  space too), with what must survive the end of the app (below). The answers in memory are
  corrected with it (`web/src/lib/answerChanges.ts`). The answers in the store are not
  rewritten: each has the time it came, and what was changed after that is applied when it
  is read. So a deletion waits for no database, and nothing that is saved meanwhile is
  written over. A refused change alters nothing, and a later answer stands as it is.
  - A text that was not sent is never altered by it. Its page is listed in its new folder
    after a move, and after a deletion it can still be opened.
  - The kept text of a page that was deleted by name is removed at once. That of a page in a
    deleted folder is not shown any more, and goes when it is old.
  - The last 500 changes of a space are noted, naming 5000 pages in all. An answer from
    before what was forgotten is shown as it came.
  - A folder that was renamed has no kept list under its new name until it is opened there.
    What others changed shows until a list is read again.
- **What must survive the end of the app is written twice** (`web/src/lib/lastingStorage.ts`).
  Chromium writes `localStorage` to the disk some seconds late, and later still after many
  writes, so an app that the system ends loses the last of it. In an app the texts
  (pages, their source, quick notes, templates, to-dos not sent), the preferences (whether the introduction
  was seen among them), the language, the theme and its colors, who is signed in and the
  answers about keeping a space therefore go
  to IndexedDB at once as well (`pb.changes`), and a start puts back what `localStorage`
  lacks before the first screen.
  - The table belongs to the `localStorage` that has its id. A shell empties that at a
    sign-out, before any script of the next page; a table of another id is never read and is
    emptied, also when the shell could not take the database away. What is written before the
    id is on the disk, in the first seconds, is lost with a kill.
  - `pb.signedIn` is never put back where it is absent: then nobody is signed in.
  - A shell may empty the storage once more at the next start, when the app was ended within
    half a minute of a sign-out, and leave only `pb.signedIn` of the person who has signed in
    since. What that person did here is then put back from the table, which knows of each
    change who was signed in.
  - The language is read before the table. If the table has another, the page loads once more
    before anything is drawn.
  - An unsent text that comes from the table only after the person typed on in its place is
    put beside theirs. A tab that views the app as a person writes nothing to it.

**Storage.** The settings have one section "Storage" with two parts: **this device**, in an
app, and **the cloud**, with an account. An app with an account has both and a choice between
them, which is in the address (`/settings/storage?part=cloud`; the device where none is
named); a browser has the cloud alone, a local place the device alone. The former section
"Usage" (`/settings/usage`) leads to the cloud.

**The cloud** shows what the person's spaces take on the server, by what the server measured
last ([api.md](../api.md), `GET /api/account/usage` and `/spaces`): a ring of pages with their
history, attachments and what is left of the limit; the number of spaces and pages; and the
spaces by size. A space opens what there is for it, its pages and its settings; nothing is
deleted from that page. The sentence says from 80 % of a limit on that it is nearly reached.
A space in a repository of the person's own is listed with 0 B and why.

**This device** shows what the app takes on the device by kind: kept spaces, downloaded attachments,
recently opened pages, changes that are only on this device, and pages without an account.
The engine measures its part ([api.md](../api.md), "The room a device gives") and the web
app counts the answers and files of this section itself. No shell has anything to do for it.

- Sizes are what the disk gives up when something goes. They are kept over a start and
  renewed beside the work, never in the background.
- **The page waits for nothing.** It is drawn with the sizes of the last time, which are kept
  with the person's answers (`web/src/lib/lastSizes.ts`), and asks beside it. Where none are
  known its head is there with the ring turning.
- The ring lies over what it says in a narrow column and at the left of it in a wide one, by
  the width of the column, so that the head fills it with one kind as with all of them.
- What can be fetched again can be removed there: downloaded attachments, opened pages, a
  kept space. **Nothing of the person that is only on the device is removed from that page**; a
  space with such changes shows them instead. Nor is one that the server does not give any more:
  the page says that it is no longer shared and until when it is kept.
- **How many downloaded attachments are kept is chosen there**, for the account on this
  device: up to a size, or without a limit, and for how long after they were last opened.
  The engine lets the rest go, the least recently used first, never what is not sent, and
  leaves the device 1 GiB whatever was chosen above the app's own limit.
- **The files opened in spaces that are not kept count as downloaded attachments** (above):
  in the size, in what clearing frees, for the time after which they go, and for the limit:
  they have what it leaves beside the engine's attachments, at most 200 MB, and 200 MB where
  there is no limit. The engine is asked for both when a file is kept, at most every 10
  minutes, and when the limit is changed; until it answers, what it said last holds, and 200
  MB where it never did. Clearing removes both, whichever of them fails, and then says so.
- **Content left by other accounts** is one row with one size, where the engine lists their
  folders (`others`, [api.md](../api.md), "The room a device gives"): those folders, and the
  texts those accounts typed on this device and did not send. It says neither whose nor what:
  no name, address, id, count, title or date. It is not part of the cache. "Clear" asks first,
  and says that changes those accounts have not sent are lost; nothing goes by itself, and
  nothing of theirs can be viewed, saved or sent.
  - Only what was there when the question was asked goes, and a text that changed since
    stays. The folders go first; while one stays, the texts stay, and the row says that not
    all could be cleared. Where an answer is lost, the engine's list says what is left.
  - A text goes only where its key names another account: never one of the person signed
    in, nor one that names nobody. What another app shared keeps its journal (`pb.shared.`)
    while the item is there, or the item could be saved twice.
- The sizes come with those of the device's disk, where the system says them.
- The local place shows its sizes, and removes a space as its settings do. Its
  attachments are the only ones, so there is nothing to free.
- Not counted: the app itself, its updates, files the person saved, a folder the person
  chose for a space, and on a computer the files of a removed space that were left where
  they are. The page says so.

### 9.6 Connected, but nothing loads

The rules are one module in Core (`lib/connection.ts`, `api/exchange.ts`), for the apps and
for browsers, and [connection.md](connection.md) describes them in full: what counts as an
answer, the pings, when the app counts as not connected and as connected again, what is
asked again, and what is said. In short: only an answer with `PetalBook-API: 1` is ours; the
system's "online" is never proof; two failed pings mean "not connected", and any answer of the
server ends it. `401` and `403` are answers. A certificate error is never passed over, and
there is no "continue anyway".

**Time limits** (`api/limits.ts`), measured by a clock that ignores changes of the date:

| Request | Limit |
|---|---|
| Ping | 5 s, the second 8 s |
| Reading | 15 s to the first byte, 60 s for its one repeat, 10 s while not connected |
| The rest of an answer | A reserve of 10 s that runs down, and that each KB received fills by a second |
| Text of a page | 15 s, and a second more for each 8 KB, 120 s at most |
| Sign-in steps | 30 s |
| Signing out | 15 s |
| Other changes | 60 s |
| Upload | 30 s without a byte on its way out; 60 s for the answer after the last byte |
| Import, export and other long work | 5 min |

**An app starts with what the device has** (owner). It does not wait for the server, there is no
page to try again on in between, and no button that chooses the device:

- The session, the settings, the lists and the pages that were opened before are read from
  the device, for half a second at most, and drawn at once. The server is asked at the same
  time, and its answer takes their place (§9.5).
- Without a connection every kept space whose copy can be opened goes to the device by itself
  (`lib/deviceCopies.ts`). The bar at the top says "Not connected", with Try again.
- When the connection is back the space goes back to the server by itself, never while
  someone types. That rule, and that a page with a server draft never moves to the copy, are
  in server-spaces-offline.md §4.3.
- A page that is not on the device says so in its place and opens by itself when the
  connection returns.
- Only where the device has no session to show is there a screen with the cause and Try again,
  and "Open Pages on This Device" once those were used. With nobody signed in it is the
  sign-in page, without its form (§6.8).
- A browser has no copies and keeps no answers.

**Saving:**

- **Page text** is on the device before each request. After a request without an
  answer, the app asks the server what it holds before sending again. The draft's
  version makes a second store of the same text impossible.
- **Other changes** (new page, upload) whose answer was lost are sent once more, with the
  same `PetalBook-Request`, when the same server answers again: it makes them once.
  Otherwise the person is told that the result is not known, and decides.
- **To-dos** are written to the device first and sent from there, each once (docs/api.md,
  "To-dos", "In an app").

**Cases, each with a test.** A small server that misbehaves on purpose is kept in
Core and used by all platforms.

| Case | What happens |
|---|---|
| Sign-in page of a hotel or campus network; wrong certificate | "PetalBook cannot be reached through this network" |
| Name not found, connection refused | Not connected within 3 s |
| Proxy or VPN that swallows requests | Not connected at the limit |
| Very slow or lossy | Stays connected; "Slow connection"; text waits on the device |
| Hangs after the headers | Ended once the reserve of 10 s has run down |
| Some requests work | Only the failed part says so |
| 5xx from us or a proxy | A read is asked for once more; a failing ping leads to "temporarily unavailable" |
| 429 | Waits as told; nothing is lost |
| Answer to a save lost | Stored once |
| Waking from sleep | Old requests are dropped and a ping is sent; no message for the first 5 s |
| Wi-Fi to mobile and back | Old connections are closed; no message if the ping succeeds |
| On and off every 10 s | The label stays, and the bar does not come and go each time |

**No spinner without an end:** after 10 s the page says that loading takes longer than usual,
after 5 s where nothing else is on the screen; at the limit there is a result or a reason
with Try again.

## 10. Updates and compatibility

**Compatibility starts with version 1** (owner, 2026-12-22). Before it nothing is
official in any repository, and the schema, the API, the bridge and stored formats
may change or be thrown away. Until then only the fields are reserved (version,
`api`, the lowest versions); no compatibility is built or tested. An app and a server
that do not fit say "Update PetalBook to continue", and test data is made again. Rules
marked "from version 1 on" wait for it.

The parts and their update paths:

| Part | Updated by | Must match |
|---|---|---|
| The shell, the engine and the interface in the package | An app release: the desktop app and the Android app from the website fetch it themselves (§7.9), the others get it from their store | Each other: one Core release |
| A newer interface | A signed update, used at the next start | The shell and engine versions it names |
| The server | A deploy | From version 1 on, every interface at or above the minimum |

**Updates of the interface.** Every app contains a complete interface, so the
first start works without a network. Newer ones arrive in the background, from the
first version on every platform (owner, 2026-12-21).

1. After the first screen, and then every 6 hours, the app's own process asks the
   official server for `/app/ui/<platform>.list`: the interfaces on offer, each with
   the app versions it is for ("An interface for each app version", below).
2. It checks the list's signature with the public keys inside the app, takes the newest
   interface that is for its own version, checks the hash, and
   unpacks into a new folder. The private key never lies on the server, so a
   broken-into server cannot send code to apps.
3. **It is used at the next start**, never under an open page. A desktop app left
   running offers "Restart to update".
4. If the new version does not report `app.ready` within 20 seconds, the app
   returns to the last good one and does not try that version again. The same holds
   after three starts that ended early, each in front long enough for a good interface
   to report. A start nobody saw counts for nothing.
5. A version older than the one in the package is refused, and so is a list with a
   `serial` at or below the lowest one compiled into the app. A version that was
   fetched but not used yet is deleted when a newer list no longer offers it. From
   version 1 on, text stored on the device stays readable by the version before.
   Drafts are the exception: when their format changes it gets a new key prefix
   (`pb.draft2.` after `pb.draft.`). An older interface then neither shows nor
   touches the newer text, and it is there again in the version that wrote it.
6. For a serious flaw the server names a lowest interface version. The app then
   updates before it opens the account.

| Platform | What an update may contain |
|---|---|
| Desktop | Anything that the installed app supports |
| Android | The same. [Google Play](https://support.google.com/googleplay/android-developer/answer/16559646) exempts JavaScript in a web view |
| iPhone, iPad | **Corrections of what is already there:** faults, wording, looks, speed. New features wait for the store version. [Guideline 2.5.2](https://developer.apple.com/app-store/review/guidelines/) forbids downloaded code that "introduces or changes features or functionality" |

- iOS has its own update line, so an update that is not allowed there is not
  offered there. Some review risk remains even for corrections. The app also works
  fully without updates, so turning them off for iOS is one setting on our side.
- An update that needs a newer app or engine waits for that app's own update.

**An interface for each app version** (owner, 2026-12-22). With one newest interface
for all, an app too old for it would get nothing more, not even a correction, and one
that got it anyway would show parts that its native half does not have. So the list
holds one interface for each line of app versions that is still supported:

```json
{
  "platform": "ios",
  "serial": 42,
  "interfaces": [
    { "version": "20270312.091500", "app": { "from": "1.3.0" },
      "url": "/app/ui/ios/20270312.091500.zip", "size": 5242880, "sha256": "…" },
    { "version": "20270313.140210", "app": { "from": "1.2.0", "before": "1.3.0" },
      "url": "/app/ui/ios/20270313.140210.zip", "size": 5120000, "sha256": "…" }
  ]
}
```

- **List and signature are one file**, `/app/ui/<platform>.list`: the first line is the
  Ed25519 signature in Base64, and everything after its line feed is the list, whose
  exact bytes are signed. As two files they could be read from before and after a
  change, and a withdrawal would come late. An app refuses a list with a lower `serial`
  than the last one it accepted, and one for another platform.
- **The app knows two public keys**, one in use and one in reserve, whose private half
  is kept apart from the first and never used while all is well. Once an app has
  accepted a list signed with the reserve key, it refuses the first one for good,
  deletes the interfaces that came with it and starts from the one in its package. The
  `serial` of the two keys is counted apart: otherwise a thief could sign so high a
  `serial` or version that nothing could follow it. So a key that is lost or stolen can
  be replaced without waiting for an app release; the next release then brings a new
  reserve. A stolen key still works on an app until that list has reached it.
- `engine` is named only by an interface that needs one, and an app without an engine
  leaves such an interface alone. `sha256` is in hexadecimal. An archive has `index.html`
  at its top.
- **The version of an interface is the moment it was built**, in UTC: `YYYYMMDD.HHMMSS`,
  compared as numbers. It is not the app's version and not Core's: so a correction for an
  older app, built from an older commit, is still higher than everything before it. One
  tool makes it (`scripts/interface`), and it is also in the package as `version.txt`. No
  version and no `serial` is used twice. The tool keeps a record of all of them, as a
  version that was withdrawn is in no list any more; it refuses one that is not higher,
  and signs nothing without its record. The interface inside a new app is higher than
  every update offered to that app. A correction is built from the Core of the released
  app, without what came to `main` since.
- **The app chooses, not the server.** The list is one file for everybody and can be
  cached; a mistake or a break-in at the server cannot give an app an interface that is
  not signed for its version.
- **The server's half.** The operator names a folder with what the tool made and the two
  public keys (`--interface-dir`, `--interface-key`, `--interface-reserve-key`); without
  them nothing is offered, and the server says so (docs/api.md, "Interface updates for the
  apps"). At start and then every 15 seconds the server checks each list by the apps'
  rules: the signature, the platform, every field, the `serial`, and the size and hash of
  every archive. The key, `serial` and hash of the last good list seen are kept in the
  state database, whether or not its archives were there, so an older list, the same
  `serial` on another list, or the first key after the reserve is refused after a restart
  too. One wrong offer refuses the whole list. A file that is no good list leaves the one
  before on offer while the server runs, as it may be an upload under way; a good newer
  list whose archives are not there whole ends the offer, as the one before may hold just
  what was withdrawn, and that one is not offered again. Only archives of the list on offer
  can be fetched. An app checks everything again: these checks keep mistakes from reaching
  it, and are not what protects it.
- **Not built yet: the lowest interface version** (point 6 above), neither in the server
  nor in the apps. Until then a withdrawal stops new downloads only: an app that already
  uses the interface keeps it until it gets a higher one.
- An address in the list is always `/app/ui/<platform>/<version>.zip`.
- An interface is offered only to versions it was tested with. `before` is left out for
  the newest line only.
- **A new feature with a native part comes with the app's release**, which carries its
  interface. Updates between releases stay inside what that release can do.
- **The parts that meet are drawn from one source.** The names, order and icons of the
  native navigation, its colors and the length of its transitions come from the
  interface that is running, so a changed look reaches both halves at once. Slice A1
  gives this a call. Until the interface has answered, the shell shows what it had last.
- **What a shell lacks is not shown.** The web asks `has(name)` (§7.1) and leaves the
  entry out, or uses the browser's way. There is no button that does nothing.
- An older line gets corrections of data loss, security and faults that stop work, not
  every change. It ends when the lowest app version is raised.

**Versions:**

- Every call the shell or the engine makes to the server sends
  `PetalBook-Client: desktop/<app version> (os <os>; bridge 1; engine <version>)`,
  and the web interface sends the same header with `web <build>` (docs/api.md,
  "What a client says it is, and request numbers"). It says what to show and
  count, and is never used for a permission.
- `GET /api/meta` has `api` (an integer that rises when a route used by apps
  changes incompatibly, now 1) and `clients`: `{"desktop": {"min": "0.4.0"}}`, read
  from the site's settings (`apps.minVersion.*`), so raising the minimum needs no
  deploy. The newest version is not in it: an app learns that from its own update
  source, and a second place could only disagree. The lowest interface version is not
  built yet; its answer is reserved: `426 interface_too_old`. The web keeps every text, does
  not sign out, and says that the app has to be restarted to update.
- **From version 1 on, the server only adds to its API** for apps at or above the
  minimum. Core's contract tests then run from the oldest supported version before a
  release; this is not a new CI job.
- **An app below the minimum** gets `426 client_too_old` for whatever it asks of the
  server, before anything is read or written; the exceptions are in
  [api.md](../api.md), "An app that is too old". The app shows that it has to be
  updated, and only the way to the server is closed until then. Copies kept on the
  device and the local place stay readable and writable, and unsynced changes are kept
  for after the update or can be exported before it: an old app never loses data, it
  only stops writing to the server.
  - The answer carries no download address. The app knows where its updates come from,
    and an address from a server would be a way to hand somebody a false app.
  - The bar that says it has a button where the app can help: "Check for updates" in an
    app that updates itself (§7.9), else "Update" where the shell lists
    `update.store`, as an app from a store does. Where both are listed there is only
    the first. `update.store` has no payload: the shell opens its own page in the
    store it came from, the page neither gives nor learns an address, and nothing of
    an unsent text depends on it. An app that has neither shows no button.
  - The session is still given. Without it an app that starts would not know whose
    device it is and would show the sign-in page in front of what is kept there.
  - What says that a copy has to be removed is still heard, so that an administrator's
    removal does not wait for an update.
  - A minimum is a site's setting, never an organization's: all of them share the server.
- **An app newer than the server** reads `api` and hides what the server lacks
  (for example "Keep on this device" without §9.3). It never blocks.
- **What an app sends has a number of its form** (`form` in `apply`), and the server
  reads every form a released app sends. **It never refuses text written offline
  because a rule about content became stricter.**
- **Unknown values**, such as a new notification kind, never break a page. This
  gets a test.
- The minimum is raised only for a security or data reason. A Chromium
  security fix is a reason for an app release of its own.

### Before the first answer

What everybody may see before signing in (the site's links, the contact address,
the ways to sign in) is drawn in the first frame, and the answer of `GET
/api/auth/providers` then takes its place. From the first of these that there is:

1. what the server wrote into the page (docs/api.md, "`GET
   /api/auth/providers`"); a packaged interface has none;
2. what the server said last, kept on the device;
3. in an official app, the official server's defaults, so that also a first start
   that never reached a server shows them.

The defaults are in one file, `web/src/lib/officialDefaults.ts`, and are
compiled in **only when the interface is built with
`VITE_PETALBOOK_OFFICIAL=1`** (off otherwise: a build for another server has
none). A Core release has such a build as a file of its own,
`petalbook-web-official-<tag>.tar.gz` (§12); a shell that builds the interface itself
sets it for `npm run build`, and whoever
builds an interface update for the official apps sets it for
`go run ./scripts/interface build`, which passes it on. A change of the file
needs no release to reach people whose app has heard from the server.

## 11. Security review points

- **The client carries no server code** (§1, §5), so a flaw in accounts,
  administration or provider code cannot be reached on a person's machine, and
  the client does not ship the server.
- **Loopback exposure.** Other users of the machine can reach a loopback port,
  and so can any web page through the browser. Option 2 of §6.4 opens no port.
  Option 1 needs the per-launch secret on every request, the existing `Host`
  check against DNS rebinding, the cross-site checks, and a secret that is
  never in a URL, argv or the environment. Processes of the same user are
  outside the model: they can read the repository files directly.
- **Electron hardening, ours to keep.** In every window context isolation and
  the sandbox on, Node integration off, `webSecurity` on; one preload exposing
  only `petalbookShell`, never `ipcRenderer` or any Electron or Node object;
  every IPC handler checks its sender (§7.3); the CSPs already served; a
  session permission handler denying camera, microphone, geolocation and the
  rest; fuses set at packaging (§6.7 S3); a supported Electron release. The
  shell is checked against Electron's security checklist at S1 and at each
  Electron major upgrade.
- **The bridge as an attack surface.** The allowed origins are those of §7.3, top
  frame only, checked in the main process. Another company's captcha is not
  loaded in an app window; a site that serves apps uses the server's own image.
  The bridge has nothing dangerous in it (§7.3), so a missed check exposes little.
- **Carried requests.** No redirect is followed, and no answer of `/api` is shown
  as a page (§6.9).
- **Navigation.** The window may show only its place's origin. `will-navigate`
  and the window-open handler cancel any navigation or new window to another
  origin and hand http and https links to the system browser
  (`shell.openExternal`, only after the scheme check). The interface on the
  device has the CSP the server's web has (`frame-ancestors 'none'`, `connect-src
  'self'`). The window never shows a provider's sign-in page.
- **The engine's cross-site rules** stay on in app launch mode; only the
  secret, and for option 2 the custom origin, are added.
- **Interface updates** are signed with a key that is not on the server; an older
  version is refused (§10).
- **Auto-update integrity.** Unlike Tauri, Electron has no update signature
  apart from the systems' code signing: macOS checks the update's code
  signature, and a Linux AppImage has no check at all. So the list of releases
  carries a signature of our own (Ed25519). The app has the public key built in
  and compares every package with the list before anything runs; an older list
  is refused. The private key lives only in the release environment's secrets,
  with an offline backup.
- **Linux sandbox.** Chromium's sandbox on Linux needs unprivileged user
  namespaces or a setuid helper; some distributions restrict the former. The
  app must not ship with the sandbox off to get around it (**to verify** how
  the AppImage and `.deb` behave on such a distribution, S1).
- **Secrets at rest.** The refresh token only through the system's credential
  store (§8.4); no plain-text fallback. The launch secret only in memory. The
  repositories and the state database are as private as the person's other
  files; the app does not encrypt them (disk encryption is the system's).
- **Crash logs** carry the engine's and shell's own messages, versions and
  stack traces, never page text, titles, paths of pages, URLs with tickets or
  tokens. The engine's log lines are reviewed for this before S1 ships (they
  are written for an operator, who may see paths); the shell redacts query
  strings. Reports are written to a local file; one is sent only when the
  person presses "Send report", after being shown what it holds (§13).
- **Deep links** are untrusted input: a link may only open a path in a place
  (`nav.open`), never sign in, sign out, change a setting or start a sync.
- **The sign-in redirect listener** listens on `127.0.0.1` only, checks `state`
  and `iss`, and closes after the right request; PKCE and the secret of the
  sign-in make a stolen code useless. The browser is opened at an address of the
  listener that is good once, so nothing of the sign-in stands in an argument.
- **The git binary** the app ships is covered by the app's code signature like
  the rest of the bundle; the engine runs only that one (`--git`).

## 12. Repositories and build layout

| Repository | Holds | Visibility |
|---|---|---|
| `PetalBook-Server` | The server-only code: accounts, organizations, the administration's server logic, providers, quotas, mail, the authorization server, the state database, `cmd/petalbook` | Public |
| `PetalBook-Core` | The engine and client packages, `cmd/petalbook-engine`, the whole web app (the administration screens too, for now), the bridge contract (§7) | Public, AGPL-3.0, the CLA kept |
| `PetalBook-Desktop` | The Electron shell only: main process, preload, packaging, build script | Public |
| `PetalBook-iOS` | The native app for iPhone and iPad (§9.4) | Public |
| `PetalBook-Android` | The native app for Android (§9.4) | Public |

**A Core release** is a tag `vX.Y.Z` with: the engine with the web embedded
(`CGO_ENABLED=0`; Windows, macOS, Linux; amd64 and arm64); the web bundle on
its own, twice: `petalbook-web-<tag>.tar.gz` for any server, which is also the one in the
engine, and `petalbook-web-official-<tag>.tar.gz` with the official server's defaults
(§10), which the official apps take for the pages of the account; and a checksums file (`SHA256SUMS`, the SHA-256 of each artifact). The tag
is also the Go module version. Planned, each a file of the release once it exists:

- the bridge contract (its major version and the TypeScript declaration of calls and
  events), against which a shell's build checks itself;
- the engine as a phone library (§9.4). Until then the app that has it builds it
  from Core.

The words and the looks are not files of a release. The words of the interface are in
`web/src/i18n`, those that a shell draws itself in each shell (§6.8), and the colors come
over the bridge (`theme.colors`, §7.2).

**A platform repository says which Core it takes**, the desktop and Android in one file, `core.json`:

- **PetalBook-Desktop** names a Core release and the SHA-256 of each artifact it takes.
  Its build downloads them and refuses a hash that differs; raising the version is a pull
  request changing that file. It builds nothing of Core from source. It places the engine,
  and on macOS and Windows the git build that `git.json` pins, outside the asar archive (an
  executable cannot run from inside it), and runs the packager. The shell depends on no Go package and no web source; the only links are the
  `--app-launch` protocol (§6.3) and the bridge (§7).
- **PetalBook-Android** names a commit of Core and builds the interface and the engine from
  it (`scripts/web.sh`, `scripts/engine.sh`).
- **PetalBook-iOS** has no such file yet: its `scripts/web.sh` builds the interface from the
  copy of Core it is given.
- **Planned:** the phone apps take a Core release as the desktop does, and every build
  refuses a bridge major that its shell does not implement.

**The server depends on Core** as Go code and embeds its web app. Go refuses
imports of another module's `internal/` packages, so what the server imports is
at importable paths in Core (`petalbook.app/core/engine/...` and
`petalbook.app/core/client/...`). The server's `go.mod` requires
`petalbook.app/core` at a Core version, and `go.sum` holds its checksums, so a
release is pinned and verified, with no submodule to forget in the many
worktrees, in CI and in the Docker build. The vanity path survives a move of
the repository, which has happened once (2026-11-25).

**The `replace` fallback is in place.** petalbook.app does not serve the
`go-import` meta yet (one static answer pointing at Core's GitHub repository),
so the server's `go.mod` also has `replace petalbook.app/core =>
github.com/PetalBook-Official/PetalBook-Core <version>`: Go fetches the module
by its GitHub path and accepts it because Core's `go.mod` declares the required
path. The `require` and the `replace` are changed together, only by `make
core-bump V=<version>`. When the domain serves the meta, the `replace` is
deleted and nothing else changes. Changing both repositories at once uses a
local, uncommitted `go.work` (§4). The server's `make core-tree` makes a
writable copy of the pinned version in `.core/<version>` (the module cache is
read-only, and the suite installs its packages beside itself); the web app is
built from that copy and embedded in a small package of the server's own, and
the server's contract run takes its suite from the same copy.

**CI.** Core runs the Go and web jobs (engine, client layer, `--app-launch`, `--git`,
`shell.ts`), the Go tests on Windows too; the server its Go job and contract run against
the pinned Core; PetalBook-Android its build and tests; PetalBook-Desktop its
three-system builds on a tag and by manual dispatch, and nothing on a pull request.
PetalBook-iOS has none yet. A per-pull-request desktop build is asked first. The engine's contract run is Core's `make contract`, in
Core's CI; the server's postgres job runs Core's suite from the tree of the
pinned version against the server (`make contract`).

## 13. Decisions and the open question

**Decided by the owner (2026-12-03).**

1. **Server spaces in the app use the interface on the device and the server's
   data** (owner, 2026-12-21; it replaces the live web app of 2026-12-03).
   **They must also work offline**: the same window is then served by the engine
   from the app's own copy, and changes are sent when the connection returns. No
   release is called complete without it.
2. **The license.** PetalBook-Core is AGPL-3.0, keeping the CLA. What was
   already public stays public under its license. The server and the clients
   are separate repositories, hence the early split (§4).
3. **Crash reports are sent only when the person presses a button.** A report
   stays a local file; "Send report" shows what it holds and sends that one
   report to the official server, and "Copy report" stays beside it. Nothing
   is sent by itself, and no setting turns automatic sending on. A report
   holds the engine's and the shell's own messages and versions and never page
   content (§11). The server's endpoint that receives a report is to be built
   with S3, and the privacy statement (5.15) names it before the first outward
   release.
4. **Linux is in the first release**, as AppImage and `.deb`. What S1 has to
   show is how, not whether: the Chromium sandbox on distributions that
   restrict user namespaces, the credential store where there is no Secret
   Service, and updates (Electron itself has no updater for Linux).
5. **No app lock in the first releases**, on the desktop or on phones (§8.5).

The repositories, the early split and the phones are decided in §1.

**Open.**

- **Signing identities and the update feed.** Under whose name are the Apple
  Developer account and the Windows signing identity (the legal entity the CLA
  assigns to, or a maintainer for now), and where is the update feed
  (PetalBook-Desktop's releases, or an official domain)? *Recommendation:
  the entity the CLA names, once it exists; until then unsigned beta builds
  for the team only; the feed on the official domain, so the repository can
  move without breaking installed apps.*

## 14. To verify

Facts this design relies on that could not be checked from documentation:

- The engine on macOS, by hand: its tests run there with each release. On Windows they run
  with each pull request that changes the code, and the desktop app has run on Windows 11 (a virtual machine).
- Electron's custom scheme through `protocol.handle`: streaming of large
  request bodies and of downloads, cookies and `localStorage` under the
  privileged `standard` scheme, and the origin the engine sees.
- Downloads (`will-download`), file pickers and drag and drop in a sandboxed
  renderer; the preload running before page scripts on every top-frame
  navigation and not in subframes; session cookies dropped on exit; WebAuthn in
  the window on each system.
- The carrier (§6.9), in F1: cookies in the window's partition, large uploads and
  downloads, canceled requests, the event stream, `redirect: 'error'`, and which
  certificate error is reported. If carrying at the server's address fails, the
  desktop uses its own scheme as iOS does, and passkeys on Windows go to the
  browser.
- That every picture address follows the choice between `/api` and
  `/device/api`; the start time on a slow connection (F1).
- iOS: storage under the custom scheme, downloads, password and code suggestions.
- Before each store submission: Apple's and Google's texts on downloaded code
  (§10). Apple's developer agreement has not been read for it.
- Whether macOS asks for the keychain again after each update of a build without a
  signing identity.
- `safeStorage` on each system, and how to tell a real Linux backend from the
  fallback on the pinned version.
- The Chromium sandbox on a distribution that restricts unprivileged user
  namespaces, for the AppImage and the `.deb`.
- The current Electron version to pin, its fuse names, the installer sizes and
  memory with one open page on each system.
- The git build to ship on Windows and macOS, its size, the oldest git the
  allow-list accepts.
- The title bar (§7.5) on a real Windows, macOS and Linux desktop: where the
  system puts and centers its controls, the transparent ground behind them and
  their hover, dragging with a finger and a pen, the right click and double
  click on the row, Windows' snap layouts, and full screen.
