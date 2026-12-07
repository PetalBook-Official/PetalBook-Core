# PetalBook Core

English | [简体中文](README.zh-CN.md)

The engine, the client layer and the web app of PetalBook: the parts that the
PetalBook server and the app clients share.

**Status: early (v0).**

## What is in it

- **The engine** (`engine/`): pages (Markdown files in a Git repository), the
  index, Git storage and one space. It knows nothing of accounts,
  organisations or the server side of HTTP.
- **The client layer** (`client/`): the HTTP handlers the web app calls
  (`localapi`), each person's state (`userstate`, `localstate`), drafts
  (`drafts`), what the commands share (`cmdenv`), and the handler that serves
  the web app (`webui`).
- **The web app** (`web/`): the React interface, its API layer, and the API's
  contract tests with the recorded shapes of the answers.
- **The engine command** (`cmd/petalbook-engine`): serves one local space on
  this machine, with no accounts, and the web app embedded
  (`make release-engine`).

[The PetalBook server](https://github.com/PetalBook-Official/PetalBook-Server)
imports the `engine/` and `client/` packages, and builds the web app from the
sources of the Core version it pins and embeds it; the app clients take the
web app and the engine.

The module path is `petalbook.app/core`. The domain does not serve it yet, so
a module that uses Core points the path at this repository:

```
require petalbook.app/core v0.1.0

replace petalbook.app/core => github.com/PetalBook-Official/PetalBook-Core v0.1.0
```

## Build and test

Needs Go (the version in `go.mod`) and Node.js.

```bash
make release-engine   # the engine, web app embedded: ./petalbook-engine
make engine           # the engine without the web app
make web              # the web app, in web/dist
```

```bash
./petalbook-engine serve --space ~/notes
```

Then open http://127.0.0.1:8080.

**Development.** The engine and the web app's dev server run side by side; the
dev server passes `/api` on to the engine:

```bash
make run SPACE=~/notes
```

```bash
npm --prefix web install
```

```bash
npm --prefix web run dev
```

Then open http://localhost:5173.

**Checks.**

```bash
make check            # before every push: Go and web checks and tests, then the contract tests
make check-go         # gofmt, go mod tidy, go vet, the Go tests with -race
make check-web        # the web typecheck, ESLint, Prettier check and tests
make contract         # the single-user contract tests against the engine
make test-fullsize    # the full-size stress tests, without -race
make test-casefold    # the tests on a case-folding file system (Linux)
make cross-compile    # the engine builds for other systems without cgo
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Layout

| | |
|---|---|
| `engine/` | the engine: `space`, `gitstore`, `index`, `page`, `langtag`, `sentence` |
| `client/` | the client layer: `localapi`, `userstate`, `localstate`, `drafts`, `cmdenv`, `webui` |
| `internal/` | used only inside this module: `links`, `icons`, `yamlfile`, `sqlitefile` (the name SQLite opens a database file by), `osfile` (files read and replaced while open, on Windows too), `importer`, `webdist` (the web app the engine embeds), `boundary` (the import rules), `testlink` (symbolic links for tests) |
| `testguard/` | a helper for tests, which the server's tests use too |
| `web/` | the web app |
| `cmd/petalbook-engine` | the engine command |
| `scripts/` | the contract and case-folding test runners, the lanes `make check` runs in, and the icon generator |
| `docs/` | [The HTTP API](docs/api.md); design documents in [`docs/design/`](docs/design/): [app clients](docs/design/apps.md), [the engine and server boundary](docs/design/boundary.md), [storage and sync](docs/design/storage-and-sync.md), [data model](docs/design/data-model.md), [editor and frontend](docs/design/editor-and-frontend.md), [API shape](docs/design/api-shape.md), [several local spaces](docs/design/local-spaces.md) |
| `spikes/` | early experiments, not built or maintained: [Markdown](spikes/markdown-roundtrip/README.md), [search scale](spikes/search-scale/README.md), [render parity](spikes/render-parity/README.md) |

## Stability

This is v0: the Go API of `engine/` and `client/` may change between minor
versions. A tag, once pushed, is never moved or deleted.

## Licence

[AGPL-3.0](LICENSE)
