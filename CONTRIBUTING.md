# Contributing

English | [简体中文](CONTRIBUTING.zh-CN.md)

## Before you push

```bash
git config core.hooksPath .githooks   # once per clone
make check
```

The hook in `.githooks/pre-commit` runs `gofmt -w` on the staged Go files, and
`prettier --write` then `eslint --fix` on the staged web files, and stages the
result (a file that is staged in part is only checked, never rewritten).

`make check` runs what a pull request must pass: gofmt, a clean `go mod tidy`,
`go vet`, the Go tests with `-race`, govulncheck, the web typecheck, ESLint,
the Prettier check and the web tests, side by side (`scripts/lanes.sh`), and
then the single-user contract tests against the engine (`make contract`). Each
target's output is printed whole when it ends, and a table of how long each
took closes the run. It needs no root and no database.

Two checks CI runs are not make targets here; run them by hand when you
change a workflow or add test data that looks like a key:

```bash
go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12
go run github.com/zricethezav/gitleaks/v8@v8.30.1 git --no-banner --redact=100 .
```

Before a risky change (storage, file names, build, release), also run:

```bash
make test-casefold    # the tests on a case-folding tmpfs (Linux only, kernel 6.13 or newer)
                      # not in CI (fsync stalls on the runners): run it before changes to file names
make test-fullsize    # the full-size stress tests, without -race
make cross-compile    # the engine builds for other systems without cgo
make release-engine   # the engine with the web app embedded
```

Every check is defined in the `Makefile`; CI calls those targets, so what
passes on a laptop passes on the runner.

## What runs where

- **Pull request:** `lint` (`make lint`, then actionlint and a gitleaks scan
  of the pull request's commits) always runs; `go` (`make test` in two groups,
  `engine/space` and the rest) when a change can affect Go; `web`
  (`make web-test`) when it changed the web app, the `Makefile` or
  `.github/`; `windows` (the Go tests without the race detector and the web
  build, on Windows with Git's default line-end setting) when it changed Go or
  the web app; `contract` (`make contract`) when it changed Go or the web
  client's API layer.
- **Push to main:** all of those, plus `compat` (`make test-fullsize` and
  `make cross-compile`) and `release`
  (`make release-engine`, and the tests of the web handler and the command
  with the real build embedded).
- **Release** (a `v*` tag): the tag must be on main with a passing ci run;
  `make check-go` runs again on Linux amd64, Linux arm64 and macOS; the web
  app bundle and the engine binaries for Linux, macOS and Windows are built,
  checksummed and attested into a draft release, which a maintainer
  publishes.

## Commits and pull requests

Write in English. A commit message, and a pull request title, is a plain
sentence that says what is now true: "A tag is renamed, merged or deleted
across a space as one change", not "Fix tags" or "feat: tags". The body says
why, and what was checked. Pull requests are squash-merged, so the title
becomes the commit on main.

## Work from several places

Work goes on in several places at once, and in every PetalBook repository. Whoever finds
a fault may fix it if its files are free:

1. Look at the open pull requests, and at the branches that are pushed but not merged:

   ```bash
   git fetch --prune
   for b in $(git for-each-ref --no-merged origin/main --format='%(refname:short)' refs/remotes/origin); do
     git diff --name-only "origin/main...$b" -- path/to/file | sed "s|^|$b: |"
   done
   ```

   If somebody else changes the same files, describe the fault instead of fixing it.
2. Open a draft pull request with the first commit, so that others see which files are
   taken. One fault for each pull request, with a test that failed before the fix.
3. A maintainer merges, and settles conflicts. A change that can be seen carries
   pictures, narrow and wide, light and dark.

Ask first when it touches the API or the contract with the apps, how data is stored,
sign-in or permissions, the design, or a dependency; and for new features.

## Dependency rules

The packages fall into sets, and `internal/boundary` holds each set to its
rules:

- **The engine** (`engine/...`, and `internal/links`, `internal/icons`,
  `internal/yamlfile`, `internal/sqlitefile`, `internal/osfile`,
  `internal/secretfile`) imports only
  the engine set: not the client set, and not `net/http`, `net/smtp`,
  `net/rpc` or a database server's driver. Its tests may use `net/http`, `testguard`,
  `client/userstate/userstatetest` and `internal/testlink`.
- **The client set** (`cmd/petalbook-engine`, `client/...`,
  `internal/importer`, `internal/webdist`) imports only the engine and client
  sets, and none of the server's mail, database, sign-in, OAuth or MCP
  libraries.
- **Nothing in Core imports the server's code.** The server depends on Core,
  never the other way round. A package of this module that the engine or the
  engine command reaches, and that is in no listed set, fails the boundary
  tests, so a new package joins a set on purpose.

## Changes the server depends on

The server imports `engine/` and `client/`, embeds the web app, and runs the
contract suite in `web/src/api` against itself. A pull request that changes
any of these says in its description that the server's checks were run
against it:

- the exported API of a package under `engine/` or `client/`,
- `web/src/api`,
- the recorded shapes (`web/src/api/fixtures/recorded/shapes.json`).

That means the server's `make check` passed with this branch in place of the
Core version the server pins. In a server checkout, write an uncommitted
`go.work` at its root:

```
go 1.27
use .
replace petalbook.app/core => /absolute/path/to/PetalBook-Core
```

and run `make check GOWORK=$PWD/go.work` there. The shapes are recorded against the server only, never against the
engine, and the files in `web/src/api/generated/` are written by the server's
tests; neither is edited by hand.

## Test size and speed

A few stress and model tests use a smaller size under `-race` (see
`raceDetector` in `engine/index` and `engine/space`); CI and `make check` both
use `-race`, so that is the size they run. `make test-fullsize` runs the full
size without `-race`; the `compat` job runs it on every push to main. A new
test of that kind does the same: both sizes. A test that changes a package
variable cannot run in parallel; the others that share nothing use
`t.Parallel()`, but those that measure time or memory (`timed`, `bounded`)
stay serial. Do not wait in real time: use a short, configurable interval,
and no `time.Sleep` that bets on a duration.

## Secret scan

The made-up keys that tests hold on purpose are listed in `.gitleaks.toml`,
each for one rule and one file. When a new test needs one, first see whether
it can be written so that it does not look like a key, and only then add an
entry.

## Dependency upgrades

Use only versions that have been published for at least seven days, for Go
modules, npm packages and GitHub Actions alike: a fresh release can still be
pulled or carry a problem nobody has found. To check a version's age, use
`go list -m -json <module>@<version>` (the `Time` field), `npm view <package>
time --json`, and for an Action the release page or `gh release view <tag>
--repo <owner/repo>`. Dependabot's `cooldown` is set to seven days (security
updates are not delayed by it), and `min-release-age=7` in `web/.npmrc` makes
`npm install` and `npm update` skip a version younger than that (`npm ci`
installs the lock as written and is not affected). Go has no such setting, so
check the `Time` before a `go get`.

## Branches and merging

`main` is protected. Every change goes through a pull request, and the one
required check is `ci`, which gathers all the jobs above (a skipped job is not
a failure).

## Versioning

SemVer tags: `vX.Y.Z`, and `vX.Y.Z-rc.N` for pre-releases. The project is
0.x: the Go API of `engine/` and `client/` may change between minor versions.
A tag is a version of the Go module, which the checksum database records, so
a tag is never moved or deleted; a mistake gets a new version.

## Contributor license agreement

Contributions from anyone other than the maintainers need a signed
contributor license agreement (CLA) before they can be merged, so that the
official builds can stay in the app stores. How it is signed is not settled
yet; until it is, a maintainer will say what is needed in the pull request.
