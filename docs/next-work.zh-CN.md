# 可以领取的工作

[English](next-work.md)

Core 和 Server 中的任务，任何人在任何机器上都可以领取。iPhone 和 iPad 的 App 有单独的[计划](https://github.com/PetalBook-Official/PetalBook-iOS/blob/main/docs/plan.zh-CN.md)。

**如何领取**：先读 [`CONTRIBUTING.md`](../CONTRIBUTING.md) 的“Work from several places”，并查看未合并的 PR。已有草稿 PR 使用该任务的分支名，表示已被领取；否则从最新的 `main` 新建分支，在第一次提交后就创建草稿 PR。每次只领取一个任务。由维护者合并，并从本页移除已完成的任务。

**已有人在做，请不要改动**：加载完成后的过渡（`feat/loading-motion*`）、管理页的过渡（`feat/admin-motion`），以及 PetalBook-Desktop 的标题栏和服务器窗口。

**所有任务**：每次修复前先写出会失败的测试；通过所在仓库自己的检查；文案包含中文和英文；没有试过的写“未测”。看得见的改动遵循 [`motion.zh-CN.md`](design/motion.zh-CN.md)，附 375、768 和 1280 px 的截图，浅色和深色各一份；合并前由所有者看过。目前还没有发布过任何版本：数据库结构直接修改，不写迁移。

| 序号 | 任务 | 仓库 | 适合的机器 |
|---|---|---|---|
| 1 | 登录的各个步骤 | Core | 均可 |
| 2 | 统计公开站点的发送量 | Server、Core | Linux |
| 3 | 提供界面更新 | Core、Server | Linux |
| 4 | 偶尔失败的测试 | Core、Server | Linux |
| 5 | 小问题 | Core | 均可 |
| 6 | 在 Firefox 和 WebKit 中检查界面 | Core | Linux |
| 7 | Linux 桌面版 | Desktop | 带屏幕的 Linux |
| 8 | 在 Android App 中运行现有界面：可行性测试 | Core（报告） | 支持 KVM 的 Linux |

## 1. 登录的各个步骤

分支 `feat/sign-in-steps`，位置 `web/src/pages/auth/`。

- **第一步不再有单点登录按钮**。点击“继续”后，按邮箱地址的域名识别组织。移除按钮和相关文案，`/login/sso` 转到 `/login`。通行密钥重新占一整行。
- **单点登录可选的组织**：显示地址和“更换”；主按钮为「通过{组织} SSO 登录」（Sign in with {organization} SSO）；分隔线；下面是与第一步样式相同的列表：邮箱验证码、密码、各第三方、通行密钥，只显示已开启的方式。按钮下方不再有零散的链接。
- **必须使用单点登录的组织**，在过渡页取消或失败之后：显示原因、同样的主按钮，以及一个不显眼的按钮「使用密码登录」（Sign in with a password），不注明谁可以使用。提交密码后被拒绝时，说明原因并引导回主按钮。在此之前，页面不能透露哪些账号可以使用密码。
- **验证码步骤**：“改用密码登录”“使用其他地址”“其他登录方式”排成不显眼的一行。
- **手机上没有卡片边框**，页面本身就是卡片。只有宽窗口使用边框。

## 2. 统计公开站点的发送量

两个仓库都使用分支 `feat/publish-traffic`。只统计，不限制，也不拒绝任何请求。

- 在响应外包一层，统计每个公开站点实际发送的字节数：范围请求只计所发送的部分，304 不计，中断的下载计到中断处。它要继续传递 `ReadFrom`，以便仍能使用 `sendfile`。
- 数据表 `publish_traffic(day, space_id, sent, pictures, downloads, told)`，主键 `(day, space_id)`，不设外键，这样删除并恢复空间不会使当天的统计清零。超过 35 天的行每天删除一次。图片指 png、jpg、gif、webp、avif 和 svg；其他文件都算下载；页面和主题文件只计入 `sent`。
- 计数保存在内存中，每分钟在一个事务内写入一次，只写有访问的站点。处理请求时不写数据库。写入失败不丢失计数；重启后接着当天的数字继续。
- 同一地址对同一站点，每天最多有 200 MB 计入 `pictures` 和 `downloads`，在 `sent` 中则全部计入。地址只保存在内存中，最多 100,000 个，UTC 零点清空。
- 每个地址访问公开页面的次数上限从每分钟 300 次提高到 3,000 次。目前，一个班级共用一个地址就会达到上限。
- 发送公开文件以及管理员下载导出文件的时限按大小计算：1 分钟加上以 64 KB/s 发送所需的时间，不少于目前的 5 分钟。
- 管理页按流量列出站点（今天、近 30 天），并提供现有的下线操作。
- `docs/api.md` 目前写着不记录任何与访客有关的信息，改为："For each published site, the number of bytes sent is kept per day, for 35 days. Nothing about a reader is recorded, and there are no analytics."
- SQLite 和 PostgreSQL 都要支持。

## 3. 提供界面更新

分支 `feat/interface-updates`。规则见 [`apps.md`](design/apps.md#10-updates-and-compatibility) §10；App 的部分在 iOS 计划中。

- **Core**：在 `scripts/` 中加一个命令，把构建好的界面打包，为一个平台写出清单（`serial`、每段 App 版本对应的界面、大小和哈希），并用 Ed25519 对清单的原始字节签名。私钥是命令行中指定的文件，不得出现在仓库、日志或服务器上。另有一种模式，按 App 的方式检查清单和安装包。
- **Server**：从一个设置指定的文件夹提供 `/app/ui/<platform>.json`、对应的 `.sig` 和安装包，默认关闭。只提供清单可能用到的文件名，不能访问文件夹之外的路径；类型和缓存要正确（清单缓存几分钟，安装包长期缓存）；文件写完整之后才对外提供。
- 测试使用在测试中生成的密钥：§10 列出的每一种拒绝情况、读取时清单被替换、请求未提供的文件。

## 4. 偶尔失败的测试

每项一个分支。在高负载下反复运行，找出原因；只延长等待时间不算解决。

- Server：`TestOneSlowFileDoesNotFailTheOthers`（`internal/assetrepo`）。
- Core：`reportPages.test.tsx` 中的“is not there on a server without accounts”。
- 带账号的契约测试：导出任务超时。
- Core，在 Windows 上：`TestRemoteTimerSyncsOpenSpacesAndNotClosedOnes`（`cmd/petalbook-engine`）报告“正在使用的空间被关闭”，而测试中允许闲置 3 秒。先查清仍在处理的请求是否算作正在使用：如果不算，就是引擎的问题，而不是测试的问题。

## 5. 小问题

每项一个分支。

- `FeedbackDialog.tsx` 用 `innerHeight` 计算键盘高度，在 iPhone App 中不正确。改用共用的 `use-visual-viewport`。
- 本地引擎的错误信息提到了服务器。在本地 App 中应说“这台电脑”。
- 同步时为有冲突的页面生成的副本，即使原页面是公开的，也不应公开。检查生成这种副本的每一条途径，并各写一个测试。
- 在 macOS 上，`git fsmonitor--daemon` 会运行数小时，并被当作正在工作的 Git，因此残留的锁文件不会被清除（`engine/gitstore/gitrunning_darwin.go`）。它从不持有这些锁：按启动参数把它排除。读不到参数的进程仍算作正在工作。需要 Mac。

## 6. 在 Firefox 和 WebKit 中检查界面

目前只在 Chrome 中看过。使用模拟服务器（在 `web/` 中运行 `npm run dev:mock:accounts`），用 Firefox 和 Playwright 的 WebKit 检查 375、768 和 1280 px，浅色和深色：首页、列表、编辑页面、待办、搜索、通知、设置、管理页、登录。有问题就修复，每个问题一个 PR。不要在 CI 中加入新的浏览器。Safari 和真机在 iOS 计划中。

## 7. Linux 桌面版

**需要等待** PetalBook-Desktop 的标题栏（`feat/title-bar`）合并。在真实的桌面环境中检查，尽可能包括 GNOME 和 KDE、X11 和 Wayland：最小化、最大化和关闭；拖动和双击标题栏；全屏；两块屏幕和 150% 缩放；用 fcitx5 或 ibus 输入中文；通知；打开链接和文件；崩溃后重新启动。逐项写明“正确”“有问题”或“未测”，并修复有问题的部分。

## 8. 在 Android App 中运行现有界面：可行性测试

这不是正式的 App，而是一个小的测试 App，用来确认界面能否像 iOS 那样包含在安装包中（[iOS 的测量方法](https://github.com/PetalBook-Official/PetalBook-iOS/blob/main/docs/packaged-web.zh-CN.md)），以及在与外壳的约定（`design/apps.md` §7）确定之前，需要为 Android 考虑什么。正式的 App 等 iOS 的导航和登录完成后再开始。

- 使用 Kotlin 和系统的 WebView，不使用其他框架，目标 API 36。安装包中包含 Core 构建好的网页，由 `WebViewAssetLoader` 通过 `https` 地址提供；`/api` 转到本机的 Core 模拟服务器。不使用真实账号和真实页面。
- **检查**：打开、编辑和保存；重新启动后的 Cookie 和本地存储；实时更新，包括从后台返回之后；用 `ArrayBuffer`、`Blob` 和 `FormData` 上传 20 KB 和 50 MB，记录大小、SHA-256、进度和内存；选择文件和拍照；下载和 `blob:` 文件；拷贝和粘贴；取消、中断和没有响应的请求；WebView 进程被结束；从安装包和从地址启动各五次。
- **Android 特有的部分**：键盘上方的工具栏，以及在编辑器中输入中文；系统返回手势，包括有对话框打开时；全面屏和摄像头开孔；系统大字体；旋转；手机、平板和折叠屏展开过程中的宽度；较旧的 WebView，写明能正常使用的最低版本。
- 模拟器不打开窗口，每次只运行一个。Android 工具的许可协议由所有者接受，执行任务的人不能代为接受。真机测试放在最后，与所有者一起进行。
- 在 PetalBook-Android 建立之前，代码保存在本机的独立 Git 仓库中。不向 Google Play 提交任何内容。

**交付**：`docs/design/android-web-view.md` 及中文版：开头写明是否可行和有哪些条件，然后是表格，每项写明“正常”“不正常”或“未测”，以及 Core 需要的修改。Core 的问题各自单独提交 PR。
