# 原生应用登录：应用登录官方服务器

[English](native-sign-in.md) | 简体中文

状态：构建设计，2026-12-22 对照代码和 [server-spaces-offline.zh-CN.md](server-spaces-offline.zh-CN.md) 核对后，按所有者“应用在自己的窗口内登录”的决定修订。服务器上用 Web 自身方式登录的部分已经实现：`signin` 与 `finish`（§4.2）、刷新与 `/oauth/revoke`、§7.1 的设置项，以及 §6.3 中不涉及删除数据的各种结束。手机端还已实现：在应用中通过提供方或单点登录来登录（§4.3），补充某组织的登录凭证与再次登录（§5.5），从应用中关联用于登录的提供方，`POST /api/app/session`（§9.5），§9.1 的文件，以及各调用在 Web 一侧的实现（apps.md §7.2）。A8 中的约定（api.md）、Web 一侧和 `/account/delete` 页面已经实现。尚未实现：

- 桌面端经由浏览器的途径（环回地址，§4.3，以及它的最后一页，§9.2），从应用中连接仓库，以及 Apple 自己的登录面板、令牌与通知（A8：服务器和应用）；
- 桌面外壳一侧的全部内容（§12）；
- 本人的设备列表（§6.2、§9.7），包括达到 20 台上限时的列表；在此之前，用户在应用中退出登录，或在所有位置退出登录；
- 删除设备上的数据及其回执（§6.4），以及 §9.6 的接口；
- §6.5 的通知与邮件，以及其中的 `app_access_refused` 审计记录；
- `426 client_too_old`。

已实现的接口与响应见 docs/api.md 的 “The sign-in of an app, and the copies an organization sees”。本文把 [apps.md §8](../apps.md#8-sign-in-for-native-clients) 细化为可以直接构建的方案，本文更具体之处以本文为准。§6（桌面外壳）、§7（桥接）和 §11（安全要点）继续有效。先做桌面端；手机端使用同一个页面和同一套服务器约定，只是从浏览器返回的方式不同（§4.3）。工作顺序见 §15。

配合阅读：[apps.md](../apps.md) §6–§8 和 §11；`docs/api.md` 的以下章节：“Session”“Signing in”“Re-verification for high-risk actions”“API tokens”“OAuth for MCP clients”“An organization's own address”“Security rules per organization”“Deleting your own account”“The sign-in page: the address first”；以及离线副本设计 [server-spaces-offline.zh-CN.md](server-spaces-offline.zh-CN.md)（两份设计的约定见 §6.4）。

## 目录

1. [决定一览](#1-决定一览)
2. [官方构建只连接官方服务器](#2-官方构建只连接官方服务器)
3. [服务器现有的能力](#3-服务器现有的能力)
4. [流程](#4-流程)
5. [应用凭据](#5-应用凭据)
6. [设备](#6-设备)
7. [组织与全站策略](#7-组织与全站策略)
8. [平台与应用商店要求](#8-平台与应用商店要求)
9. [接口](#9-接口)
10. [数据表与索引](#10-数据表与索引)
11. [频率限制](#11-频率限制)
12. [桌面外壳一侧](#12-桌面外壳一侧)
13. [安全审查要点](#13-安全审查要点)
14. [测试](#14-测试)
15. [里程碑、拉取请求与并行工作](#15-里程碑拉取请求与并行工作)
16. [所有者的回答](#16-所有者的回答)

## 1. 决定一览

| # | 决定 | 未采用的做法 |
|---|---|---|
| 1 | 应用自己显示登录页。只有第三方提供方或单点登录才打开系统浏览器：授权码 + PKCE，桌面端用环回地址，手机端用已声明归属的 `https` 链接。 | 每次登录都用浏览器 |
| 2 | 复用现有的授权服务器（MCP 用的那一个），新增第二个资源 `app`，以及由服务器自己定义的三个第一方客户端。无论 MCP 是否开启，它都为应用运行。 | 另建一个授权服务器 |
| 3 | 应用客户端只能是服务器自己的。动态注册的客户端和外部的客户端元数据文档永远拿不到 `app` 授权。 | 开放注册 |
| 4 | 凭据是一份设备授权：一个轮换的刷新令牌存放在系统凭据库中，10 分钟有效的访问令牌只在内存中。 | 存在磁盘上的长期会话 Cookie |
| 5 | 页面不使用持有者令牌。外壳用访问令牌换取一个短期会话 Cookie，只有它自己的进程能看到。 | 在每个 `/api` 接口上接受持有者令牌 |
| 6 | 每个已安装的应用对应一条设备记录，列在个人的安全设置中。记录显示名称、平台、版本、最近活动，并提供“退出登录”（以及“退出登录并删除数据”）。 | 把授权列在开发者列表中 |
| 7 | 应用会话永远进不了管理功能。服务器拒绝（`403 app_session_scope`），外壳也会隐藏入口。 | 只在 Web 中隐藏 |
| 8 | 组织与全站规则都是分层设置：`apps.access`、`apps.platforms`、`apps.idleDays` 和 `apps.maxDays`。组织的单点登录要求对应用会话和应用令牌，与对浏览器会话完全一样。 | 只有全站规则 |
| 9 | “通过 Apple 登录”是官方服务器的内置登录方式，以满足 App Store 审核指南 4.8，并包括私密中转邮箱和 Apple 的账户事件通知。应用商店要求的删除自己的账户已经实现（§8.1.2）。 | 等有了手机应用再做 Apple |
| 10 | 官方商店构建只写入一个在构建时固定的服务器源。没有输入框、设置或隐藏开关可以改用其他服务器。本地免登录模式保留。 | 服务器地址输入框 |

## 2. 官方构建只连接官方服务器

此事已定（所有者 2026-11-23 决定，2026-12-21 重申）。

- **官方构建连接什么。** 官方构建（应用商店、安装程序、更新源）只登录官方服务器并与之同步（计划为 `https://app.petalbook.app`）。它没有任何设置、输入框、环境变量、命令行参数、深层链接或隐藏开关可以指向别处。深层链接只能打开一个路径（apps.md §11）。
- **如何使用其他服务器。** 想用自己服务器的人，需要克隆开源客户端、修改构建配置后自行编译。官方构建不为此提供帮助。这是所有者提到的 RustDesk 的模式。
- **官方服务器上的登录方式。** 发送到邮箱的验证码、密码、通行密钥、Google、Apple 和 GitHub。组织还可以加上自己的单点登录。验证码、密码和通行密钥在应用中进行，其他方式在浏览器中进行（§4）。
- **本地免登录模式在官方构建中保留。** 本地空间和个人自己的仓库不需要账户，也不需要服务器（apps.md §9.2）。首次启动时显示登录，并在旁边以较小的方式提供“不使用账号”（apps.md §6.8）。登录从不是使用应用的前提。

### 2.1 一个源，其余全部由它推导

服务器源是每个外壳仓库中的一个构建时常量：`build/server.json`，内容为 `{"origin": "https://app.petalbook.app"}`。它在构建时读取并编译进主进程，运行时从不从磁盘读取，任何设置、参数或链接都不能改变它。其他所有值都由它推导，不单独配置：

| 推导出的值 | 形式 |
|---|---|
| 签发者，以 `iss` 校验（RFC 9207） | `<origin>` |
| 授权端点、令牌端点、撤销端点 | `<origin>/oauth/authorize`、`/oauth/token`、`/oauth/revoke` |
| 各平台的客户端 ID | `<origin>/oauth/clients/desktop`、`…/ios`、`…/android` |
| 资源（RFC 8707） | `<origin>/api/app` |
| 桌面端回调 | `http://127.0.0.1:<临时端口>/callback`（其中不含源） |
| 手机端回调 | `<origin>/app/callback/ios`、`<origin>/app/callback/android`（已声明归属的链接） |
| 登录与窗口会话 | `<origin>/api/app/signin`、`<origin>/api/app/session`、窗口允许的源（apps.md §7.3） |
| 界面更新 | `<origin>/app/ui/`（apps.md §10） |
| 引擎同步 | 外壳在 `petalbook-engine account` 中打开账户时给出源。引擎不与其他源同步，自己也没有设置源的参数（§12.5）。 |

**在官方服务器上线之前**，官方构建不显示登录，直接打开本机页面。**开发构建**是单独的安装包，有自己的名称（“PetalBook Dev”）、图标标记、标识和数据文件夹；它的地址同样在构建时固定，并且只有它可以使用明文 http。发布工作流拒绝开发构建、官方地址以外的任何地址，以及明文 http。测试服务器的地址绝不提交到仓库。

服务器一侧同样由它自己的 `--public-url` 推导。它的三个第一方客户端 ID 是 `<public-url>/oauth/clients/{platform}`，由代码直接识别，不需要抓取。因此任何服务器，无论是官方的还是自建的，都自带可用的应用客户端，不需要注册步骤。

**应用的身份归属于官方域名。** OAuth 客户端 ID 和声明链接归属的关联文件都属于官方源，由官方服务器提供：

- `/.well-known/apple-app-site-association` 列出 iOS 应用的 `TEAMID.bundle`，对应 `/app/callback/ios` 和深层链接的路径；并在 `webcredentials` 下列出它，供应用使用通行密钥和已保存的密码。
- `/.well-known/assetlinks.json` 列出 Android 包名及其签名证书的 SHA-256。

两者都来自服务器参数（`--apple-app-id`、`--android-app package:sha256,…`）。没有这些参数时，两个文件返回 `404`，也就不提供手机客户端。

### 2.2 自行构建者需要修改的内容

1. 外壳仓库中的 `build/server.json`：改成自己的源。
2. 自己服务器的 `--public-url` 必须等于这个源。客户端 ID、资源和签发者随之自动确定。
3. 仅手机端：自己的 Bundle ID 和 Team ID，自己的 Android 包名和签名密钥。这些写入外壳的构建配置，以及自己服务器的 `--apple-app-id` 和 `--android-app` 参数。
4. 在自己的服务器上配置自己的登录提供方（自己的 Apple Services ID、Google 客户端和 GitHub App）。官方的这些都绑定官方域名，在别处无法使用。
5. 自己的更新源、自己的界面更新签名密钥（apps.md §10）和崩溃报告地址，以及自己的应用名称和图标。PetalBook 的名称和图标属于官方构建。

自行构建者能否获得服务器，取决于服务器的许可证，那是另一项决定（apps.md §13）。本设计只保证客户端中除这一个常量外不硬编码任何服务器信息。

### 2.3 服务器拒绝不是它自己定义的应用客户端

`app` 资源只授予服务器自己的三个客户端 ID，且只接受 §4.3 中的回调形式。通过 `POST /oauth/register` 注册的客户端，或任何其他客户端元数据文档，如果请求 `resource=<origin>/api/app`，都会看到授权错误页 `invalid_target`，并且不会被重定向到其回调。MCP 的动态注册不受影响，继续为 MCP 服务。自行构建的客户端若想连接官方服务器，就必须冒用官方客户端 ID，并在同一台机器上（桌面端）或通过官方的应用关联（手机端）接收回调。在手机上，应用关联使这无法做到。在桌面上，运行在本人机器上的程序不在威胁模型之内（apps.md §11）。应用的登录从不使用浏览器自己的会话，所以这样的程序无法在本人不登录的情况下借用它。

## 3. 服务器现有的能力

在服务器仓库 `3e877118`（2026-12-21）上核对。此后合并、本文视为已有的还有两项：先填地址的登录页（`signin.emailFirst`），以及删除自己的账户（均为 Core #206、Server #331）。

| 已有 | 位置 |
|---|---|
| 授权服务器：PKCE S256、RFC 8707 资源指示、RFC 9207 `iss`、客户端元数据文档、动态注册、任意端口的环回回调、私有方案 | `internal/oauth`、`internal/api/oauth.go` |
| 轮换的刷新令牌（`pbr_<grant>.<gen>.<tag>.<secret>`）：响应丢失时有 60 秒宽限，其他任何重复使用都会结束授权，闲置 90 天结束 | `internal/oauth/service.go`（`RefreshGrace`、`IdleExpiry`） |
| 授权记录的登录凭证，以及在每个请求上依组织的 `signin.ssoOnly` 判断它的 `GrantGate`（无查询） | `internal/auth/proofs.go` |
| 会话的 `client` 字段（`web` 或 `app`），已预留，目前总是 `web`；按租户记录的凭证；二次验证时间 | `schema.sql` 中的 `sessions`、`auth.WithClient` |
| 把会话带到另一个主机的一次性票据（`session_handoffs`） | `internal/auth/handoff.go` |
| 会话结束的原因（`session_ends`），回来的浏览器会看到 | `internal/store/sessions.go` |
| Apple 模板（form_post，用团队 `.p8` 签名的客户端密钥），以及对中转地址的标记（`email_relay`） | `internal/auth/templates.go`、`join_requests` |
| 审计类型 `login`、`grant_created`、`grant_revoked`、`sessions_ended` | `internal/auditlog/kinds.go` |
| 用发到邮箱的验证码登录和注册；先填地址的登录页 | api.md 的 “Signing in” |
| 导出自己的账户 | `internal/spaces/accountexport.go` |
| 删除自己的账户：7 天后或立即生效，重新登录即取消 | api.md 的 “Deleting your own account” |
| SAML 单点登出：提供方的 `LogoutRequest` 结束由它登录的会话（`saml_sessions`） | `internal/auth/samlslo.go` |

缺少的部分：

- `app` 资源，以及不绑定单个租户的授权；
- MCP 关闭时的授权服务器；
- 第一方客户端；
- RFC 7009 撤销；
- 由应用发起并完成的登录（§4.2）；
- 用访问令牌创建的会话；
- 设备；
- 本人查看自己在哪些地方登录（目前只有全站管理员能看到某人的会话）；
- 对应用会话拒绝管理功能；
- 经由提供方登录、但既不使用也不改变浏览器自身会话的途径；
- 能证明响应确实来自我们的接口（`GET /api/ping`）；
- Apple 的服务器到服务器事件。

## 4. 流程

### 4.1 由谁显示登录页

**在所有应用中都是 Core 的 Web 页面。** 人机验证、受限待办会话、条款、注册和等待批准在那里都已经可用；原生页面意味着同样的东西做三遍。原生的部分是通行密钥面板、Apple 的面板、系统的登录面板和窗口外框。该页面属于设备上的界面（apps.md §6.1），其文案见 apps.md §6.8。

**放弃了什么。** [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) 建议使用浏览器。在应用中，用户无法核对地址栏，也用不上桌面浏览器中保存的密码；邮件验证码两者都不需要。应用从不显示其他公司的密码输入框。

| 部分 | 在应用中 |
|---|---|
| 先填地址（`signin.emailFirst`）、验证码、密码、用验证码注册 | 与现在的 Web 相同 |
| 失败次数上限、锁定 | 与 Web 相同。应用的请求头不换来任何放宽，因为任何人都能发送它 |
| 要求的通行密钥或临时密码（受限待办会话，`hold: "passkey"` 或 `"password"`）、变更后的条款 | 使用现有页面，在 `finish` 之前完成（§4.2）。限制解除之前不创建设备 |
| 人机验证 | 使用服务器自己的图片。**服务于应用的站点在自己的登录页上使用它**；应用窗口不加载其他公司的人机验证 |
| 忘记密码 | 先用邮件验证码登录，再在设置中设新密码。关闭验证码的地方，邮件中的链接在浏览器中打开 |
| 条款、隐私 | 在应用之外打开 |
| 等待批准 | 页面会说明，不创建设备 |
| Google、GitHub、Apple、组织的 OIDC 或 SAML | 在浏览器中（§4.3） |
| 已停用的账户 | 不创建设备：显示“此账号已停用”，并说明如何在网页上获取自己的数据。设备的所有者之后被停用时，刷新返回 `invalid_grant` 和 `petalbook_reason: account_disabled`（§9.3）；账户重新启用后恢复可用 |
| 组织自己的主机（`docs.acme.com`、`acme.<base>`） | 应用从不加载它；为该组织登录在官方主机上进行（§4.4）。指向这类主机的链接在系统浏览器中打开 |
| 二次验证 | 密码、通行密钥和邮件验证码通过现有的 `/api/session/reverify/*` 接口在窗口内完成。应用不支持通行密钥时，页面隐藏该选项。“通过组织的登录方式验证”调用 `account.reauthenticate`，即运行 §4.3。修改密码时，由登录服务验证发起请求的会话：`/api/session/reverify/signin/start` 返回一张凭据，与关联账号时一样交给 `signin.external` |

| 通行密钥 | 方式 |
|---|---|
| macOS | 在应用中（Electron `platformPasskeys`）；需要已签名的构建和官方域名 |
| Windows | 在应用中（**待验证**） |
| iPhone、iPad | 系统面板，需要 `webcredentials` 关联 |
| Android | Credential Manager；服务器也接受应用自己的来源 |
| Linux、未签名的构建 | **浏览器。** 必须使用通行密钥的人不会收到验证码，否则将无法登录 |

### 4.2 设备如何取得凭据

1. **开始。** 应用的进程发送 `POST /api/app/signin`，附客户端、设备名称、系统，以及已有的设备 ID。它得到一个机密 `pbs_…`，30 分钟有效，从不交给页面。
2. **登录。** 页面使用 Web 的接口，应用把该机密作为请求头加上。
3. **未完成的会话。** 成功后创建 `client = 'signin'` 的会话。它只能访问登录仍需要的部分：会话、人机验证、设置通行密钥、新密码、条款、达到上限时结束一台设备、退出登录。
4. **完成。** 用该机密和该会话调用 `POST /api/app/signin/finish`，返回设备及其令牌，未完成的会话随之结束。60 秒内重复调用得到相同的响应。
5. **打开。** `POST /api/app/session` 给出 24 小时的会话 Cookie。页面从不看到令牌。

之后每次启动，以及每当窗口的会话结束时，外壳都会刷新令牌并重复第 5 步。用户不会看到登录页。

- 普通的浏览器会话不能调用 `finish`，所以浏览器页面中的脚本无法把会话变成长期凭据。
- 公开发布的应用无法证明自己的身份，能证明的是应用商店和签名。验证码邮件写明何时、从哪个网络地址请求了验证码，以及所用的平台。新设备邮件（§6.5）保留。
- 只有当登录的本人拥有该设备时，已有的设备 ID 才被接受（§5.5）。

### 4.3 经由浏览器再返回

这条途径用于第三方提供方、组织的单点登录，以及系统不向应用提供通行密钥时的通行密钥。

1. 应用以 PKCE 打开浏览器或系统的登录面板。地址中写明这次登录、提供方和用户填写的地址：

   ```
   <origin>/oauth/authorize?response_type=code
     &client_id=<origin>/oauth/clients/desktop
     &redirect_uri=http://127.0.0.1:<port>/callback
     &code_challenge=<S256>&code_challenge_method=S256
     &resource=<origin>/api/app&state=<state>
     &attempt=<这次登录的 id>&provider=<提供方>&login_hint=<地址>
   ```

   登录的 id 不是它的机密；机密从不出现在地址中。服务器直接转到提供方。使用通行密钥时，则显示服务器自己的通行密钥页面。
2. 浏览器自己的 PetalBook 会话既不使用，也不改变。邀请以 `invite` 参数一并带上。
3. 返回方式：

   | | 打开 | 返回方式 | 最后一页 |
   |---|---|---|---|
   | 桌面 | 默认浏览器 | `http://127.0.0.1:<port>/callback` | “继续”，写明账户和设备 |
   | iOS | `ASWebAuthenticationSession` | `<origin>/app/callback/ios`，https 回调（iOS 17.4 及以上；最低版本为 18） | 无 |
   | Android | Auth Tab，否则 Custom Tabs | `<origin>/app/callback/android`，已验证的 https 链接 | 无 |

4. 应用用授权码**连同这次登录的机密**（`POST /api/app/signin/code`，§9.5）换取 §4.2 中的未完成会话。条款等步骤随后在应用中进行，然后是 `finish`。因此所有登录方式都在同一处结束。

采用这些形式的原因：在桌面系统上，任何程序都能注册私有 URL 方案，AppImage 被移动后也会丢失方案注册，所以桌面端使用 IPv4 环回字面地址（RFC 8252 §7.3 与 §8.3；服务器接受任意端口，也接受 `[::1]`）。https 回调无法被其他应用抢占。Auth Tab（Chrome 137 及以上）通过 Digital Asset Links 验证它。若将来发布 Mac App Store 版本，环回监听需要 `com.apple.security.network.server` 权限（**待验证**），否则通过一个小的原生模块使用 `ASWebAuthenticationSession`。

**为组织验证**走同一条途径，以应用的令牌发起。凭证加到已有的登录上（§5.5）。

**关联用于登录的提供方**走同一条途径。页面在足够新近验证的会话中取得一张票据（`POST /api/account/links/{provider}/start`），交给应用，由应用以它发起。只有发起请求的应用出示授权码，关联才会完成；否则陌生人的链接可能把某人的 Google 账户关联到陌生人的账户上。**连接仓库**在有自己的切片之前，仍在浏览器中打开设置。

**何时查找账户。** 提供方的回调只保存其回答。账户在应用出示授权码时（`POST /api/app/signin/code`）才被查找、创建、关联或拒绝，所以他人打开该地址不会改变任何内容。

**Google** 禁止在内嵌窗口中登录，这条途径符合要求（§8.2）。**Apple** 见 §8.1.1 第 5 条。

### 4.4 所属组织提供单点登录的地址

应用和浏览器显示同样的步骤（所有者，2026-12-21 和 2026-12-22）。

1. “继续”仅凭域名就得知这一点，所以不会透露任何账户的信息。因此第一步没有单点登录按钮，原来的入口 `/login/sso` 转到 `/login`。其他方式超过三个时，第一步直接显示三个，其余由“更多登录方式”打开。Google 和 Apple 启用时始终直接显示，与其他按钮一样大，这是两家公司的要求。
2. **单点登录为可选时**，这一步显示地址和“更改”、主按钮“通过{组织} SSO 登录”，以及一个不显眼的按钮“更多登录方式”。点开后是一个列出其他方式的列表，样式与第一步相同：邮件验证码、密码、Google、GitHub、Apple、通行密钥，各项只在启用时出现。
3. **要求单点登录时**，过渡立即开始。取消、超时或提供方出错之后，这一步显示原因、同样的主按钮，以及一个不显眼的按钮“使用密码登录”。该按钮不附说明。组织的要求只限制进入该组织，不限制账户：密码正确就登录到自己的账户，之后进入该组织时再要求它的单点登录（`403 tenant_sso_required`）。只有全站的 `signin.ssoOnly` 会拒绝密码本身（`403 local_login_refused`），服务器的管理员除外。服务器在收到密码之后才说明这一点；否则任何人都能凭地址得知哪些账户是管理员。身份提供方故障时，应急账户同样从这里登录，再通过“应急进入”进入组织。拒绝时说明原因，并引导回主按钮。
4. 响应增加 `organization: {name}`（§9.5；服务器目前还不发送）。任何填写该域名地址的人都能看到这个名称。
5. **通过域名规则关联的已有个人账户**只登录到该组织，与浏览器中相同。个人空间和账户设置保持关闭，并有一条提示栏提供对整个账户的登录。服务器以同样的方式限制设备的凭据（§5.4），所以管理身份提供方的人得不到更多东西。

### 4.5 过渡

- PetalBook 的标志、目的地的标志，以及在两者之间移动的一条短线。组织使用中性的建筑图标，因为只知道它的名称。
- **至少 1.2 秒**，以便看清名称。连接检查在此期间进行。
- **最多 5 秒。** 检查仍未成功时，不打开浏览器，页面说明原因。
- 随后同一张卡片变为“请在浏览器中继续”，最多 10 分钟。在手机上，系统面板会盖住它。
- 启用“减弱动态效果”时，一切静止。“取消”始终存在并持有焦点。文字只朗读一次。

### 4.6 取消与失败

| 情形 | 结果 |
|---|---|
| 取消，或关闭了面板 | 回到上一步，保留地址，不显示错误。要求单点登录时：显示 §4.4 第 3 条的步骤 |
| 浏览器被关闭或遗忘 | 应用继续等待；10 分钟后显示“未在限定时间内完成” |
| 提供方拒绝 | 显示 Web 对该代码的说明 |
| 应用中途关闭 | 重新开始；没有创建任何东西 |
| 已有 20 台设备 | 列出这些设备，每台旁边都有“退出登录” |

### 4.7 考虑过的其他方案

- **各平台分别做原生登录页。** 不采用，理由见 §4.1。
- **每次登录都用浏览器**（2026-12-21 之前的设计）。它提供地址栏和浏览器保存的密码，但即使只用邮件验证码，也要离开应用。已由所有者的决定取代。
- **为应用单独建授权服务器。** 这会重复 PKCE、轮换、重复使用检测、`iss` 及其测试，而差别只有两点（不绑定租户、有设备）。不采用：这两点差别只是几个列（§10）。
- **设备授权许可（RFC 8628，“输入此代码”）。** 它不需要回调，但针对它的钓鱼手法已有充分记录（攻击者发起流程，把代码发给受害者）。仅作为将来没有浏览器的设备的备选，目前没有这类设备的计划。
- **把用户浏览器中已有的会话复制到应用中。** 没有安全的方法读取另一个程序的 Cookie。不采用。

## 5. 应用凭据

### 5.1 构成

| 凭据 | 存放位置 | 有效期 | 用途 |
|---|---|---|---|
| 刷新令牌（`pbr_…`，现有格式） | 系统凭据库，经由外壳（§12.3） | 每次使用都轮换。连续 `apps.idleDays` 天（默认且最长 90）没有刷新，或登录后满 `apps.maxDays`（默认不限）时，授权结束。全站明确设置的会话时长可以缩短这两者（§7.3）。 | 获取访问令牌。只有外壳的主进程持有它。 |
| 访问令牌（ES256 JWT，现有） | 外壳主进程的内存，以及用于同步的引擎内存 | 10 分钟 | 窗口的会话（`POST /api/app/session`）、设备接口、离线副本的同步接口、`/oauth/revoke` |
| 应用会话（Cookie，`client = 'app'`） | 该账户的分区；在 iOS 上由原生部分保存 | 最长 **24 小时**，随授权结束 | Web 的一切操作 |
| 登录机密（`pbs_…`） | 外壳进程的内存 | 30 分钟 | 一次登录 |

为什么用刷新令牌，而不用长期的应用会话：磁盘上的 Cookie 存储属于浏览器引擎，任何能读取配置目录的程序都能读到，而且会被自动发送。刷新令牌由系统凭据库加密保存，只由外壳发往一个端点，并且通过轮换能发现被复制。窗口会话 24 小时的上限，限制了被复制的 Cookie 存储的价值。代价是每天一次刷新和一个新会话，外壳会在用户不察觉的情况下完成。

### 5.2 轮换与重复使用检测

每次刷新都会替换令牌。被替换的令牌如何处理，取决于授权的类型。

**MCP 授权保持现在的规则。** 最近一次被替换的令牌，若在 60 秒内再次发到同一进程，得到相同的响应（视为响应丢失）。其他任何重复使用都会立即结束授权。

**应用授权需要更多。** 笔记本电脑若在响应途中休眠，数小时后醒来时拿着的是旧令牌。按现在的规则，它会被退出登录，并被告知登录凭据遭到复制。所以对应用授权：

- 被替换的令牌**在其后继令牌被出示之前一直有效**。把后继令牌出示给 `/oauth/token`，就证明它已送达；
- 在此之前再次使用被替换的令牌，会得到一个新的后继令牌，先前给出的那个随即作废。若之后有人出示那个作废的令牌，授权结束：它被复制了；
- 后继令牌一旦被出示，再使用它之前的那个令牌或任何更早的令牌，都会结束授权。

两个请求同时到达时，60 秒内给出相同响应的规则保留。这条规则的代价是：被复制的令牌要到两份都被使用时才会发现，而不是在 60 秒后第一次使用时。状态是两个列：`refresh_prev_hash` 和 `refresh_prev_gen`（§10）。

应用授权因重复使用而结束时还会：

- 把设备标为 `revoked`，原因为 `reuse_detected`；
- 结束该设备的会话；
- 写入审计记录 `app_token_reuse`（类别：安全）；
- 向本人发送通知和邮件：“由于 NORA-LAPTOP 的登录凭据在两处被使用，PetalBook 已将其退出登录。如果这不是您预期的，请修改密码并检查您的设备。”文中附有指向“设置 → 安全 → 设备”的链接。

只有外壳负责刷新，并且同一时间只发一个刷新请求（单飞），所以两个窗口或引擎不会在轮换上互相竞争（§12.5）。

### 5.3 权限范围：应用令牌可以调用什么

应用访问令牌（受众为 `<origin>/api/app`）只在以下接口上被接受：

- `POST /api/app/session`（窗口的会话），以及发起对某组织的验证（`POST /api/app/signin`，§9.5）；
- `GET /api/app/device` 和 `POST /api/app/device`（§9.6）；
- 离线设计的离线副本接口，位于 `/api/app/copies`、`/api/app/git`、`/api/app/blobs` 和 `/api/app/spaces` 之下；每个请求都受本人在该空间的权限及组织关卡约束，与会话相同。那里也接受个人写令牌；
- `POST /oauth/revoke`。

在其他任何地方都被拒绝：在 `/api` 上返回 `403 token_scope`，在 `/mcp` 上返回 `401 invalid_token`（受众检查已经做到）。MCP 令牌在上述所有接口上被拒绝，API 令牌只在离线副本接口上被接受。

**不提供管理功能，由服务器强制执行。** `client = 'app'` 的会话访问 `/api/admin/` 下的任何接口，以及任何需要全站或组织管理权限的接口时，都返回 `403 app_session_scope`。这包括“以他人身份查看”和控制台的租户作用域（`PetalBook-Scope`）。在外壳中，Web 会隐藏这些入口（apps.md §6.5），而服务器的拒绝保证 Web 中的疏漏也打不开它们。本人自己的管理保留：账户、安全、设备、令牌、会话、关联账户、自己的空间、偏好、数据导出，以及删除自己的账户（§8.1.2）。

**只能以成员身份进入空间。** 在浏览器中，全站管理员和组织管理员可以打开自己不是成员的空间。这条途径属于管理功能，所以对应用不存在：使用应用会话或应用令牌时，`openSpace` 只看本人自己的成员关系，与现在对 API 令牌的做法相同；其他空间一律返回 `404 not_found`。

### 5.4 授权不绑定租户，凭证按租户记录

应用授权代表本人，而不是某一个组织。它存为 `kind = 'app'` 的 `oauth_grants` 行，绑定到个人主页的租户 ID（该列仍为非空），不含空间。目前一份授权只保存一个凭证，`GrantGate` 也只判断这一个，既不看 `signin.passkeyRoles`，也没有最长期限。应用授权改为带有 `proofs`，一个与会话的 `proofs` 结构相同的 JSON 映射：个人主页一项记录登录（方式、提供方、时间）；当本人通过某个组织的关卡时，会加入该组织的一项。

- **同一个判断者。** 应用令牌和应用会话都由 `GateOf`（浏览器会话的关卡）依据授权的凭证判断。因此 `ssoOnly`、`passkeyRoles`、被停用的组织以及凭证的年龄，对离线同步同样有效。`GrantGate` 只用于 MCP 授权和 API 令牌。
- **窗口的会话以授权的凭证开始**，包括凭证本来的时间。它所证明的与创建该授权的登录完全一样。
- **在窗口内完成的验证也会写入授权。** 否则第二天窗口的会话续期时，它就会丢失。
- **成员关系结束时，其凭证从本人的应用授权中删除**，与从会话中删除一样。之后重新加入的人不会得到旧凭证。
- **应急账户的凭证绝不复制**到授权中。
- **凭证可以有多旧**，见 §7.3。
- **只限一个组织。** 由某组织的单点登录按域名规则创建的授权，带有该组织的 id。它只能打开该组织，与浏览器会话相同。

### 5.5 已知设备再次登录

应用发起登录时发送自己已有的设备 ID。如果登录的本人拥有该设备且设备处于有效状态，`finish` 会创建新授权，把设备改为指向它，并以原因 `replaced` 结束旧授权；每个组织保留较新的凭证，应急凭证除外。为组织验证（`account.reauthenticate`）则把凭证加到现有授权上。

审计记录为 `device_reauthorized`；重新登录后，本人会收到站内通知，不发邮件：“NORA-LAPTOP 已重新登录。”授权过期之后的重新登录是另一种情形：那台设备已经结束，适用下一段。

设备 ID 不属于本人时，视为没有提供。属于本人、但设备已结束（已退出、被撤销或已过期）时，会新建设备记录，写入 `device_added` 并发送其邮件，旧记录标为已被它**取代**。两种情况下，离线设计的安装 id 都不变，所以设备上的副本仍保有各自的行（server-spaces-offline.zh-CN.md §5.3）。

### 5.6 各平台的存储

| 平台 | 刷新令牌 | 回退 |
|---|---|---|
| Windows | Electron `safeStorage`（DPAPI），加密值存于 `account.json` | 不需要 |
| macOS | `safeStorage`（密钥由钥匙串保管） | 不需要 |
| Linux | `safeStorage`，需要真正的 Secret Service 或 KWallet 后端 | `safeStorage.getSelectedStorageBackend()` 报告 `basic_text` 时（具体行为**待验证**，apps.md §14），什么都不写入。用户每次启动都需登录，应用会说明一次原因。 |
| iOS | 钥匙串，`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`（不进入备份，不同步） | 无 |
| Android | 用不可导出的 Android Keystore 密钥加密 | 无 |

在任何平台上，访问令牌和登录机密都不写入磁盘。

**预留：持有证明。** `app_devices.key_thumbprint` 预留给 DPoP（RFC 9449），密钥放在安全隔区、Android Keystore 或 TPM 中。届时被复制的刷新令牌没有密钥就无用。本里程碑不实现：各桌面系统的密钥存储各不相同，而轮换加重复使用检测已能在两份令牌都被使用后发现复制（§5.2）。

## 6. 设备

### 6.1 设备记录

每个登录过的已安装应用对应一条记录，由服务器保存（§10）：

- `id`；
- `platform`（`desktop`、`ios` 或 `android`）和 `os`；
- `name`：来自应用，最多 80 个字符，本人可以重命名；
- `appVersion`：来自 `PetalBook-Client`，最多每小时更新一次；
- `created`；
- `lastSeen`：在刷新和创建新会话时更新，最多每小时写入一次；
- `state`：`active`、`signed_out`（本人在设备上退出登录）、`revoked`（从别处结束）或 `expired`（授权因闲置过期）；
- `ended` 和 `endedBy`；
- `supersededBy`：同一个已安装应用在此记录结束后重新登录时，指向较新的那条记录（§5.5）；
- `wipe`：`none`、`requested` 或 `done`；
- `unsynced`：设备最近一次报告的、有未同步更改的页面数；`unsyncedAt`：报告的时间。首次报告之前两者都是 `null`（§6.4）。

记录不保存 IP 地址。创建它的那次登录与其他登录一样，连同地址写入审计日志。

### 6.2 本人的安全设置

“设置 → 安全”新增 **设备** 一节，列出本人的设备，当前设备标注“本设备”。每一行显示：

- 名称和平台；
- 版本；
- “2 小时前活动”（相对时间，悬停显示确切时间）；
- 已结束的设备显示“已于 2026-12-20 退出登录”，保留 90 天；有等待执行的删除时保留 400 天。

可用操作：

- **重命名**。
- **退出登录**：立即结束该设备的授权和会话。应用下次联网时显示账户已退出，并把离线副本保留为只读，直到本人在那里重新登录。该行会说明这一点。
- **退出登录并删除数据**：同上，并且设备在下次联网时删除此账户的数据（§6.4），**包括未同步的更改**。此操作需要再次验证：它是保护性操作，但如果不要求验证，进入会话的攻击者就可以毁掉设备上未同步的工作。对话框先显示数量，并说明它有多旧：“NORA-LAPTOP 在 2 小时前最近一次报告，有 3 个页面的更改尚未同步到服务器。这个数字可能已经过时。这些更改将会丢失。”从未报告过的设备，说明数量未知。已结束的设备也可以使用此操作，但自己退出登录的设备（当时已删除数据）和已被取代的记录除外（§6.3）。

全站管理员在管理后台的个人页面上，于会话旁边看到此人的设备，并可将其退出登录（沿用对账户操作的现有规则：需要全站权限和二次验证）。组织管理员看不到设备。设备属于个人账户，而不是成员关系（所有者，2026-11-29）。不希望应用进入的组织使用 `apps.access`（§7）。

同一节还新增本人的**浏览器会话**。服务器目前没有面向本人的会话列表，只有设备列表而没有它会显得奇怪。列表显示浏览器、登录方式、最近使用时间和“退出登录”，`DELETE /api/account/sessions` 结束除当前会话外的所有浏览器会话。应用的窗口会话不在其中：在这里结束的窗口会话，片刻之后会因应用续期而自己回来。应用在“设备”中结束。供管理员使用的同类接口已经存在。

### 6.3 结束设备的效果

离线副本会怎样，这里不重复：每种结束在 [server-spaces-offline.zh-CN.md §3.6](server-spaces-offline.zh-CN.md#36-凭据结束时) 的共用表中都有一行，并给出 `copies` 的值。下表说明服务器上结束了什么，以及告诉应用什么。结束设备只用一个函数：授权、窗口会话和设备状态在同一事务中处理，然后更新进程内缓存。所有触发都使用它。

| 触发 | 授权与窗口会话 | 设备状态 | 下次刷新时的 `petalbook_reason` |
|---|---|---|---|
| 在应用中退出登录 | 由应用结束（`/oauth/revoke`，然后 `POST /api/logout`）。应用先询问未同步的更改，并自己删除副本 | `signed_out`，由 `device` | `device_signed_out` |
| 本人或全站管理员在“设备”中“退出登录” | 立即结束 | `revoked`，由 `self` 或 `admin` | `device_signed_out` |
| “退出登录并删除数据” | 同上 | `revoked`，`wipe = requested` | `device_wipe`，带 `wipe_receipt` |
| 对已结束的设备“删除数据” | 早已结束 | `wipe = requested` | `device_wipe`，带 `wipe_receipt` |
| 全站管理员结束本人的所有会话或设置临时密码，或运维人员用命令行设置密码（`petalbook user passwd`） | 结束；否则应用会给自己创建新会话 | `revoked`，由 `admin` | `device_signed_out` |
| 本人通过邮件中的链接设置新密码 | 结束：请求该链接的人可能已经失去对账户的控制 | `revoked`，由 `self` | `device_signed_out` |
| 本人修改密码 | 授权保留；窗口会话随其他会话一起结束 | `active` | 无：应用续期会话，用户无感知 |
| 账户被停用 | 授权保留，停用期间拒绝；窗口会话结束，`reason: disabled` | `active` | `account_disabled` |
| 本人申请删除账户（7 天） | 结束 | `revoked`，由 `self` | `device_signed_out` |
| 账户被管理员删除，仍可恢复 | 结束 | `revoked`，由 `admin` | `device_signed_out` |
| 账户彻底不存在（已彻底清除） | 结束；凭证和设备名称被抹去 | `revoked`，由 `system`，`wipe = requested` | `account_deleted`，带 `wipe_receipt` |
| 连续 `apps.idleDays` 天未使用，或超过最长期限 | 由定时清理结束 | `expired` | `expired` |
| 刷新令牌被使用两次 | 结束 | `revoked`，`reuse_detected` | `reuse_detected` |
| 在同一设备上重新登录 | 旧授权结束 | `active`，使用新授权 | 对旧令牌为 `replaced` |
| 身份提供方发来登出（SAML） | 若是设备的登录方式：结束。若只是另一组织的凭证：授权保留但去掉该凭证，窗口会话结束 | `revoked`，由 `system`；或 `active` | `device_signed_out`；或无 |
| 登录提供方被删除，或 Apple 通知本人已停用它（§8.1.1） | 若它是设备的登录方式则结束 | `revoked`，由 `system` | `device_signed_out` |
| 某组织的成员关系结束 | 两者都保留，但去掉该组织的凭证 | `active` | 无 |
| 某组织的成员关系被暂停 | 两者都保留；在暂停解除之前，该组织的空间关闭 | `active` | 无 |

- **SAML 登录会记录在授权上**（提供方、`NameID`、`SessionIndex`），与记录在会话上一样；之后通过 SAML 取得的组织凭证也会记录，这样提供方的登出两者都能找到。否则应用片刻之后就会让自己重新登录。
- **已申请的账户删除**只能由真正的登录取消。刷新和创建新会话从不算作登录。
- **修改密码不会结束应用授权**，理由与现有令牌和授权相同：修改密码的人通常正在使用其中一台设备。通知会写明“您的设备仍保持登录；可在‘设备’中查看。”并附链接。

**已结束的授权会保留。** 目前撤销会删除授权行，所以无法告诉任何人原因。应用授权结束后仍保留，带 `ended` 和 `end_reason`，保留 90 天；其副本需要删除、或有等待执行的删除时，保留 400 天。之后它的令牌就是未知令牌，而未知令牌绝不会删除任何东西。账户被删除但仍可恢复期间（依 `recycle.days`，最长 365 天），其已结束的授权不会被清理，所以彻底清除时仍能把它们变成删除要求。被彻底清除的人，其墓碑与已结束的授权保留同样长的时间（§10）。

**谁会得知删除，谁会得到回执。**

- **该设备的任何真实令牌**都会得到 `copies: remove` 和原因。令牌中的代次带签名，所以不需要哈希也能识别旧令牌。这并不透露需要保护的东西：持有者只是被要求删除数据。
- **回执**只给最后一个有效令牌；如果它从未被出示（§5.2：响应丢失），则也给它之前的那个。只有回执的持有者能确认。更早令牌的陈旧副本无法让服务器宣称数据已删除。
- **从别处被退出登录后，应用保留已失效的令牌**，只为这一件事：几天之后仍可能要求“删除数据”。应用在启动时、“立即同步”时以及最多每小时一次询问，直到该令牌变为未知，或本人重新登录。

**被取代的设备。** 设备结束之后应用重新登录时，旧记录不再接受删除：返回 `409 conflict`，它在“设备”中的那一行指向新记录。否则点一下旧的那一行，就会删除一台正在使用的设备的数据。那一刻**已在等待**的删除，会在 `finish` 的响应中送达（§9.3），所以即使应用已丢失旧令牌也有效。应用先删除旧数据并确认，然后才使用新的登录。单个空间的删除以安装为键，因此直接在新记录上继续。

### 6.4 在设备上删除数据，以及两份设计的约定

设备上保存什么，由离线副本设计（[server-spaces-offline.zh-CN.md](server-spaces-offline.zh-CN.md)）决定。同一份列表也在其 §5.7 中。

1. **删除范围。** 删除此账户的服务器空间的离线副本、账户区域的窗口数据（其分区的 Cookie、存储和缓存）以及保存的刷新令牌。从不触及本地空间或本人自己仓库的空间：那些是本人电脑上的文件，不属于账户。
2. **一个信号。** 应用只在通过 TLS、由固定源返回的、被拒绝的刷新响应中得知（另有一次是在 `finish` 的响应中，§6.3）：`copies`，取 `keep`、`release` 或 `remove`；以及 `remove`，单个空间的列表。这与个人令牌在设备接口上得到的是同样的两个成员。其他任何东西（推送、深层链接、页面）都不能触发删除。单个空间也可以在同步的响应中指明（heads 中的 `remove`）。
3. **不带 `copies` 的响应绝不删除任何东西。** 未知令牌只会让副本变为只读。
4. **确认。** 删除完成后，设备把回执提交到 `POST /oauth/device/wiped`（§9.6）。设备状态变为 `wipe = done`，写入审计记录 `device_wiped`，并通知本人（账户已不存在时除外）。其中属于各组织空间的副本标为已删除，组织的控制台不再等待。使用令牌的设备也用同一个审计类型。设备若一直不联网，状态保持 `requested`，列表显示“等待设备联网”，不会在数据未删除时告诉用户已删除。
5. **未同步数量。** 应用只通过 `POST /api/app/device` 报告：数量变化时，以及创建新会话时。提交请求不带它。它始终是设备最近一次的报告，针对整台设备。离线设计中显示的每个空间的数量，随 heads 调用报告。
6. **副本以人、安装和空间为键**，而不是授权或设备，因为本人重新登录时后两者都会改变。
7. **令牌中的设备 ID。** 应用访问令牌带有 `did`（设备 ID），同步接口无需查询即可按设备记录和限流。
8. **已退出登录的设备不能写入。** 撤销会立即使访问令牌失效（授权缓存），撤销之后发起的同步会被拒绝。未同步的更改以只读方式留在设备上，直到本人在那里重新登录（届时会同步），或要求删除数据。
9. **组织管理员**可以看到并删除本组织空间的副本（server-spaces-offline.zh-CN.md §3.7）。他们仍然看不到某人的设备列表。
10. **离线工作的设备一侧不等待本工作。** 它建立在个人令牌上。其服务器部分（S1、S2）排在 A4 之后，从一开始就接受应用的登录。

### 6.5 审计记录与通知

新增审计类型（在 `internal/auditlog/kinds.go` 中，均带 `user`、`device`、`platform` 和 `client`）：

| 类型 | 类别 | 时机 |
|---|---|---|
| `device_added` | signins | 新设备的授权已创建。记录带登录的 `method` 和 `provider`，并像所有登录记录一样带网络地址。 |
| `device_reauthorized` | signins | 已知设备再次登录，或为某组织验证（§5.5） |
| `device_signed_out` | security | 从“设备”或因账户事件结束（`by: self`、`admin` 或 `system`），或由应用自己结束（`by: device`） |
| `device_wipe_requested` | security | 有人要求“删除数据”（§6.3） |
| `device_wiped` | security | 设备确认已删除数据（§6.4）。离线设计对使用个人令牌的设备也用同一类型。 |
| `device_expired` | security | 定时清理结束了闲置授权（每台设备一次） |
| `app_token_reuse` | security | §5.2 |
| `app_access_refused` | signins | `apps.access` 或 `apps.platforms` 拒绝了一次登录或进入组织（§7） |

应用授权不写现有的 `grant_created` 和 `grant_revoked`。设备记录取代它们，所以一次操作不会产生两条记录。

通知（新类型 `device_added`，站内通知加邮件，不可关闭）：“有新设备登录了您的账户：NORA-LAPTOP 上的 PetalBook for Windows，2026-12-21 10:04 UTC。如果这不是您本人操作，请在‘设置 → 安全 → 设备’中将其退出登录，并修改密码。”这封邮件属于**安全邮件**：在发出之前一直保留在发件队列中，不受每小时额度限制，即使本人关闭了其他邮件也会发送。现有的账户通知受该额度限制，额度用完时会被丢弃，所以不使用它。邮件只发到已验证的地址，且仅在已配置邮件时发送；站内通知总会出现。刚登录的设备不会向自己显示这条通知。其他通知：`device_reauthorized`（§5.5，仅站内）、`device_reuse`（§5.2）和 `device_wiped`（§6.4）。

## 7. 组织与全站策略

### 7.1 设置项

在 `internal/settings/registry.go` 中新增以下键。每个键都与其他分层键一样，具有分层以及 `allow`/`tighten`/`restrict`/`lock` 规则：

| 键 | 类型 | 层级 | 默认值 | 更严格的方向 |
|---|---|---|---|---|
| `apps.access` | 选项 `allow` < `refuse` | S、T | `allow` | `order` |
| `apps.platforms` | `desktop`、`ios`、`android` 组成的列表，或 `["*"]` | S、T | `["*"]` | `subset` |
| `apps.idleDays` | 上限，1–90 | S、T | 90 | `lower`；默认规则 `tighten` |
| `apps.maxDays` | 上限，1–3,650，或不限 | S、T | 不限 | `lower`；默认规则 `tighten` |

九十天既是 `apps.idleDays` 的默认值，也是最大值：所有者的规则是 90 天未使用即退出，全站和组织只能缩短。

**全站值的作用。** 它管辖一切：全站设为 `apps.access: refuse` 时，`POST /api/app/signin` 返回 `403 app_refused`，页面显示“此服务器已关闭应用。”，不签发授权。全站（即个人主页层）的 `apps.idleDays` 和 `apps.maxDays` 就是授权的有效期。

**组织值的作用。** 它管辖从应用进入该组织，从不管辖本人自己的登录（所有者 2026-11-29；api.md 的 “Security rules per organization”）。应用会话的请求作用于某组织时，如果该组织：

- 设为 `apps.access: refuse`，或当前平台不在其 `apps.platforms` 中：返回 `403 app_refused` 并带 `tenant`。Web 显示“Acme 不允许使用 PetalBook 应用。请在浏览器中打开 Acme。”，并通过 `link.openExternal` 打开。该组织的空间在应用的列表中照常列出并标明此状态，而不是隐藏。本人的其他地方不受影响。
- 有最长期限或闲置时长，而授权中该组织的凭证已经超过（§7.3）：关卡视该凭证为过期。Web 提供“通过 Acme 的登录方式验证”，即带 `tenant` 调用 `account.reauthenticate`。只有该组织要求验证，应用仍保持登录。

全站管理员可以像对所有键一样锁定其中任何一个。与所有登录相关的键一样，它们从设置缓存中读取，每个请求不需要查询。

**没有关于同意的设置项。** 本人就在应用中登录，所以没有同意页。桌面端的浏览器途径总是以一个写明账户和设备的页面结束（§4.3）。没有可以关闭的东西，所以不设键。

离线副本在离线设计中有自己的键 `features.offline`，此处不重复。

### 7.2 只允许单点登录的组织

规则与浏览器会话相同，由同一个关卡作用于授权按租户记录的凭证（§5.4）。api.md 中的授权规则（“Tokens and grants under an organization's single sign-on”）不够用：它只认识一个凭证，既不看 `passkeyRoles`，也不看年龄。

- 本人登录应用遵循全站规则，与 Web 相同。
- 进入设了 `signin.ssoOnly` 的组织，需要授权凭证中有该组织的单点登录。缺少时返回 `403 tenant_sso_required` 并带 `start`，Web 提供带 `tenant` 的 `account.reauthenticate`。浏览器转到该组织的单点登录，凭证加到设备的授权上。
- 离线同步同样如此，它使用访问令牌，不需要窗口。
- 之后开启 `ssoOnly`，在下一个请求即生效，无需查询；关闭后同一授权恢复可用。不撤销任何东西。

**Apple 按钮与组织。** Apple 与 Google、GitHub 一样是全站社交登录方式，所以由已有的 `signin.social`（`subset`）决定在哪里显示：

- 应用的登录页列出的方式与全站自己的登录页相同：Apple 与 Google、GitHub 并列（§8.1.1）。
- 组织的登录页只列出其 `signin.social` 保留的方式。设了 `signin.ssoOnly` 的组织一个也不列，与现在相同。
- 组织若在自己的页面上保留 Google 或 GitHub 却去掉 Apple，其设置页会显示提示：“应用商店要求在提供其他社交登录的地方同时提供‘通过 Apple 登录’。”不拒绝保存，因为这项要求针对整个应用，而应用的入口是全站的登录页。全站可以锁定 `signin.social`，以确保 Apple 处处可用。

### 7.3 会话时长：由谁限制什么

浏览器会话默认在 30 天未使用后结束，并且最长 90 天（`sessions.idleDays`、`sessions.maxDays`）。对应用而言，后者会让每天使用的人也被退出，与所有者的回答相悖。所以 `sessions.*` **只有在被明确设置时**才适用于应用，不论由全站还是组织设置，也不论值是多少：明确设为 90 算数，明确设为 120 也算数；未改动的默认值不算。目前设置服务无法区分全站的值是明确设置的还是默认的，A3 加入这个标记。

| 对象 | 受什么限制 |
|---|---|
| 设备授权的闲置时长 | 个人主页层的 `apps.idleDays`，以及该层明确设置的 `sessions.idleDays`，取较短者 |
| 设备授权的最长期限 | 该层的 `apps.maxDays`，以及该层明确设置的 `sessions.maxDays`，取较短者 |
| 窗口的应用会话 | 24 小时，并以授权为限 |
| 组织凭证的最长期限 | 该组织的 `apps.maxDays`，以及其明确设置的 `sessions.maxDays`；**该组织要求自己的单点登录时，另有 90 天的上限**（§16 第 4 条），取最短者 |
| 组织凭证的闲置时长 | 该组织的 `apps.idleDays`，以及其明确设置的 `sessions.idleDays`，取较短者 |
| 能否进入某组织 | 该组织的 `apps.access`、`apps.platforms`、`ssoOnly` 和 `passkeyRoles` |

**闲置时长在刷新时判断。** 每个窗口会话都是新的，看不出本人离开了多久。距上次刷新超过 24 小时的刷新，会让闲置时长已过的每个组织在授权中失去其凭证。

**应用会话与浏览器会话分开计数。** 每人保留最新的 50 个会话，而应用每天都创建新会话，所以几台设备就会把所有浏览器挤出去。一份授权最多保留两个窗口会话，它们不计入这 50 个。

## 8. 平台与应用商店要求

来源于 2026-12-21 核对。这些文本会变化，因此按编号和链接引用，便于审查者在每次提交前再次核对。

### 8.1 Apple（App Store、iOS，以及可能的 Mac App Store 版本）

#### 8.1.1 审核指南 4.8：登录服务

规则：应用若用第三方或社交登录作为主账户的登录方式，就必须同时提供另一种登录服务，满足：

- 收集的数据仅限姓名和邮箱地址；
- 允许用户对邮箱地址保密；
- 未经同意不为广告收集互动数据。

例外情形为：只使用公司自有账户的应用；替代应用市场；要求使用已有教育或企业账户的教育、企业或商业应用；使用政府身份证明的应用；特定第三方服务的客户端（[App Review Guidelines 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services)）。

**我们适用此条。** 官方服务器提供 Google 和 GitHub，而以上例外都不适用于通用笔记应用。

**我们选择“通过 Apple 登录”**，作为官方服务器的内置社交登录方式，出现在所有提供 Google 和 GitHub 的地方。它满足全部三个条件，审核人员熟悉它，服务器也已有模板（`internal/auth/templates.go`，form_post，用 `.p8` 签名的客户端密钥），正是为此保留的（所有者，2026-11-23）。我们没有采用自建一个“同等”的登录方式，因为它不会比我们已有的邮箱加密码更便宜，也不会更保护隐私。

服务器工作，放在切片 A8 中（§15）：

1. **在官方站点启用 Apple。** 注册一个 Services ID，返回地址为 `<origin>/api/auth/oidc/apple/callback`，并配置团队密钥。这是运维工作，但它需要 Apple 开发者账户，即 apps.md §13 中尚未确定的签名身份问题。
2. **私密中转邮箱。** Apple 只转发来自已注册发信域名、并配置了 SPF 和 DKIM 的、发往 `@privaterelay.appleid.com` 的邮件。需要在开发者账户中注册官方发信域名。服务器已经标记中转地址（`email_relay`），中转地址永远不会凭地址认领或转移账户。对 Apple 告知已关闭转发的地址，不再发送邮件，并在账户中显示“未送达：Apple 已关闭转发”（地址表新增列 `undeliverable`，§10）。
3. **服务器到服务器通知。** `POST /api/auth/apple/{slug}/events` 接收 Apple 签名的事件（api.md 的 “Apple's notices”）。服务器用 Apple 的公钥验证 JWS（`iss` 为 `https://appleid.apple.com`，`aud` 为我们的 Services ID 或应用的 Bundle ID）。早于本人最近一次 Apple 登录的事件忽略；重复处理同一事件不改变任何东西。处理方式：
   - `email-disabled`：把该地址标为无法送达。
   - `email-enabled`：清除该标记。
   - `consent-revoked` 和 `account-deleted`（Apple ID 已删除），对**目前另有可用登录方式**的人：移除该 Apple 身份及其令牌，结束以该身份登录的会话和设备授权，写入审计 `identity_unlinked`（`by: apple`），并通知本人。由组织的域名规则建立的关联不算其他登录方式，因为它只能登录该组织。
   - 同样的事件，对**目前没有其他可用登录方式**的人：保留关联，丢弃令牌，结束经 Apple 登录的会话和设备，写入审计 `identity_revoked`（`by: apple`）。本人再次授权时 Apple 给出的主体不变，所以保留关联才能回到原账户；否则会得到第二个空账户，原账户再也打不开。邮件验证码不算可用的登录方式：它可能不会发出，也可能进入另一个账户。
   - 如果本人**根本没有其他登录方式**，连目前被关闭的方式和自己的邮箱地址也没有：结束其全部会话和设备，并安排 30 天后删除账户（见下文）。已停用的账户不安排。

   Apple 自己的技术说明中，事件名称写法不一致（`account-delete` 和 `account-deleted` 都出现过），处理程序两者都接受，并记录未知类型而不采取动作（[Processing changes for Sign in with Apple accounts](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts)、[TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)）。
4. **保存 Apple 的刷新令牌。** 每次通过 Apple 登录时获得的刷新令牌，像其他提供方密钥一样密封保存在身份关联现有的 `refresh_enc` 列中（`linked_accounts`），按签发给的客户端各存一份。续期仓库令牌的循环必须跳过这些行。删除 PetalBook 账户时，以及本人解除 Apple 关联时，服务器通过可重试的任务调用 Apple 的 `/auth/revoke`，所以删除从不等待 Apple。TN3194 要求在删除账户时这样做，并说明即使没有任何令牌也要完成删除。
5. **Apple 的原生面板随商店版本提供。** 没有找到强制要求它的规定；我们计划采用，是因为 iOS 用户期望如此。提供方列表给出 `native: "apple"`，应用把 Apple 的响应发给 `POST /api/app/signin/apple`，服务器按应用自己的标识和 nonce 检查（api.md 的 “Apple's own sheet, in an app”）。测试构建在系统面板中使用 Apple 的网页。对在 Apple 面板中完成的登录，应用还按 TN3194 的要求关注 Apple 的凭据状态（撤销通知，以及每次回到前台时）。仅凭“已撤销”不退出登录，因为在 PetalBook 中移除 Apple 也会撤销它：应用先续期，当设备已被结束，或账户上仍有登录时所用的那个关联（按 `id`）时才退出。

**测试构建与商店构建使用同一个 bundle id**（所有者，2026-12-25），所以对 Apple 来说是同一个应用。在测试服务器上撤销某人的令牌，很可能会结束其对整个应用的授权，而 Apple 只通知该应用登记的一个地址。两个服务器都启用 Apple 登录时，在一边解除关联或删除账户，可能使同一 Apple 账户在另一边退出登录，还可能在那里触发删除：如果官方服务器上的账户只能用 Apple 登录，在测试服务器上解除 Apple 关联，可能使该账户在 30 天后被删除。在所有者另行决定之前，测试使用没有在官方服务器上用过的 Apple 账户。为测试构建单独设置 App ID 和 Services ID 可以消除这一影响。

人机界面指南要求 Apple 按钮不小于其他登录按钮，且无需滚动即可看到。直接显示的按钮中 Google 在最前、Apple 在最后（所有者）；各行大小相同，Apple 始终在直接显示之列，在 375 × 667 的屏幕上可见。

**只用 Apple 登录的人：账户在 30 天后删除**（所有者，2026-12-27）。TN3194 要求在收到 `consent-revoked` 或 `account-deleted` 后满足账户删除的要求：令牌、服务器上保存的数据和设备上的数据。对另有其他登录方式的人，我们的理解是移除来自 Apple 的内容即可：账户凭那种方式仍属于本人。对只用 Apple 的人，服务器安排删除（api.md 的 “When Apple ends the only way in”）：

- 沿用本人删除账户的记录和任务，但有自己的到期时间和原因，所以邮件、审计日志和管理界面都不会说是本人申请的。
- 登录即取消，并告知本人。收到通知时结束全部会话和设备，避免有人继续使用即将删除的账户。
- 重复的通知，或早于最近一次 Apple 登录的通知，既不改变时间，也不重新安排。本人自己申请的删除保持不变。
- “只用 Apple”指不存在任何其他方式：密码、通行密钥、其他提供方或本人自己的邮箱地址，即使因设置暂时不能使用，也算其他方式。
- 只有本人能够取消时，期限才会计算。停用的账户重新启用、已删除的账户恢复，或 Apple 登录在失效后恢复可用时，30 天重新开始。
- 到期时服务器再次检查，并在停用账户之后、移除任何内容之前再检查一次。如果此时已有其他登录方式，或之后又登录过，则取消安排，保留账户。
- 共享空间唯一所有者和最后一位管理员的阻止条件照样生效：删除会等待，每天重试一次，并记入审计日志。

`account-deleted` 之后无人能再用 Apple 登录。中转地址收不到邮件，而有其他邮箱地址的人不会被删除，所以无法用邮件提醒任何人。这一点已被接受。

另有两个较小的问题尚未决定：另有登录方式的账户上，非主邮箱的中转地址是否移除（它来自 Apple，且收不到邮件）；被这些事件结束的设备是否同时删除其副本：目前保留，与其他远程退出一样，删除则会丢弃尚未发送的改动。

#### 8.1.2 审核指南 5.1.1(v)：在应用内删除账户

规则：允许创建账户的应用，必须允许用户在应用内发起删除账户。Apple 的支持页面补充：

- 可以用网页链接完成后续流程；
- 仅停用账户不够；
- 删除可以需要一段时间，但要告知用户所需时长，并在完成时告知；
- 只有同时提供“立即删除”时，才能提供延后的日期。

（[审核指南 5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage)、[Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/)。）

**删除自己的账户满足此条**（Core #206、Server #331；api.md 的 “Deleting your own account”）。它属于本人自己的管理，不是管理功能，所以应用中也有：设置 → 账户 → 删除账户，与网页上是同一个页面。它在 7 天后生效，本人也可以选择立即生效；7 天内重新登录即取消。这正是 Apple 的要求：延后的日期与“立即删除”并存，并告知所需时长。

它对设备意味着什么，见 §6.3：申请删除会结束所有设备；刷新和创建新会话从不取消删除；账户彻底不存在之后，设备删除其副本。唯一仍需实现的是调用 Apple 的撤销（见上文）。

#### 8.1.3 系统浏览器还是 `ASWebAuthenticationSession`

审核指南没有指定登录用的 API。5.1.1(vii) 要求使用 `SFSafariViewController` 时它必须可见，2.5.6 要求浏览网页使用 WebKit。应用自己的登录页在应用中运行（§4.1）。对提供方和单点登录，我们在 iOS 上使用 `ASWebAuthenticationSession`：它是系统的登录会话（Safari 的 Cookie、通行密钥和密码管理器），不是内嵌的网页视图，Google 也接受它。在 macOS 上，桌面应用为它们使用默认浏览器（RFC 8252）。只有当沙盒化的 Mac App Store 版本无法在环回地址监听时，才需要 `ASWebAuthenticationSession`（§4.3）。

#### 8.1.4 审核用演示账户（2.1(a)）

审核需要可用的演示账户和在线的服务器（[审核指南 2.1](https://developer.apple.com/app-store/review/guidelines/#app-completeness)）。

- 我们在官方服务器上保留一个普通的密码账户，带一个示例空间。它没有特殊代码路径，也没有特殊标记，所以审核人员看到的与用户完全一样：用密码即可登录、在应用内完成登录、再次验证并删除账户，无需邮件验证码，新设备和任何国家地区都一样。
- 交给审核人员的是**用户名**，不是邮箱地址：先输入地址会进入邮件验证码步骤。该账户不要求通行密钥、没有临时密码、已同意条款，登录时没有第三方人机验证。
- Google Play 要求可重复使用、随时有效的凭据，而任何更新都可能触发审核。所以密码只在同时更新商店表单时更换，不按周期轮换。
- 审核人员可能在这个账户上测试账户删除，下次提交前由人重新建立。无需为此开发任何东西。

### 8.2 Google Play 与 Google 登录

- **账户删除**（[Play 管理中心帮助：账户删除要求](https://support.google.com/googleplay/android-developer/answer/13327111)）。允许创建账户的应用需要两样东西：
  - 应用内删除账户及其数据的路径（可以从应用链接到网页资源）；
  - 在“数据安全”表单中填写一个网页链接，用户不必安装应用也能在那里申请删除。该页面须写明与 Play 上一致的应用名或开发者名。

  因安全、防欺诈或法律原因保留的数据必须披露。删除功能本身已有（§8.1.2）。A8 增加一个公开页面 `<origin>/account/delete`。页面写明 PetalBook，给出步骤，说明删除什么、保留什么、何时执行，链接隐私政策和站点联系地址，并只有一个按钮：未登录时用于登录（无需应用即可完成），已登录时前往删除账户的区域。隐私声明（5.15）列出删除后仍保留的内容：审计记录（保留到其保存期限为止）、备份中的内容，以及已结束设备的记录（最多 400 天，§6.3）。Google Play 要求说明期限，而页面本身不写期限，所以**提交前官方服务器须具备**：
  - `legal.privacyUrl`，并且该政策按实际设置写明每一项期限；
  - `legal.contact`：没有它，无法登录的人只会看到“联系站点管理员”，这并不是能联系到我们的方式；
  - 会到期的审计日志规则。默认情况下，不满 90 天**或**属于最新 100,000 条的记录都会保留，所以在小型服务器上，保留时间会超过任何写明的期限：将 `audit.keepMode` 设为 `and`，或为各类别分别设置天数。
- **隐私政策**（[审核指南 5.1.1(i)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage)）。两个商店都要求提供，Apple 还要求应用内有链接。设置 `legal.privacyUrl` 后，应用在“关于”和登录页显示它，所以提交前官方服务器要先设置好。
- **“数据安全”表单。** 登录涉及收集：
  - 姓名、邮箱地址和用户 ID（账户）；
  - 设备名称、平台和应用版本（设备记录）；
  - 登录审计日志中的 IP 地址（安全、防欺诈）；
  - 崩溃报告，仅在用户点击“发送报告”时（apps.md §13）。

  不用于广告，也不共享。表单依据这份清单填写；设备记录或审计字段发生变化时同步更新表单。
- **Google 禁止在内嵌网页视图中登录**（[Google Developers Blog，2021](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html)，错误为 `disallowed_useragent`）。我们的 Google 登录运行在系统浏览器中（§4.3）：Android 上是 Auth Tab 或 Custom Tabs，桌面上是默认浏览器，iOS 上是 `ASWebAuthenticationSession`。它从不在网页视图中，因此不受影响。我们不使用 Credential Manager 的原生“使用 Google 账号登录”，因为账户是我们自己的，Google 只是若干登录方式之一。以后若需要，可以在 Android 上用与 Apple 原生面板类似的接口加入（§8.1.1）。
- **App Links。** Android 回调需要官方主机上的 `assetlinks.json`（§2.1），Auth Tab 还需要对其进行验证（[Auth Tab 指南](https://developer.chrome.com/docs/android/custom-tabs/guide-auth-tab)）。

### 8.3 Microsoft Store、macOS 公证、Linux

- **Microsoft Store**（[Store Policies 7.20](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies)，2026-10-22 生效）：
  - 10.3.1：在认证备注中提供可用的演示账户（使用同一个审核账户）；
  - 10.3.2：服务器必须在线；
  - 10.5：提供隐私政策网址，并安全地传输个人信息。

  没有关于账户删除或特定登录服务的要求。WAM（Windows 的账户代理）可选，不使用，因为我们的账户不是 Microsoft 账户。环回回调在打包（MSIX）的应用中照常可用（**待验证**：环回监听在包中是否需要额外的能力声明）。首个版本使用 NSIS 安装程序（apps.md §6.7 S3），不经过 Store。
- **macOS 公证**（`.dmg`）没有关于登录的规则。只有将来通过 Mac App Store 发布时，4.8 和 5.1.1(v) 才适用，届时由同样的服务器工作满足。
- **Linux** 没有关于登录的商店规则。唯一与登录相关的问题是凭据库（§5.6）。若将来发布 Flathub 版本，需要 Secret Service 门户权限（**待验证**）。

### 8.4 中国大陆（仅作说明）

在中国大陆上线是单独的部署（所有者 2026-11-23），因此是一个单独的构建版本，有自己的源常量（§2.1）、自己的客户端 ID 和关联文件，以及届时加入的微信和手机号登录。审核指南 4.8 在那里同样适用：微信是第三方登录，所以仍需提供 Apple。中国应用商店另有自己的规则（备案、实名等），不在本文范围内。本设计中没有任何地方假定一份代码只对应一个源。

## 9. 接口

遵循 docs/api.md 的约定。OAuth 端点按 OAuth 的格式返回错误（`error`、`error_description`），`/api` 接口按 API 的格式返回（`error`、`message`）。以下内容将写入 api.md 的 “OAuth for MCP clients” 一节（改名为 “OAuth: MCP clients and apps”），以及新的 “Apps and devices” 一节。

### 9.1 发现

- `GET /.well-known/oauth-authorization-server` 新增 `revocation_endpoint`（`/oauth/revoke`）和 `revocation_endpoint_auth_methods_supported: ["none"]`。
- `GET /.well-known/oauth-protected-resource/api/app`：`{"resource": "<origin>/api/app", "authorization_servers": ["<origin>"], "bearer_methods_supported": ["header"]}`。
- `GET /oauth/clients/{desktop|ios|android}`：第一方客户端的客户端元数据文档，由 `--public-url` 生成：

  ```json
  {"client_id": "https://app.petalbook.app/oauth/clients/desktop",
   "client_name": "PetalBook for desktop",
   "redirect_uris": ["http://127.0.0.1/callback", "http://[::1]/callback"],
   "grant_types": ["authorization_code", "refresh_token"],
   "response_types": ["code"], "token_endpoint_auth_method": "none"}
  ```

  在没有设置关联参数的服务器上，`ios` 和 `android` 返回 `404` 并被拒绝（§2.1）。这些参数在 A2 中实现（§15），所以应用有了自己的标识后，服务器就可以提供 `ios`。设置之后，`ios` 只列出 `<origin>/app/callback/ios`；`android` 列出 `<origin>/app/callback/android`。提供这些文档是为了透明，服务器从不抓取自己的文档。
- `GET /.well-known/apple-app-site-association` 和 `GET /.well-known/assetlinks.json`：来自 `--apple-app-id` 和 `--android-app`，否则返回 `404`。
- `GET /app/callback/{ios|android}`：系统没有把链接交给应用时，显示“请打开 PetalBook 完成登录。”的页面，不含脚本。没有应用的 PKCE 校验值（verifier）和机密，地址中的授权码就无用。

### 9.2 应用的 `GET /oauth/authorize`

参数见 §4.3。在现有检查之外增加：

- `client_id` 必须是三个第一方 ID 之一，`redirect_uri` 必须是该客户端的回调形式之一（桌面端为任意端口的环回地址）。否则错误页显示 `invalid_request`，不进行任何重定向。
- 其他客户端请求 `resource=<origin>/api/app`：错误页显示 `invalid_target`（§2.3）。
- 对应用忽略 `scope`，授权代表本人。
- `attempt`：由同一客户端通过 `POST /api/app/signin` 发起、且仍未结束的登录的 id。否则错误页显示 `invalid_request`。
- `provider`：必须是全站提供的，或该地址所属组织的提供方；浏览器直接转到那里。`login_hint` 是地址。
- 不读取浏览器的 PetalBook 会话，也不在浏览器中创建会话。
- 在桌面端，最后一页询问“继续登录 PetalBook 桌面版？”，写明账户和设备；“取消”向回调返回 `error=access_denied`。该页面属于等待中的请求，不属于浏览器会话。它的接口随 A1 确定。
- 已停用的账户在这里被拒绝，有自己的页面（§4.1）。只登录到一个组织的情形可以通过，但受限制（§5.4）。
- `apps.access: refuse` 和 `apps.platforms` 在发起登录时判断（§9.5）。
- 每台服务器最多 1000 个等待中请求的现有上限照旧。

### 9.3 令牌响应

页面 `/oauth/consent` 及其接口保持不变，只供 MCP 客户端使用。

`POST /oauth/token` 刷新应用授权的方式与其他授权相同。应用的授权码不在那里兑换，而是在 `POST /api/app/signin/code`（§9.5）。最初的令牌由 `finish` 给出：

```json
{"device": {"id": "01JF0D3V1C", "name": "NORA-LAPTOP"},
 "access_token": "…", "token_type": "Bearer", "expires_in": 600, "refresh_token": "pbr_…"}
```

本人已有 20 台有效设备时，`finish` 返回 `409 device_limit`；页面列出这些设备，每台旁边都有“退出登录”。

如果登录时带的设备 ID 所属设备已经结束，而且当时有等待执行的删除，`finish` 的响应还会像被拒绝的刷新那样带上它：`"copies": "remove"` 或 `"remove": […]`，以及 `wipe_receipt`。它针对的是应用在这次登录之前保存的内容。应用先删除并确认，然后才做其他事（§6.3）。

应用授权的刷新被拒绝时，只要服务器认识该令牌，`400 invalid_grant` 就会附带额外成员：

```json
{"error": "invalid_grant", "error_description": "This device was signed out.",
 "petalbook_reason": "device_wipe", "copies": "remove", "remove": [], "wipe_receipt": "pbw_…"}
```

- `copies` 为 `keep`、`release` 或 `remove`，依共用表而定（server-spaces-offline.zh-CN.md §3.6）。
- `remove` 列出需要删除副本的单个空间（没有时省略）。
- 两者之一要求删除内容、且该令牌可以确认时，才有 `wipe_receipt`（§6.3）。

`petalbook_reason` 取以下值之一：

- `device_signed_out`；
- `device_wipe`（总是带 `copies: "remove"`）；
- `account_disabled`；
- `account_deleted`（总是带 `copies: "remove"`，并与其他删除一样带回执：本人已不在，但组织可能还在等待确认，见 server-spaces-offline.zh-CN.md §3.7）；
- `expired`；
- `reuse_detected`；
- `replaced`；
- `app_refused`（全站关闭了应用）。

`petalbook_idle_days` 随 `expired` 一起返回，是当时适用的天数上限。

对未知或格式错误的令牌，以上成员都不出现，应用也就不删除任何东西。把一个曾经有效的刷新令牌为何失效告诉其持有者，并不会透露它本来试不出来的信息。

访问令牌的声明增加 `did`（设备 ID）和 `kind: "app"`。

### 9.4 `POST /oauth/revoke`（RFC 7009）

请求体为 `application/x-www-form-urlencoded`，包含 `token`（刷新令牌或访问令牌）、可选的 `token_type_hint` 以及 `client_id`。无论令牌是什么，都按 RFC 7009 返回 `200` 和空响应体。对应用授权，它结束授权及其会话，并把设备标为 `signed_out`，由 `device`。MCP 客户端也可以使用。它与 `/oauth/token` 一样不接受 Cookie，并响应所有来源。

### 9.5 登录与窗口的会话

- `POST /api/app/signin`：`{client, deviceName, os, device?}`；返回 `200 {secret, attempt, expires}`。`attempt` 是在浏览器中指明这次登录的 id（§4.3），不是机密。
  - `deviceName`：去除首尾空白后 1–80 个字符，删除控制字符。缺失时使用平台名（“Windows 计算机”）。`os` 必须是该客户端的系统之一。
  - 带应用访问令牌时，它改为发起对一个组织的验证（`tenant`）、一次关联（`link`），两者都没有时则是同一人在该设备上再次登录（§5.5）。
  - 全站的 `apps.access` 或 `apps.platforms` 不允许时返回 `403 app_refused`，并写入审计记录 `app_access_refused`。`PetalBook-Client` 低于最低版本时返回 `426 client_too_old`（带 `download`，apps.md §10）。
- `POST /api/app/signin/code`：机密、授权码和 PKCE 校验值（verifier）；创建未完成的会话。`409 signin_failed` 在 `code` 中说明原因。
- `POST /api/app/signin/finish`：机密和未完成的会话；返回 `200`，带设备和令牌。60 秒内重复调用得到相同的响应。`409 signin_unfinished` 指明还需要什么。
- `POST /api/app/signin/apple`（A8）：见 §8.1.1 第 5 条。
- `POST /api/app/session`（应用访问令牌）：返回 `204` 和会话 Cookie，`Max-Age` 为 24 小时。会话带 `client = 'app'`、`grant_id`、`device_id` 和授权的凭证。一份授权最多保留两个，创建第三个时结束最旧的。只有距凭证中的登录时间不超过 10 分钟，会话对二次验证才算新近验证的。`Origin` 或 `Sec-Fetch-Site` 表明来自其他网站的请求返回 `403`。令牌问题照常返回 `401 token_*`，`426 client_too_old` 同上。
- `GET /api/ping?n=…`：不需要会话；返回 `204`，带 `PetalBook-API: 1` 和 `PetalBook-Ping: n`。每个 `/api` 响应都带前一个响应头。
- `GET /api/meta` 增加 `publicUrl`、`api`、`clients` 和最低界面版本。
- `POST /api/auth/discover` 以及 `email/begin` 转到组织时的响应增加 `organization: {name}`（目前还不发送）。

### 9.6 从应用看设备

- `GET /api/app/device`（应用令牌）：`{"id", "name", "state", "platform", "os", "user": {"id", "name", "avatar"}}`，供外壳在不加载 Web 的情况下显示账户菜单。
- `POST /api/app/device`（应用令牌）：`{"name"?, "unsynced"?}`。用于重命名设备或报告未同步数量，返回 `204`。这是报告该数量的唯一途径：数量变化时，以及创建新会话时。限流见 §11。
- `POST /oauth/device/wiped`：表单 `receipt=pbw_…`。不需要令牌（授权已不存在），回执本身就是证明。它确认的是带来该回执的响应所要求的全部内容，包括单个空间。返回 `200`，回执已使用过也返回 `200`。
  - 回执不存储。它由设备 ID、最近一次删除要求的时间，以及用服务器密钥对两者计算的 HMAC 组成。再次发出同样的刷新会得到相同的回执。
  - 由于其中含有时间，回执无法确认在它给出之后才提出的删除。

### 9.7 本人的设备与会话

- `GET /api/account/devices`：`{"devices": [Device]}`，先列有效设备，再列已结束的设备，只要其记录仍保留（§6.3）。发出请求的会话所属设备的 `current` 为 true。

  ```json
  {"id": "01JF0D3V1C", "name": "NORA-LAPTOP", "platform": "desktop", "os": "windows",
   "appVersion": "0.4.0", "created": "…", "lastSeen": "…", "state": "active",
   "ended": null, "endedBy": null, "wipe": "none", "unsynced": null, "unsyncedAt": null, "supersededBy": null, "current": false}
  ```

- `PATCH /api/account/devices/{id}`：`{"name"}`，返回 `204`。
- `DELETE /api/account/devices/{id}?wipe=1`：返回 `204`。带 `wipe=1` 时，除非会话是新近验证的，否则返回 `reverify_required`。设备不属于调用者时返回 `404 not_found`。也可以用于当前设备（应用随即退出登录）。带 `wipe=1` 时，对已结束的设备也接受；对已被取代的设备返回 `409 conflict`（§6.3）。
- `GET /api/account/sessions`：调用者的**浏览器**会话，`{"id", "method", "userAgent", "created", "lastUsed", "current"}`。`DELETE /api/account/sessions/{id}` 结束其中一个，`DELETE /api/account/sessions` 结束除当前外的所有会话（`reason: signed_out_elsewhere`）。两者都不影响应用的窗口会话，后者随其设备结束。两者都不要求二次验证，因为它们只会结束东西。
- 供全站管理员使用：`GET /api/users/{id}/devices` 和 `DELETE /api/users/{id}/devices/{device}?wipe=1`。沿用对账户操作的现有规则（全站权限和二次验证）。组织管理员得到 `403 account_not_held`。
- 令牌访问以上所有接口都返回 `403 token_scope`；应用会话可以访问本人账户的接口（它们属于本人自己）。

### 9.8 新错误代码

写入 `web/src/i18n/errorCodes.json`，并提供两种语言的文案：

| 代码 | 状态 | 含义 |
|---|---|---|
| `app_session_scope` | 403 | 应用会话请求了管理功能 |
| `signin_failed` | 409 | 通过提供方登录未成功，`code` 说明原因 |
| `app_refused` | 403 | 组织（带 `tenant`）或全站不允许应用，或不允许此平台 |
| `device_limit` | 409 | 已有 20 台有效设备，响应中列出它们 |
| `signin_unfinished` | 409 | 登录还差一步，响应指明是哪一步 |
| `client_too_old` | 426 | 应用低于最低版本（apps.md §10） |

## 10. 数据表与索引

**实际实现中，设备与它的登录是 `app_devices` 中的同一行**，而不是一台设备加上 `oauth_grants` 中的一行：两者总是一一对应，否则每条处理 MCP 客户端授权的语句都要排除应用。该行保存 §5.4 的凭证（`proofs`）、有效的刷新令牌（`refresh_hash`、`refresh_gen`）、被它替换的令牌（`refresh_prev`）、该设备最近一次登录开始时的代次（`refresh_floor`），以及结束的方式（`ended`、`ended_by`、`end_reason`、`end_copies`）。没有 `state`：`ended` 为 0 时设备有效。`oauth_grants` 保持原样，下文关于它的说明适用于 `app_devices`。删除数据、未同步数量、较新记录所用的列以及 `sessions.grant_id`，随使用它们的切片加入。进行中的登录保存在内存中：服务器重启之后，应用重新开始登录。

以下是最初的方案。

以下修改的是 `internal/store/schema.sql`，它是 SQLite 与 PostgreSQL 共用的一个文件，在 v0 阶段原地修改。用旧基线创建的数据库会被拒绝并提示“重新创建”，拉取请求合并后重建演示环境。不写任何迁移代码。所有新表和新列遵循该文件的规则：只用 `TEXT COLLATE "C"` 和 `BIGINT`，时间为 Unix 毫秒，布尔值为 0 或 1。

```sql
-- One installed app that signed in (native sign-in). grant_id is the grant it holds, or held when it ended;
-- a person's devices are listed by app_devices_user. The row is kept 90 days after it ends (400 while its data
-- is to be removed), then the hourly sweep deletes it by app_devices_ended. key_thumbprint and push_token are reserved (proof of possession,
-- phone push); nothing writes them yet.
CREATE TABLE app_devices (
  id             TEXT COLLATE "C" PRIMARY KEY,
  user_id        TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform       TEXT COLLATE "C" NOT NULL,          -- desktop | ios | android
  os             TEXT COLLATE "C" NOT NULL,          -- windows | macos | linux | ios | android
  name           TEXT COLLATE "C" NOT NULL,
  app_version    TEXT COLLATE "C" NOT NULL DEFAULT '',
  grant_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  created        BIGINT NOT NULL,
  last_seen      BIGINT NOT NULL,
  state          TEXT COLLATE "C" NOT NULL DEFAULT 'active', -- active | signed_out | revoked | expired
  ended          BIGINT NOT NULL DEFAULT 0,
  ended_by       TEXT COLLATE "C" NOT NULL DEFAULT '',  -- device | self | admin | system
  end_reason     TEXT COLLATE "C" NOT NULL DEFAULT '',  -- '' | reuse_detected | expired | account_deleted
  superseded_by  TEXT COLLATE "C" NOT NULL DEFAULT '',  -- the newer record of the same installed app
  wipe           BIGINT NOT NULL DEFAULT 0,            -- 0 none, 1 requested, 2 done
  wipe_asked     BIGINT NOT NULL DEFAULT 0,
  wipe_done      BIGINT NOT NULL DEFAULT 0,
  unsynced       BIGINT,                               -- NULL: never reported
  unsynced_at    BIGINT,
  key_thumbprint TEXT COLLATE "C" NOT NULL DEFAULT '',
  push_token     TEXT COLLATE "C" NOT NULL DEFAULT ''   -- sealed, when phone push exists
);
CREATE INDEX app_devices_user ON app_devices(user_id, state, last_seen);
CREATE UNIQUE INDEX app_devices_grant ON app_devices(grant_id) WHERE grant_id <> '';
CREATE INDEX app_devices_ended ON app_devices(ended) WHERE ended > 0;
```

**彻底清除某人时**，`ON DELETE CASCADE` 不会立即运行：其在 `users` 中的行作为墓碑保留。`PurgeUserData` 目前会删除此人的全部授权，以后只删除 MCP 授权。应用授权（包括之前已经结束的）记为 `account_deleted`，凭证和设备名称被抹去，设备设为 `wipe = requested`。

级联会在之后运行。每天的 `SweepTombstones` 在不再有任何内容提到此人时删除墓碑，通常是审计日志的 90 天过后；设备和授权会随之消失，远早于 §6.3 的 400 天。所以该清理增加一个条件：只要 `app_devices`、`oauth_grants` 或 `offline_copies` 中还有行指向此人，墓碑就保留。每项检查都只是一次以人开头的索引查找。这些行到期后由每小时的清理删除，墓碑则由下一次每日清理删除。

`oauth_grants` 新增：

- `kind TEXT COLLATE "C" NOT NULL DEFAULT 'mcp'`（`mcp` 或 `app`）；
- `device_id TEXT COLLATE "C" NOT NULL DEFAULT ''`；
- `ended BIGINT NOT NULL DEFAULT 0` 和 `end_reason TEXT COLLATE "C" NOT NULL DEFAULT ''`：已结束的应用授权会保留（§6.3）。已结束的 MCP 授权照旧删除；
- `refresh_prev_hash TEXT COLLATE "C" NOT NULL DEFAULT ''` 和 `refresh_prev_gen BIGINT NOT NULL DEFAULT 0`：仍然有效的被替换令牌（§5.2）；
- `proofs TEXT COLLATE "C" NOT NULL DEFAULT '{}'`，即 §5.4 中按租户记录的映射。应用授权的 `proof_provider` 保存登录所用的提供方，这样删除提供方时可以找到由它登录的设备。`mcp` 授权的三个 `proof_*` 列保留不变。把它们并入 `proofs` 是以后的整理工作，不在本次范围内。

索引：`oauth_grants_user_kind ON oauth_grants(user_id, kind, created)` 取代 `oauth_grants_user`，使 `GET /api/account/grants`（仅 MCP）和设备清理共用一个索引。应用授权的闲置清理读取 `oauth_grants_used`。

`sessions` 新增 `grant_id TEXT COLLATE "C" NOT NULL DEFAULT ''` 和 `device_id TEXT COLLATE "C" NOT NULL DEFAULT ''`，并建索引 `CREATE INDEX sessions_grant ON sessions(grant_id) WHERE grant_id <> ''`。结束授权时，在同一事务中通过此索引结束其会话。现有的 `client` 列，窗口的会话为 `app`，未完成的会话为 `signin`。

还有一点待定：`oauth_grants` 的哪一列保存只限一个组织的授权所属的组织（§5.4）。

新增 `oauth_grant_saml`：列与 `saml_sessions` 相同，以授权和提供方为键，并在 `(provider_id, name_id)` 上建索引。提供方的登出通过它找到由其登录的设备（§6.3）。

账户地址新增 `undeliverable BIGINT NOT NULL DEFAULT 0`（§8.1.1），在切片 A8 中：值为 Apple 告知已关闭转发的时间，未知已关闭时为 0，不建索引。续期循环的索引改为只含需要续期的行（`renew_at > 0`），Apple 的行因此不在其中。Apple 的刷新令牌不需要新列：身份关联（`linked_accounts`）已有密封的 `refresh_enc`。

**PostgreSQL 要点。** 审查时核对：

- 部分索引在两种数据库上完全相同（两者都支持 `WHERE`）；
- `grant_id` 上的 `UNIQUE` 排除了 `''`；
- 结束授权、设备和会话在同一事务中完成；
- `kind = 'app'` 的刷新路径与 MCP 路径一样获取授权行锁（`refreshlock_test.go` 覆盖两种类型）；
- 每小时的清理按有限批次删除；
- `finish` 锁定本人的行，使两个同时进行的登录不能越过 20 台设备的上限；
- 没有依赖区域设置的 `LIKE` 或文本比较。

**每个请求的开销。** 应用访问令牌的检查方式与现在的 MCP 令牌相同：先验签名，再查授权缓存（30 秒；进程内撤销立即生效），无查询。窗口的会话是普通会话。`last_seen` 和 `app_version` 在刷新或创建新会话时最多每小时写入一次，从不按请求写入。

## 11. 频率限制

使用与登录相同的内存表（10,000 个键，最久未见的先淘汰）。地址的计算方式同 “Conventions”。

| 接口 | 限制 | 超出时 |
|---|---|---|
| `POST /oauth/token`，应用授权 | 每个授权每分钟 10 次成功的刷新。失败的授权码和未知的刷新令牌计入令牌失败表（与 API 令牌相同，每个地址每分钟 10 次）。带原因被拒绝的刷新不算失败。按地址不限制成功次数：否则同一地址后面有几百台设备的办公室会被锁在外面。 | `429 temporarily_unavailable`，带 `Retry-After` |
| `POST /oauth/revoke`、`POST /oauth/device/wiped` | 每个地址每分钟 30 次 | `429` |
| `GET /oauth/authorize`（应用） | 现有的待决上限（每台服务器 1000 个） | 错误页 |
| `POST /api/app/signin` | 每个地址每分钟 30 次 | `429 rate_limited` |
| 进行中的登录 | 每个地址同时 100 个，整台服务器 10,000 个。超出时，由一个还没有人登录的让出位置：先从同一地址中选；达到总数上限时，从数量最多的地址中选，最早的先让出 | `429 rate_limited`，仅当其中每一个都已有人登录时 |
| `POST /api/app/signin/finish` | 每个机密 10 次 | `429 rate_limited` |
| `POST /api/app/session` | 每个授权每分钟 30 次 | `429 rate_limited` |
| `GET /api/ping` | 每个地址每分钟 120 次 | `429` |
| `POST /api/app/device` | 每台设备每分钟 6 次 | `429` |
| `POST /api/auth/apple/{slug}/events` | 总计每分钟 600 次。签名错误的请求在第一次密钥检查后即丢弃，不做后续处理。 | `429` |
| 新设备 | 每人最多 20 台有效设备，每人每天最多新增 10 台 | `409 device_limit`；页面说明是哪一个上限 |

## 12. 桌面外壳一侧

这是 PetalBook-Desktop 的切片 DS2，以及浏览器途径的 B1（apps.md §6.7 与本文 §15），细节在此确定。

### 12.1 打开浏览器

`shell.openExternal(authorizeURL)` 只用主进程根据常量源（§2.1）构造的地址调用。授权地址从不来自页面：`signin.external` 接受提供方和地址，`account.reauthenticate` 接受 `tenant`，按 slug 校验（`[a-z0-9-]{1,63}`）。同一时间只有一个流程：第二个会取消前一个并关闭其监听。打开浏览器之前显示过渡并检查连接（§4.5）。浏览器打开期间，卡片显示“请在浏览器中继续”，并提供“取消”和“重新打开浏览器”。

### 12.2 环回监听

- 在打开浏览器之前绑定 `127.0.0.1` 的端口 0，最多监听 **10 分钟**，即一次经由提供方的登录的有效期。超时后关闭，应用显示“登录未在限定时间内完成。请重试。”
- 只响应 `GET /callback`。其他请求（网站图标、探测）返回 `404`，不结束流程。
- 检查：
  - `Host` 头为 `127.0.0.1:<port>`；
  - `state` 与保存的值相等（常量时间比较）；
  - `iss` 等于源（RFC 9207，防混淆攻击）；
  - 存在 `code`，或存在 `error`（此时显示错误并结束）。
- `state` 或 `iss` 错误的请求得到“此登录不是由本应用发起的”页面，并且**不**结束流程，这样本机其他进程无法靠抢先猜测来取消用户的登录。只有正确的请求才会结束流程。
- 响应是静态页面“已登录。你可以关闭此标签页并返回 PetalBook。”，不含脚本，也不从别处加载任何内容，并带以下响应头：`Cache-Control: no-store`、`Referrer-Policy: no-referrer`、`Content-Security-Policy: default-src 'none'`。随后关闭监听，应用窗口置于前台。授权码会立即兑换，所以浏览器历史中留下的地址是无用的（一次性，60 秒，PKCE，还需要这次登录的机密）。
- PKCE 校验值（verifier）和 `state` 只在内存中，流程结束即丢弃。

### 12.3 保存凭据

应用数据目录中的 `account.json` 内容为：

```json
{"version": 1, "active": "<user id or null>", "accounts": [
  {"user": {"id": "…", "name": "…", "email": "…", "avatar": "…"},
   "deviceId": "…", "refresh": "<encrypted>", "tenant": null,
   "state": "active | ended | revoking", "reason": "…",
   "lastPath": "/s/…", "unsent": 0, "copyAsked": false}]}
```

- 同一时间只有一个账户处于使用中。已结束的账户仍列出，所以之后的“删除数据”仍能到达它们。
- 登录只限一个组织时设置 `tenant`（§5.4）。
- 登录后的第一个页面带有是否复制本机页面的问题；离开该页面时，`copyAsked` 变为 `true`（apps.md §6.8）。
- 每个账户有自己的浏览器存储 `persist:account-<user id>`。登录过程使用临时存储。
- `user` 用于在网络响应之前显示账户菜单，不是机密。
- 每次轮换后、使用新令牌之前，以原子方式写入文件（先写临时文件，再重命名）。如果应用恰好在收到响应和写入之间被终止，下次启动时会发送旧令牌。它的后继令牌从未被出示，所以它仍然有效，并得到新的后继令牌（§5.2）。没有人会因此被退出登录。
- Linux 的回退见 §5.6。
- 设备从别处被退出登录之后，该条目保留，状态为 `ended`。失效的令牌留下来，用于得知之后的“删除数据”（§6.3）。

### 12.4 窗口的会话

每个账户有自己的分区。启动时和登录后，外壳在需要时先刷新，用该分区自己的 `fetch` 请求会话 Cookie，然后从设备打开界面。收到 `401` 时，页面调用 `account.renew` 并重试请求。

- 续期不重新加载页面，所以编辑器中正在输入的内容不会丢失。
- **页面永远看不到令牌。** Cookie 为 HttpOnly。桥接的 `account.*` 调用只返回结果如何（apps.md §7.2）。预加载脚本不暴露任何与凭据相关的内容。访问令牌只存在于主进程和引擎中。
- `account.changed` 在账户登录、续期失败或退出登录时通知 Web。

### 12.5 引擎对令牌的使用

已登录账户保留在设备上的空间由单独的进程 `petalbook-engine account` 提供，即手机端的引擎，通过环回地址访问。它的启动方式与本机引擎相同：密钥从 stdin 给出，就绪行写到 stdout；每个请求都以 Bearer 令牌的形式携带该密钥。各项调用和各行见 docs/api.md，“The engine of an account”。

- **固定的源。** 外壳在打开账户（`open`）时给出源。引擎不与其他主机同步，也不跟随任何重定向。
- **获取令牌。** 引擎在 stdout 上写一行 `{"type": "token", "ask": 7, "fresh": false}` 请求令牌，外壳用 `token` 调用回答。引擎在每次向服务器发请求前都会询问；收到 `401` 之后以 `fresh` 询问，外壳先刷新（单飞）再回答。
- **引擎从不持有刷新令牌**，从不把令牌写入磁盘，也从不记录令牌（apps.md §11 的日志过滤包括 `Bearer`）。
- **登录已结束。** 刷新被拒绝时，外壳用服务器所说的内容回答下一次询问：`{"ended": {"code": "…", "copies": "…", "remove": […]}}`。引擎照此执行（server-spaces-offline.zh-CN.md §3.6），并自己向服务器提交回执。
- **登录信息暂时读不出时**（钥匙串已锁定），外壳回答 `notNow`，引擎不据此作任何结论。

### 12.6 在应用中退出登录

首先由页面处理未发出的文字：等待编辑器完成保存；如果窗口的存储中仍有未发出的文字，则询问先发送、留在此设备还是删除（storage-and-sync.md，“Signing out”）。随后页面调用 `account.signOut`；外壳列出 `account.signOut.keep` 时附带 `keep`（apps.md §7.2）。副本中未发送的内容（server-spaces-offline.zh-CN.md §3.4）由页面在同一个问题中询问，并通过 `changes` 传给应用。之后才执行下列步骤。在这里退出登录会删除副本。这正是它与从别处退出登录的区别：后者把副本保留为只读。

引擎在先（`signOut` 调用；没有打开的账户时用 `forget`）：它可能拒绝，例如 `unsent`，这时一切保持原样，登录也不变。

1. 引擎删除该账户的副本。它会再请求一次令牌，用来告知服务器。
2. 用刷新令牌调用 `POST /oauth/revoke`。如果没有网络，下次启动时重试；在此之前令牌继续加密保存并标记为待撤销，不作他用。**没有密钥库的系统是例外**（§5.6）：令牌从不写入磁盘，因此在没有网络时退出登录、又在网络恢复前退出应用，应用就无法再告知服务器。使用者在此设备上仍已退出登录；该设备会留在“已登录的设备”中，直到在那里移除。
3. 在该分区中调用 `POST /api/logout`，结束窗口的会话。
4. 对该分区调用 `session.clearStorageData()`；`keep: true` 时只清除 Cookie、缓存和数据库（服务器最近的回答），localStorage 中的文字保留给同一使用者下次登录。应用在退出登录途中被结束时，下次启动时完成退出，但仅限于此后没有其他人登录的情况。
5. 删除 `account.json` 中该账户的条目，待撤销的（`revoking`）除外。

退出登录或更换使用者时，取消该位置未完成的下载，并将其从列表中移除。

### 12.7 登录结束后的未发送内容

登录从别处结束时，只存在于该账户存储中的文字仍留在那里，并且不会过期。“请重新登录”页面提供“查看未发送的内容”，它打开 `/app/unsent`：该页面在设备上，不需要会话，也不需要网络；“保存为文件…”生成 Markdown 的 zip 文件。重新登录之后，这些文字按平常的途径发送。只有删除数据（§6.4）才会删除它们。

## 13. 安全审查要点

1. **回调被截获。** PKCE S256 把授权码绑定到发起流程的应用，兑换时还需要这次登录的机密。本机其他用户可以访问环回地址，但仅凭偷到的授权码毫无用处。手机端使用已声明归属的 `https` 链接，从不使用 URL 方案。
2. **回调处的混淆攻击与 CSRF。** `state` 以常量时间比较，`iss` 必须等于固定源。`state` 错误不会结束流程（§12.2）。
3. **会话固定。** 未完成的会话只能与其应用自己持有的机密一起使用。浏览器会话不能调用 `finish`。
4. **开放重定向。** 浏览器途径只返回到 §4.3 的回调形式。外壳不跟随 `/api` 的任何重定向。
5. **冒充客户端。** 应用资源只给服务器自己的三个 ID 及其回调形式，不接受动态注册，也不接受外部元数据文档（§2.3）。服务器无法识别模仿应用的程序；验证码邮件和新设备邮件会写明是什么提出了请求（§4.2）。
6. **静态存储中的令牌被盗。** 只保存刷新令牌，且只通过系统凭据库保存。Linux 上没有明文回退。轮换加重复使用检测会在两份令牌都被使用后结束其授权（§5.2；这条规则需要最仔细的审查）。持有证明已预留（§5.6）。
7. **传输中的令牌被盗。** 只通过 TLS 连接固定源。令牌从不出现在地址、命令行参数、环境变量或日志中。引擎只通过带启动密钥的环回调用获得令牌，并且只保存在内存中。
8. **页面 JavaScript。** 它接触不到任何令牌：HttpOnly Cookie、不含机密的桥接调用、发送方检查（apps.md §7.3）。
9. **权限。** 服务器本身拒绝应用会话使用管理功能。应用令牌只能访问会话、设备和同步接口，在其他所有接口上被拒绝。两者都只能以成员身份进入空间（§5.3）。在普通接口内部检查管理员身份的处理函数，路由表发现不了；A3 的审查要专门查找。
10. **组织关卡。** 应用会话和应用令牌都使用浏览器会话自己的关卡 `GateOf`，凭证按租户记录。应用会话的任何部分都不能绕过组织的 `ssoOnly`、`passkeyRoles` 或其设置的会话时长。只限一个组织的登录所创建的授权打不开其他任何东西（§5.4），应急凭证绝不复制。
11. **撤销的影响范围。** 结束授权会立即使其访问令牌在进程内失效（其他进程 30 秒内），在同一事务中结束其会话，下一次刷新时得知原因。
12. **删除的完整性。** 只能由服务器通过 TLS 对该设备的刷新或 `finish` 的响应触发，未知令牌绝不触发。从不触及本地空间。只有最后一个有效令牌的持有者能确认。它只是一项要求：一直离线的设备会保留其数据。
13. **枚举。** 只有曾经有效的令牌的持有者才会得到 `petalbook_reason`。未知和格式错误的令牌只得到基本错误。
14. **滥用通知。** 新设备邮件是安全邮件，不受每小时额度限制。它受每日设备上限（10 台）约束，所以无法靠反复登录塞满某人的收件箱。已知设备重新登录只产生站内通知，不发邮件。
15. **Apple 事件。** 用 Apple 的公钥验证 JWS，检查 `aud` 和 `iss`，每个事件只处理一次；事件只能解除关联和退出登录，从不删除数据，也不让任何人登录。
16. **隐私。** 设备记录不保存 IP 地址和任何硬件标识。设备名称由本人决定。账户彻底删除时，名称和凭证立即抹去。记录的其余部分（平台、系统、应用版本、时间）只挂在一个不再指向任何人的 id 之下，最多保留 400 天，以便仍能要求设备删除数据，之后删除（§6.3、§10）。隐私声明和商店的数据表单必须写明这一点。

## 14. 测试

服务器，在 `internal/api`、`internal/oauth` 和 `internal/store` 中。所有涉及存储的测试都在 SQLite 和 PostgreSQL 上运行（`make test-postgres`，以及在两种数据库上的契约测试）：

- **模拟外壳的端到端测试**（`app_signin_flow_test.go`），由一个客户端扮演外壳和页面：
  - 发起登录，以请求头带上机密、用密码登录，调用 `finish`，再调用 `/api/app/session`，并读取 `GET /api/session`（`client: app`，设备已列出）；
  - 对浏览器途径，一个在 `127.0.0.1:0` 上的测试 HTTP 监听器扮演环回，另一个客户端扮演浏览器：它跟随 `/oauth/authorize` 到提供方再返回；外壳部分检查 `state` 和 `iss`，并用机密兑换授权码。

  变体：
  - 通行密钥（使用现有的 WebAuthn 测试辅助）；
  - 通过 `internal/auth/testidp` 的 OIDC 和 SAML；提供方出错；在最后一页取消；
  - 受限待办会话、变更后的条款、等待批准：`finish` 返回 `signin_unfinished`，该步骤完成之前不创建设备；
  - 已停用的账户：得不到设备；
  - 先填地址的登录页开启和关闭：由地址找到的单点登录、邮件验证码、用验证码注册、密码；
  - 通过组织的域名规则登录的个人账户：该组织可以打开，个人空间和账户设置不能；
  - 浏览器已登录另一个账户：其会话既不使用也不改变；
  - 已知设备：创建新授权，旧授权为 `replaced`；他人设备的 id：忽略；授权已过期的设备：新建记录、写入 `device_added`，旧记录被取代；
  - 为组织验证：加入凭证，授权保留。
- **未完成的会话与 `finish`**：其列表之外的每个接口都被拒绝；浏览器会话、没有机密、另一次登录的机密或过期的机密：拒绝；60 秒内重复调用得到相同响应，不创建第二台设备；机密不出现在任何日志中。
- **轮换与重复使用**：对应用授权，刷新会轮换；最近被替换的令牌在 60 秒内得到相同响应；同一令牌在 10 分钟和一次重启之后、其后继令牌从未被出示时，得到一对新令牌，此后先前的后继令牌会结束授权；更早的令牌结束授权、撤销设备（`reuse_detected`）、结束会话，并写入审计记录和通知。两个并发刷新只有一个成功（把 `refreshlock_test.go` 扩展到 `kind = 'app'`）。
- **权限范围**：
  - 应用令牌访问 `/api/spaces/…` → `403 token_scope`；
  - 应用令牌访问 `/mcp` → `401`；
  - MCP 令牌和 API 令牌访问 `/api/app/session` → 拒绝；
  - 应用会话访问每个 `/api/admin/*` 接口和“以他人身份查看” → `403 app_session_scope`。这是一个遍历 `Routes()` 的表驱动测试，新增的管理接口会自动被覆盖；
  - 不是空间成员的管理员，用应用会话和应用令牌访问每个空间接口 → `404`。
- **客户端限制**，针对 `/oauth/authorize`：动态注册的客户端和外部元数据文档请求 `app` 资源 → `invalid_target`，不重定向。第一方客户端使用非环回回调 → 拒绝。
- **窗口的会话**：
  - `Sec-Fetch-Site: cross-site` 或外部 `Origin` → `403`；
  - Cookie 的 `Max-Age` 上限为 24 小时；新会话本身不算新近验证的；
  - 多台设备各续期 60 天：所有浏览器会话都还在。
- **Ping**：返回所发送的值，不做任何查询；每个 `/api` 响应（包括错误）都带 `PetalBook-API: 1`。
- **设备**：
  - 列表、重命名、退出登录；
  - 退出登录并删除数据，会话不是新近验证时 → `reverify_required`；
  - §6.3 表中的每一行，及其原因和 `copies` 的值，在两种数据库上；
  - 要求删除之后的刷新 → `device_wipe`、`copies: remove` 和回执；再次发出同样的刷新 → 相同的回执；
  - 回执使用一次 → `done`；再次使用 → `200`；
  - 刷新响应丢失之后要求删除：之前的令牌得知并确认；更早的令牌得知，但得不到回执；
  - 第 1 天退出登录的设备，第 5 天要求“删除数据”；离开 80 天的设备；
  - 退出登录后重新登录：对旧记录的删除被拒绝，新设备不受影响；已在等待的删除在 `finish` 的响应中送达；
  - 未知令牌得不到 `copies`；
  - 20 台设备上限和每天 10 台上限；
  - 90 天清理；
  - 账户被彻底清除，其审计记录在 90 天后消失，并运行墓碑清理：第 150 天的刷新仍返回 `account_deleted`、`copies: remove` 和回执，回执可以确认；第 400 天之后，设备和授权消失，随后墓碑也消失；
  - 账户可恢复 365 天，到期后被彻底清除：第一天就已结束的设备仍会得知删除；
  - 全站管理员可以操作，组织管理员得到 `account_not_held`。
- **策略**：
  - 全站 `apps.access: refuse` → 发起登录时返回 `403 app_refused`，不签发授权；
  - 组织设为 refuse → 仅在该组织内返回 `403 app_refused`；
  - `apps.platforms` 不含 `desktop`；
  - 组织的 `apps.maxDays` 短于凭证年龄 → `tenant_sso_required` 或需要再次验证；
  - `sessions.maxDays` 明确设为 90、在全站值 365 之下明确设为 120，以及未改动（每天使用 91 天后仍可用，要求自己单点登录的组织除外）；
  - 被移出组织又重新加入的人得不到旧凭证；
  - 在窗口内完成的验证，续期之后仍在；
  - 提供方的 SAML 登出结束由它登录的设备，或去掉其凭证；
  - 设备创建后开启 `signin.ssoOnly` → 在该组织内被拒绝，关闭后恢复。
- **撤销**：用刷新令牌和访问令牌调用 `/oauth/revoke`；未知令牌 → `200`；会话在同一事务中结束。
- **Apple 事件**（切片 A8）：每种类型一个签名的 JWS 样例；签名错误；`aud` 错误；重复事件；未知类型只记录不处理。
- **基准测试**（效率优先）：应用令牌检查命中缓存，无查询；创建一个窗口会话只有一次插入。像 `db_explain_test.go` 那样，为新索引编写执行计划测试。

Core（Web），使用模拟桥接：

- 收到 401 时 `account.renew` 重试请求一次；
- 在外壳中隐藏管理功能，并显示“管理功能在网页上”页面；
- “设备”一节（列表、当前设备、重命名、退出登录、删除对话框（未同步数量为未知、零、三，以及过时的数量）、再次验证；已被取代的行没有删除操作），在 375 px 和 768 px 下检查；
- 应用中的登录页：每一步、单点登录步骤在可选和要求两种情况下的样子（§4.4）、过渡及其两个时间限制、减弱动态效果、取消、超时；每个启动提供方的地方都调用 `signin.external`；不加载其他公司的人机验证；
- `firstView` 的表驱动测试（apps.md §6.8），以及没有会话时的 `/app/unsent`；
- `app_refused`、`signin_unfinished` 和 `client_too_old` 的两种语言文案。

PetalBook-Desktop（DS2、B1），TypeScript：

- 环回监听：错误的 `state` 继续监听，错误的 `iss`，`Host` 检查，10 分钟超时，其他路径返回 `404`，响应头；
- 两个调用方与引擎同时请求时的单飞刷新；
- `account.json` 先写入后使用；
- 传送请求的部分不跟随重定向：使用一个重定向到别处的提供方（apps.md §6.9）；
- 停止服务器、输入文字、退出登录：未经回答不丢失任何内容；
- `basic_text` 回退时不写入；
- 账户的引擎（§12.5）：`token` 和 `changed` 两种行，以及 `token`、`notNow`、`ended` 三种回答；按每种选择退出登录，以及在发送途中取消退出登录。

针对真实服务器和真实浏览器的端到端运行，作为每个系统的书面检查清单写入 DS2 和 B1 的报告，与桌面 S1 的强制终止测试相同。

## 15. 里程碑、拉取请求与并行工作

离线副本的切片（C1、W1、W2、E2b、E2c、S1、S2、X1）见 [server-spaces-offline.zh-CN.md §9](server-spaces-offline.zh-CN.md#9-切片与拉取请求)。这里只在互相等待时提到它们。

| 切片 | 位置 | 内容 | 等待 |
|---|---|---|---|
| **D1** | Core | 本设计、server-spaces-offline.zh-CN.md 和 apps.md，一起修订 | |
| **F1** | Desktop | apps.md §6.7 | 标题栏的工作 |
| **A1** | Core | 契约：api.md 中的 §9、类型和模拟；apps.md §7.2 的桥接调用；ping 及其响应头；应用对每种拒绝的处理 | D1、内容审核、丢失输入的修复 |
| **V1** | Core（Web） | apps.md §6.8 的各页面（登录后第一个页面的开关只画出来）、`firstView`、作为文件的文案与外观、启动提供方的唯一函数、`/app/unsent`。浏览器同样适用：第一步没有单点登录按钮，`/login/sso` 转到 `/login`，§4.4 的单点登录步骤 | D1、内容审核、标题栏的工作；A1 之后做最终检查 |
| **N1** | Core（Web） | apps.md §9.6 的连接规则（含“离线使用”）、时间限制、故意出错的服务器；浏览器也使用 | 丢失输入的修复；ping 等待 A1 |
| | Core | **发布一个 Core 版本** | A1、V1、N1 |
| **A2** | Server | 应用授权：三个客户端、关联参数和文件（§2.1）、发起登录、未完成的会话、`finish`、刷新、撤销、只限一个组织的授权、结束设备的共用函数，以及 §10 的全部内容（A8 所需的除外）。MCP 关闭时也能工作 | A1、服务器的内容审核 |
| **DS2** | Desktop | §12，浏览器途径除外 | F1、上述 Core 版本；针对模拟服务器构建 |
| **A3** | Server | 应用令牌与窗口的会话（`POST /api/app/session`）：一个认证器、没有管理功能、只能以成员身份进入空间、应用使用 `GateOf`、明确设置的 `sessions.*`、会话分开计数 | A2 |
| **B1** | Server，然后 Core 和 Desktop | 浏览器途径：登录与验证（§4.3 至 §4.6） | A3、DS2 |
| **U1** | Core、Desktop；B1 之后有一个服务器接口 | 已签名的界面更新（apps.md §10） | DS2 |
| **DS3** | Desktop | apps.md §6.7 | DS2 |
| **A4** | Server | 结束设备：§6.3 的每种触发、接口、回执、通知和邮件、SAML 登出、定时清理。只针对整台设备；单个空间的删除随 S1 到来 | B1 的服务器部分 |
| **A6b** | Core（Web） | 设备、浏览器会话、`apps.*` 设置 | B1 的服务器部分；与 A4 并行 |
| **SN1** | Core | 先显示，再更新（apps.md §9.5） | N1、C1 |
| **DS4** | Desktop、Core | apps.md §6.7 | S2、E2b、E2c、N1、W1、DS3 |
| **A7** | 两者 | 针对真实服务器的完整流程、录制的响应结构、测量、演示 | 以上全部，以及 X1 |
| **LK1** | 全部 | 在应用中关联提供方和仓库（§4.3） | DS4 |
| **A8** | 全部 | 应用商店准备：启用 Apple 及其原生面板、中转邮箱、事件与撤销、`undeliverable`、公开的删除页面 | A7；首次应用商店提交之前需要，桌面测试版不需要 |

原来的 A5 和 A6a 并入 V1 和 B1。iOS 可以立即开始做它的方案处理器（apps.md §6.9），并从 Core 版本取得 V1 的页面。它在 A3 之后加入登录，单点登录和第三方提供方随 B1 加入，并在首个商店版本之前完成 U1 中自己的部分。用一个旧的应用版本做测试，从第 1 版开始（apps.md §10）。

每个切片合并前都要审查。状态测试在 SQLite 和 PostgreSQL 上都要运行。

### 15.1 与离线副本和待办提醒并行

- **登录排在离线副本的服务器部分之前。** 单个空间的删除随 S1 到来；在那之前从不发送 `remove`。
- **同一时间只有一个切片修改服务器的 schema**、路由、设置注册表和类型：A2、A3、B1、A4、S1、S2、LK1、A8。
- **其他依次进行的工作：** Core 的契约 A1、C1；Core 的 Web V1、N1、B1、A6b、W1、SN1、W2；桌面 F1、DS2、B1、U1、DS3、DS4。
- **演示环境的数据**在 A2 之后重建，在 S1 和 S2 之后再次重建。
- **本工作等待的拉取请求已经合并**：先填地址的登录和删除自己的账户（Core #206、Server #331），以及待办提醒（Core #207、Server #333）。
- **两个仓库互相比对的列表**（注册表、错误码及其文案）在一个小的 Core 改动中修改，与每个服务器切片配对，在它之前合并。
- **手机推送。** 提醒功能预留了它，本设计为此预留 `app_devices.push_token`，所以提醒的推送设计不需要自己的设备表。

## 16. 所有者的回答

2026-12-21 的回答：

1. **“退出登录并删除数据”也删除该设备上未同步的更改。** 先显示数量。丢失或被盗的设备不可信任，无法让它发送最后的更改，所以退出登录之后服务器不能接收它们。普通的“退出登录”是单独的操作，会把数据留在设备上（§6.2）。
2. **应用保持登录，直到 90 天未使用**，没有固定期限。全站和组织只能缩短（§7）。在后台运行并同步的应用算作正在使用。
3. **删除自己的账户**在 7 天后生效，本人也可以选择立即生效；7 天内重新登录即取消。它就是这样实现的（§8.1.2）。
4. **要求自己单点登录的组织，默认每 90 天在应用中再次要求该单点登录**，组织可以设得更短。在公司身份提供方被停用的人，会在这段时间内失去该组织的空间，即使没有人在这里移除他。只有该组织要求验证，应用仍保持登录（§7.3）。
5. **应用在自己的窗口内登录。** 只有第三方提供方或组织的单点登录才打开浏览器，之前有一个写明目的地的短暂过渡（§4）。
