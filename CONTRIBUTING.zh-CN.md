# 参与开发

[English](CONTRIBUTING.md) | 简体中文

## 推送之前

```bash
git config core.hooksPath .githooks   # 每个克隆只需一次
make check
```

`.githooks/pre-commit` 里的钩子对暂存的 Go 文件跑 `gofmt -w`，对暂存的网页端文件先跑
`prettier --write` 再跑 `eslint --fix`，并把结果重新暂存（只暂存了一部分的文件只检查，不改写）。

`make check` 跑拉取请求必须通过的检查：gofmt、`go mod tidy` 是否干净、`go vet`、
带 `-race` 的 Go 测试、govulncheck、网页端的类型检查、ESLint、Prettier 检查和网页端测试，
这些并行跑（`scripts/lanes.sh`），然后是针对引擎的单用户契约测试（`make contract`）。
每个目标的输出在它结束时整段打印，最后有一张每个目标耗时的表。不需要 root，也不需要数据库。

CI 跑的有两项检查在这里不是 make 目标；改了工作流，或加了看起来像密钥的测试数据时，手动跑一下：

```bash
go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12
go run github.com/zricethezav/gitleaks/v8@v8.30.1 git --no-banner --redact=100 .
```

改动存储、文件名处理、构建或发布流程之前，还要跑：

```bash
make test-casefold    # 大小写折叠的 tmpfs 上的测试（只在 Linux 上，内核 6.13 以上）
                      # 不在 CI 里（runner 上 fsync 会卡住）：改文件名相关的代码前自己跑
make test-fullsize    # 全尺寸压力测试，不带 -race
make cross-compile    # 不用 cgo 为其他系统构建引擎
make release-engine   # 内置网页端的引擎
```

每一项检查都定义在 `Makefile` 里，CI 只是调用这些目标，所以笔记本上通过的，在 runner 上也通过。

## 什么在哪里跑

- **拉取请求：** `lint`（`make lint`，再加 actionlint 和对这个 PR 的提交做 gitleaks 扫描）总是跑；
  `go`（`make test`，分两组：`engine/space` 和其余）在改动可能影响 Go 时跑；
  `web`（`make web-test`）在改了网页端、`Makefile` 或 `.github/` 时跑；
  `windows`（不带竞态检测的 Go 测试和网页端构建，在 Windows 上用 Git 默认的换行设置）
  在改了 Go 或网页端时跑；`contract`（`make contract`）在改了 Go 或网页端的 API 层时跑。
- **合并到 main：** 以上全部，再加 `compat`（`make test-fullsize` 和 `make cross-compile`）和 `release`
  （`make release-engine`，以及内嵌真实构建的网页端处理器和命令的测试）。
- **发布**（`v*` 标签）：标签必须在 main 上，且 ci 在该提交上已通过；
  然后在 Linux amd64、arm64 和 macOS 上再跑 `make check-go`；构建网页端包和
  Linux、macOS、Windows 的引擎二进制，生成校验和与来源证明，放进草稿发布，由维护者公开。

## 提交与拉取请求

用英文写。提交信息和拉取请求的标题是一句平实的话，说明现在什么成立了：
"A tag is renamed, merged or deleted across a space as one change"，而不是 "Fix tags" 或 "feat: tags"。
正文写为什么这样改，以及检查了什么。拉取请求用 squash 合并，所以标题就是 main 上的提交。

## 多处同时开发

PetalBook 的各个仓库会在多处同时开发。发现问题的人可以自行修复，前提是相关文件没有人在改：

1. 查看尚未合并的拉取请求，以及已推送但未合并的分支：

   ```bash
   git fetch --prune
   for b in $(git for-each-ref --no-merged origin/main --format='%(refname:short)' refs/remotes/origin); do
     git diff --name-only "origin/main...$b" -- path/to/file | sed "s|^|$b: |"
   done
   ```

   如果有人在改同样的文件，只写清楚问题，不要修改。
2. 第一次提交时就创建草稿拉取请求，让其他人看到哪些文件已被占用。每个拉取请求只修一个问题，并附一个修复前会失败的测试。
3. 由维护者合并并处理冲突。看得见的改动要附截图：窄屏和宽屏，浅色和深色。

涉及接口或与 App 的约定、数据的存储方式、登录或权限、设计、依赖，以及新功能时，先提出来再动手。

## 依赖规则

各个包分成几组，`internal/boundary` 要求每组遵守自己的规则：

- **引擎**（`engine/...`，以及 `internal/links`、`internal/headings`、`internal/mdparse`、`internal/icons`、
  `internal/yamlfile`、`internal/sqlitefile`、`internal/osfile`、`internal/secretfile`）只导入引擎这一组：
  不导入客户端这一组，也不导入 `net/http`、`net/smtp`、`net/rpc` 或数据库服务器的驱动。
  它的测试可以用 `net/http`、`testguard`、`client/userstate/userstatetest` 和 `internal/testlink`。
- **客户端这一组**（`cmd/petalbook-engine`、`client/...`、
  `internal/importer`、`internal/webdist`）只导入引擎和客户端两组，
  不导入服务器的邮件、数据库、登录、OAuth 或 MCP 库。
- **Core 里的任何东西都不导入服务器的代码。** 服务器依赖 Core，反过来不行。
  本模块里被引擎或引擎程序用到、又不在任何一组里的包，会让边界测试失败，
  所以新包要有意识地加入某一组。

## 服务器依赖的改动

服务器导入 `engine/` 和 `client/`，嵌入网页端，并让 `web/src/api` 里的契约测试对着自己跑。
改动下面任何一项的拉取请求，要在描述里写明服务器的检查已针对它跑过：

- `engine/` 或 `client/` 下某个包导出的 API，
- `web/src/api`，
- 记录下来的形状（`web/src/api/fixtures/recorded/shapes.json`）。

意思是：用这个分支代替服务器固定的 Core 版本，服务器的 `make check` 通过了。
在服务器的检出里，于根目录写一个不提交的 `go.work`：

```
go 1.27
use .
replace petalbook.app/core => /absolute/path/to/PetalBook-Core
```

然后在那里跑 `make check GOWORK=$PWD/go.work`。形状只针对服务器录制，不针对引擎；
`web/src/api/generated/` 里的文件由服务器的测试写出。这两者都不要手改。

## 测试的规模与速度

少数压力测试和模型测试在 `-race` 下用较小的规模（见 `engine/index` 和 `engine/space` 里的
`raceDetector`）；CI 和 `make check` 都带 `-race`，所以跑的是小规模。`make test-fullsize`
不带 `-race`，跑全尺寸；`compat` 任务在每次推送到 main 时跑它。这类新测试也要照做：两种规模都支持。
会修改包级变量的测试不能并行；其余独立的测试用 `t.Parallel()`，
但测耗时或内存的（`timed`、`bounded`）要保持串行。等待不要用真实时间：用可配置的短间隔，
不要用 `time.Sleep` 去赌。

## 密钥扫描

测试里故意放的假密钥写在 `.gitleaks.toml` 里，每条只对应一条规则和一个文件。
新增这类测试数据时，先想想能不能写得不像密钥，不行再往那里加一条。

## 依赖升级

只用发布满 7 天的版本：Go 模块、npm 包和 GitHub Actions 都一样。刚发布的版本
可能被撤回或带着未发现的问题。检查某个版本的发布时间：
`go list -m -json <module>@<version>`（字段 `Time`），`npm view <package> time --json`，
GitHub Actions 看发布页或 `gh release view <tag> --repo <owner/repo>`。
Dependabot 的 `cooldown` 已设为 7 天（安全更新不受冷却影响），`web/.npmrc` 里的
`min-release-age=7` 让 `npm install` 和 `npm update` 跳过比这更新的版本
（`npm ci` 按锁文件原样安装，不受影响）。Go 没有这样的设置，
`go get` 之前先看 `Time`。

## 分支与合并

`main` 受保护：所有改动都通过拉取请求进入，唯一必需的检查是 `ci`
（它汇总上面所有任务，被跳过的任务不算失败）。

## 版本

语义化版本，标签形如 `vX.Y.Z`，预发布 `vX.Y.Z-rc.N`。目前是 0.x：
`engine/` 和 `client/` 的 Go API 在次版本之间可能变化。
标签是 Go 模块的一个版本，校验和数据库会记录它，所以标签永不移动、永不删除；
发错了就发新版本。

## 应用界面的更新

`scripts/interface` 把构建好的网页端打包给应用，写出签名的可用版本清单，并检查两者
（`docs/design/apps.md` §10）。在仓库根目录运行；下面的 `ios` 也可以是 `android`
或 `desktop`。

有三样东西要保管，都不放进任何仓库，也不放在服务器上：

- **私钥**：一个权限为 0600 的文件，由维护者用 `-key` 指定。
  `go run ./scripts/interface key -out <新文件>` 生成一对密钥并打印公钥，公钥写进应用的
  构建设置。备用密钥用同样的方法生成，和第一把分开保管。
- **记录**（`-record`）：一个小的 JSON 文件，记着发布过的所有版本和最大的 serial。
  里面没有机密；放在公开目录之外，另存一份副本。只有第一次使用时加 `-new-record`，之后每个
  新平台第一次使用时加 `-new-platform`。
  记录丢了就从副本恢复，绝不重新生成。恢复出来的副本可能落后：把服务器上的
  `<platform>.list` 放进公开目录比对，给 `list` 一个大于该清单的 `-serial`（最多大
  1000），并把记录里缺的版本连同 `sha256` 补上。
- **公开目录**（`-dir`）：服务器把它的内容作为 `/app/ui/` 提供。

发布一次更新：

1. 找到已发布应用所用的 Core 提交。从那个提交开分支提交修正，不要带上 `main` 之后的改动。
   然后回到最新的 `main`，所有命令都在那里运行；只有 `-commit` 指向这个修正。
2. 只构建这个提交（需要完整的克隆）：
   `go run ./scripts/interface build -commit <rev> -out <构建目录>`
   这次构建的时刻就是新版本号。（`stamp <web/dist>` 对已经构建好的目录做同样的事。
   它默认你刚刚构建了当前提交，所以做修正请用 `build`。）
3. `go run ./scripts/interface pack -platform ios -dir <公开目录> -record <记录> <构建目录>`
   打印归档的文件名，也就是版本号。不能公开的文件会被拒绝：以点开头的名字、source map，
   以及顶层里构建产物没有的任何东西。
4. 签名清单。清单里只有这里给出的条目，所以要把仍然有效的条目全部写上，每条应用版本线一个：
   `go run ./scripts/interface list -platform ios -dir <公开目录> -record <记录> -key <私钥> -offer <version>:<from>[:<before>]`
5. `go run ./scripts/interface check -platform ios -key <公钥> -reserve <备用公钥> -lowest <n> <公开目录>`，
   `<n>` 是已发布应用不接受的最大 serial（没有就是 0）。然后对每个有条目的应用版本，
   加上 `-app <版本> -have <该应用里的 version.txt>` 再运行一次：它打印该应用会取到什么，
   条目不比应用自带的新时什么都不取。
6. 先上传归档，再上传 `ios.list`。

撤回就是发一份新清单：按第 4 步只写保留的条目，全部撤回则一个 `-offer` 也不写，然后检查并上传
`ios.list`。不要把旧的清单文件放回去，也不要删改或重用记录里的任何内容。唯一的例外是从未出现在
签名清单里的版本（`pack` 出错，或时钟走快了）：从记录里删掉它那一行，并删除它的归档。

## 贡献者许可协议

维护者以外的人的贡献，需要先签署贡献者许可协议（CLA）才能合并，
这样官方构建才能继续留在应用商店里。怎么签署还没有定；定下来之前，
维护者会在拉取请求里说明需要什么。
