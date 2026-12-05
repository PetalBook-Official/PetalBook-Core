# PetalBook Core

PetalBook 的引擎、客户端层和网页端：PetalBook 服务器和各个应用客户端共用的部分。

The engine, the client layer and the web app of PetalBook: the parts that the
PetalBook server and the app clients share.

**状态：早期开发中（v0）。** / **Status: early (v0).**

## 里面有什么 / What is in it

- **引擎 / The engine** (`engine/`)：页面（Git 仓库里的 Markdown 文件）、索引、Git 存储和单个空间。
  它不知道账号、组织和 HTTP 服务端。
  Pages (Markdown files in a Git repository), the index, Git storage and one
  space. It knows nothing of accounts, organisations or the server side of HTTP.
- **客户端层 / The client layer** (`client/`)：网页端调用的 HTTP 处理器（`localapi`）、
  每个人的状态（`userstate`、`localstate`）、草稿（`drafts`）、命令行的公共部分（`cmdenv`）
  和网页端的处理器（`webui`）。
  The HTTP handlers the web app calls (`localapi`), each person's state
  (`userstate`, `localstate`), drafts (`drafts`), what the commands share
  (`cmdenv`), and the handler that serves the web app (`webui`).
- **网页端 / The web app** (`web/`)：React 界面、它的 API 层，以及 API 的契约测试和记录下来的应答形状。
  The React interface, its API layer, and the API's contract tests with the
  recorded shapes of the answers.
- **引擎程序 / The engine command** (`cmd/petalbook-engine`)：只在本机提供一个本地空间，
  没有账号，网页端已嵌入（`make release-engine`）。
  Serves one local space on this machine, with no accounts, and the web app
  embedded (`make release-engine`).

[PetalBook 服务器 / The PetalBook server](https://github.com/PetalBook-Official/PetalBook-Server)
导入 `engine/` 和 `client/` 的包，并用它锁定的 Core 版本的源码构建网页端、嵌入自己的程序；
应用客户端用网页端和引擎。
imports the `engine/` and `client/` packages, and builds the web app from the
sources of the Core version it pins and embeds it; the app clients take the
web app and the engine.

Go 模块路径是 `petalbook.app/core`。这个域名还不提供模块，所以用 `replace` 指向本仓库：
The module path is `petalbook.app/core`. The domain does not serve it yet, so
a module that uses Core points the path at this repository:

```
require petalbook.app/core v0.1.0

replace petalbook.app/core => github.com/PetalBook-Official/PetalBook-Core v0.1.0
```

## 构建与测试 / Build and test

需要 Go（版本见 `go.mod`）和 Node.js。/ Needs Go (the version in `go.mod`) and Node.js.

```bash
make release-engine   # 引擎，含网页端 / the engine, web app embedded: ./petalbook-engine
make engine           # 只有引擎，不含网页端 / the engine without the web app
make web              # 网页端 / the web app, in web/dist
```

```bash
./petalbook-engine serve --space ~/notes
```

然后打开 http://127.0.0.1:8080 。/ Then open http://127.0.0.1:8080.

**开发 / Development.** 引擎和网页端分开启动，网页端的开发服务器会把 `/api` 转到引擎：
The engine and the web app's dev server run side by side; the dev server
passes `/api` on to the engine:

```bash
make run SPACE=~/notes
```

```bash
npm --prefix web install
```

```bash
npm --prefix web run dev
```

然后打开 http://localhost:5173 。/ Then open http://localhost:5173.

**检查 / Checks.**

```bash
make check            # 推送前 / before every push: Go and web checks and tests, then the contract tests
make check-go         # gofmt, go mod tidy, go vet, the Go tests with -race
make check-web        # the web typecheck, ESLint, Prettier check and tests
make contract         # the single-user contract tests against the engine
make test-fullsize    # the full-size stress tests, without -race
make test-casefold    # the tests on a case-folding file system (Linux)
make cross-compile    # the engine builds for other systems without cgo
```

见 [CONTRIBUTING.md](CONTRIBUTING.md)。/ See [CONTRIBUTING.md](CONTRIBUTING.md).

## 目录 / Layout

| | |
|---|---|
| `engine/` | 引擎 / the engine: `space`, `gitstore`, `index`, `page`, `langtag`, `sentence` |
| `client/` | 客户端层 / the client layer: `localapi`, `userstate`, `localstate`, `drafts`, `cmdenv`, `webui` |
| `internal/` | 只在本模块里用 / used only inside this module: `links`, `icons`, `yamlfile`, `sqlitefile` (the name SQLite opens a database file by), `osfile` (files read and replaced while open, on Windows too), `importer`, `webdist` (the web app the engine embeds), `boundary` (the import rules), `testlink` (symbolic links for tests) |
| `testguard/` | 测试用的辅助包 / a helper for tests, which the server's tests use too |
| `web/` | 网页端 / the web app |
| `cmd/petalbook-engine` | 引擎程序 / the engine command |
| `scripts/` | 契约测试、大小写折叠测试和并行运行的脚本，以及图标生成 / the contract and case-folding test runners, the lanes `make check` runs in, and the icon generator |
| `docs/` | [HTTP 接口 / The HTTP API](docs/api.md)；设计文档 / design documents in [`docs/design/`](docs/design/): [应用客户端 / app clients](docs/design/apps.md), [引擎与服务器的边界 / the engine and server boundary](docs/design/boundary.md), [存储与同步 / storage and sync](docs/design/storage-and-sync.md), [数据模型 / data model](docs/design/data-model.md), [编辑器与前端 / editor and frontend](docs/design/editor-and-frontend.md), [API 形状 / API shape](docs/design/api-shape.md), [本地多空间 / several local spaces](docs/design/local-spaces.md) |
| `spikes/` | 早期的验证，不构建也不维护 / early experiments, not built or maintained: [Markdown](spikes/markdown-roundtrip/README.md), [search scale](spikes/search-scale/README.md), [render parity](spikes/render-parity/README.md) |

## 稳定性 / Stability

目前是 v0：`engine/` 和 `client/` 的 Go API 在次版本之间可能变化。标签发布后永不移动、永不删除。
This is v0: the Go API of `engine/` and `client/` may change between minor
versions. A tag, once pushed, is never moved or deleted.

## 许可证 / Licence

[AGPL-3.0](LICENSE)
