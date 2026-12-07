# PetalBook Core

[English](README.md) | 简体中文

PetalBook 的引擎、客户端层和网页端：PetalBook 服务器和各个应用客户端共用的部分。

**状态：早期开发中（v0）。**

## 里面有什么

- **引擎**（`engine/`）：页面（Git 仓库里的 Markdown 文件）、索引、Git 存储和单个空间。
  它不知道账号、组织和 HTTP 服务端。
- **客户端层**（`client/`）：网页端调用的 HTTP 处理器（`localapi`）、
  每个人的状态（`userstate`、`localstate`）、草稿（`drafts`）、命令行的公共部分（`cmdenv`）
  和网页端的处理器（`webui`）。
- **网页端**（`web/`）：React 界面、它的 API 层，以及 API 的契约测试和记录下来的应答形状。
- **引擎程序**（`cmd/petalbook-engine`）：只在本机提供一个本地空间，
  没有账号，网页端已嵌入（`make release-engine`）。

[PetalBook 服务器](https://github.com/PetalBook-Official/PetalBook-Server/blob/main/README.zh-CN.md)
导入 `engine/` 和 `client/` 的包，并用它锁定的 Core 版本的源码构建网页端、嵌入自己的程序；
应用客户端用网页端和引擎。

Go 模块路径是 `petalbook.app/core`。这个域名还不提供模块，所以用 `replace` 指向本仓库：

```
require petalbook.app/core v0.1.0

replace petalbook.app/core => github.com/PetalBook-Official/PetalBook-Core v0.1.0
```

## 构建与测试

需要 Go（版本见 `go.mod`）和 Node.js。

```bash
make release-engine   # 引擎，含网页端：./petalbook-engine
make engine           # 只有引擎，不含网页端
make web              # 网页端，在 web/dist 里
```

```bash
./petalbook-engine serve --space ~/notes
```

然后打开 http://127.0.0.1:8080 。

**开发。** 引擎和网页端分开启动，网页端的开发服务器会把 `/api` 转到引擎：

```bash
make run SPACE=~/notes
```

```bash
npm --prefix web install
```

```bash
npm --prefix web run dev
```

然后打开 http://localhost:5173 。

**检查。**

```bash
make check            # 每次推送前：Go 和网页端的检查与测试，然后是契约测试
make check-go         # gofmt、go mod tidy、go vet、带 -race 的 Go 测试
make check-web        # 网页端的类型检查、ESLint、Prettier 检查和测试
make contract         # 针对引擎的单用户契约测试
make test-fullsize    # 全尺寸压力测试，不带 -race
make test-casefold    # 大小写折叠文件系统上的测试（Linux）
make cross-compile    # 不用 cgo 为其他系统构建引擎
```

见 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。

## 目录

| | |
|---|---|
| `engine/` | 引擎：`space`、`gitstore`、`index`、`page`、`langtag`、`sentence` |
| `client/` | 客户端层：`localapi`、`userstate`、`localstate`、`drafts`、`cmdenv`、`webui` |
| `internal/` | 只在本模块里用：`links`、`icons`、`yamlfile`、`sqlitefile`（SQLite 打开数据库文件时用的名字）、`osfile`（打开着也能读取和替换的文件，Windows 上同样可以）、`importer`、`webdist`（引擎嵌入的网页端）、`boundary`（导入规则）、`testlink`（测试用的符号链接） |
| `testguard/` | 测试用的辅助包，服务器的测试也用它 |
| `web/` | 网页端 |
| `cmd/petalbook-engine` | 引擎程序 |
| `scripts/` | 契约测试、大小写折叠测试和并行运行的脚本，以及图标生成 |
| `docs/` | [HTTP 接口](docs/api.md)；设计文档在 [`docs/design/`](docs/design/)：[应用客户端](docs/design/apps.md)、[引擎与服务器的边界](docs/design/boundary.md)、[存储与同步](docs/design/storage-and-sync.md)、[数据模型](docs/design/data-model.md)、[编辑器与前端](docs/design/editor-and-frontend.md)、[API 形状](docs/design/api-shape.md)、[本地多空间](docs/design/local-spaces.md) |
| `spikes/` | 早期的验证，不构建也不维护：[Markdown](spikes/markdown-roundtrip/README.md)、[搜索规模](spikes/search-scale/README.md)、[渲染一致性](spikes/render-parity/README.md) |

## 稳定性

目前是 v0：`engine/` 和 `client/` 的 Go API 在次版本之间可能变化。标签发布后永不移动、永不删除。

## 许可证

[AGPL-3.0](LICENSE)
