# 举报、屏蔽与内容过滤

[English](moderation.md) | 简体中文

所有者于 2026-12-21 决定：用户可以举报内容、屏蔽他人，内容公开之前要经过检查。两家应用商店都要求这些功能。它们在待办功能（Core #205、Server #330）之后开发。本文是设计。每个切片开发时，其契约写入 `docs/api.md`，此后以该文件为准。切片 1 和 2 的契约（「Reports and content rules」一节）与切片 3 的契约（「Blocking, and invitations to a space」一节）已在其中，第 16 至 19 节列出过程中的改动。

`internal/` 和 `cmd/` 下的路径属于服务端仓库；`web/`、`engine/`、`client/` 和 `docs/` 属于本仓库。

## 1. 概要

- **举报**。能看到他人内容的人都可以举报：公开页面或其发布者、共享空间中的页面、共享空间本身、用户。举报会保留一份举报人当时所见内容的副本。组织内的举报由组织管理员处理；公开页面、个人主场以及发送给站点的举报只由站点管理员处理。空间所有者不会收到举报。
- **屏蔽**。陌生人只会在个人主场相遇。在那里，被屏蔽的人找不到屏蔽者，也不能邀请其加入空间。在组织内，屏蔽只消除通知，不改变谁与谁共事。
- **首次接触**。在个人主场，被加入空间改为收到邀请，由本人接受（第 6.5 节）。
- **过滤**。只有当文字将要公开，或成为他人可见的名称时才检查。私人笔记和共享空间的页面从不检查。检查使用本服务器上的一份简短词表，不向外发送任何内容。
- **条款与联系方式**。同意条款的功能已经存在；联系方式和内容规则尚不存在，需要新增。

代码中的两个事实决定了本设计：**目前没有评论，也没有提及（@）功能**；**在个人主场，陌生人可以直接把任何人加入空间，立即生效，无需对方同意**。

「个人主场」指默认租户，其中是不属于任何组织的用户，以及站点管理员。

## 2. 应用商店的要求

以下内容查阅于 2026-12-21：Apple 的 [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)（最后更新于 2026 年 10 月 16 日）和 Google 的 [User Generated Content 政策](https://support.google.com/googleplay/android-developer/answer/9876937)。表中为我们的转述。

| 要求 | 来源 | 本文对应 |
|---|---|---|
| 在发布之前过滤不良内容的方法 | Apple 1.2 | 第 7 节 |
| 举报内容，并及时答复 | Apple 1.2、Google | 第 5 节 |
| 举报用户 | Google（公开内容，以及公司等封闭社群） | 第 5 节 |
| 屏蔽用户 | Apple 1.2；Google 对公开内容和一对一接触有此要求，并说明后者包括标记和提及 | 第 6 节 |
| 公布联系方式 | Apple 1.2 和 1.5 | 第 8 节 |
| 创建或上传内容之前先接受条款，条款须定义并禁止不良内容 | Google | 第 8 节 |
| 持续审核，并对违规者采取措施 | Google | 第 5.6 节 |
| 在应用内删除账号 | Apple 5.1.1(v) | 已有 |

原文没有说明之处，以及本文的理解：

- **怎样算「及时」**。Apple 在该条中没有给出数字。我们显示自己的目标时间，由设置决定，默认 72 小时（第 15 节第 1 项）。
- **什么算「发布」**。两份文件都没有说明私人笔记、或共享给选定对象的文档是否必须过滤。我们把「发布」理解为*公开，或展示给没有选择查看它的人*。对共享空间而言，这一理解依赖第 6.5 节的邀请：没有邀请，陌生人的页面就会到达没有作出任何选择的人。审核人员的理解仍可能更宽（第 15 节第 2 项）。
- **屏蔽必须做到什么**。Apple 的原文是「the ability to block abusive users from the service」，也可以理解为由运营者将滥用者移出服务。两者我们都提供：`disable_account`，以及用户之间的屏蔽。
- **公开页面上的屏蔽：未满足**。Google 要求提供公开内容的应用能够举报内容和用户，并能屏蔽用户。读者可以举报公开页面及其发布者，但不能在那里屏蔽发布者。公开页面不显示发布者是谁，在那里屏蔽会泄露其身份：屏蔽者可以逐个尝试用户名，直到某个因已屏蔽而被拒绝。这种屏蔽也隐藏不了任何内容，因为未登录也能阅读该页面，而应用不会列出他人的公开页面。在应用显示用户姓名的所有地方，都可以屏蔽该用户（第 15 节第 2 项）。
- **过滤必须用什么方法**。没有指定词表、服务或准确率。
- **未登录的访客是否必须能举报**。商店讨论的是应用的用户。我们把访客包括在内，因为公开页面会到达他们，也因为欧盟法律要求托管服务接受任何人的通知（[DSA 第 16 条](https://www.eu-digital-services-act.com/Digital_Services_Act_Article_16.html)）。该法律是否以及如何适用于官方服务器，应由律师判断；本设计只确保日后不难遵守。
- **儿童安全标准**。Google 的[另一项政策](https://support.google.com/googleplay/android-developer/answer/14747720)适用于列为社交或约会类、以及匿名或随机聊天的应用。笔记应用不在其中，因此 Play 的类别很重要：选择「效率」（Productivity）。

## 3. 一个人的内容在哪里到达他人

依据两个仓库 2026-12-21 的 `main`。

| 途径 | 目前什么内容到达谁 | 举报 | 屏蔽 | 过滤 |
|---|---|---|---|---|
| **公开页面**（`internal/pubsite`、`engine/publish`）：`/p/{space}/{page}` | 标题、正文、封面、列出的属性和附件，到达任何人。默认关闭 | 页面或其发布者 | 无（第 2 节） | 是 |
| **GitHub Pages** | 相同的页面，推送到所有者的仓库 | 向 GitHub 举报。在此下线也会移除我们推送的文件 | 无 | 是，同一检查 |
| **共享空间** | 页面、文件、历史和编辑者姓名，到达成员。成员来自空间所属的组织，或个人主场 | 成员可以 | 第 6 节 | 否 |
| **被加入空间**（`POST …/members`、`…/members/batch`） | 立即生效。对方收到 `invite` 通知，内含空间名称和添加者姓名 | 空间或用户 | 个人主场中有效；其他地方只消除通知 | 空间名称 |
| **群组被加入空间**（`POST …/groups`） | 群组中的所有人，立即生效。个人主场的群组由站点管理员创建 | 空间 | 无（第 6.3 节） | – |
| **搜索用户**（`GET /api/people`，以及成员对话框使用的 `GET /api/spaces/{space}/people`） | 所在组织所有人的 ID、用户名和姓名。在个人主场则是其中的**所有人**，输入两个字符即可 | 用户 | 个人主场中有效 | 名称 |
| **名称** | 成员列表、历史、搜索、通知 | 用户 | – | 是 |
| **头像** | `GET /api/avatars/users/{id}` 向同一组织的人提供。网页应用只在站点管理后台显示他人的头像，成员列表显示首字母 | 用户 | – | 否（图片见 7.4） |
| **封面** | 封面是页面的图片，随页面到达 | 随页面 | – | 否 |
| **通知与邮件** | 只有事实。其中他人写的文字只有名称，以及管理员写的原因和答复 | 通过其所指对象 | 通过其起因 | 名称 |
| **组织邀请** | 包含站点主机名和链接的邮件，没有邀请者写的文字。加入需要本人操作 | 不需要 | 不需要：忽略即可 | – |
| **组织**（名称、标志） | 成员和受邀者 | 通过联系方式 | 退出组织 | 名称 |
| **搜索** | 只包括本来就能阅读的空间 | 页面 | – | – |
| **导出** | 只包括导出者能阅读的内容 | – | – | – |
| **MCP 与 API 令牌** | 读写令牌所有者可用的空间。不能添加成员、搜索用户或公开页面 | – | – | 公开时 |
| **中转站** | 只到达本人的设备 | 无可举报 | – | 否 |
| **欢迎页、每日文字** | 由管理员选定，或来自其配置的来源 | 反馈 | – | 否 |
| **反馈** | 只到达管理员 | – | – | 否 |
| **评论** | **不存在** | 第 6.4 节 | | |
| **提及** | **不存在**。只预留了通知类型 `mention`，没有任何代码产生它 | 第 6.4 节 | | |

## 4. 同类产品的做法

以下是依据，不是照搬的样板。

- **Google Drive**（[屏蔽](https://support.google.com/drive/answer/10613533)）：屏蔽后双方不能再共享，也不能访问对方的文件。不能屏蔽自己工作或学校域内的人。后一点支持我们对组织的规则；前一点不适合我们：共享空间是共同的工作，切断它会让人失去自己写的页面。
- **GitHub**（[屏蔽](https://docs.github.com/en/communities/maintaining-your-safety-on-github/blocking-a-user-from-your-personal-account)）：被屏蔽的人不会收到通知，已有内容保留，在共同场所仍能看到其活动。我们采用同样的做法。
- **Notion**（[举报](https://www.notion.com/help/report-inappropriate-content)）：公开页面的任何访客都可以从页面菜单举报，选择原因并填写说明。其帮助页面没有说明举报人会得到什么答复；我们会说明。

## 5. 举报

### 5.1 举报什么，由谁举报

| `kind` | 谁可以举报 | 保留的副本 |
|---|---|---|
| `public_page` | 从页脚打开 `/report` 的任何人；未登录的访客需要验证码 | 与对外提供的页面完全一致 |
| `publisher` | 已登录用户，入口相同 | 网站的公开标题和地址，以及空间的所有者。不向举报人显示页面上没有的姓名 |
| `page` | 当前能阅读该页面的已登录用户 | 最后保存的标题和正文，不含草稿 |
| `space` | 成员 | 名称、图标、所有者 |
| `person` | 持有此人 ID 的已登录用户。ID 无法猜测，应用只在显示姓名的地方提供：成员列表、搜索、邀请 | 姓名、用户名、头像 |

- 附件、封面或旧版本按其所属页面举报，在说明中写明位置。
- 不能举报自己（`400 invalid`）。
- 管理员查看空间时、以他人身份查看时、API 令牌和 MCP 客户端都不能举报。
- `category` 为 `spam`、`harassment`、`hate`、`sexual`、`child_safety`、`violence`、`privacy`、`copyright`、`other` 之一。选择 `other` 必须填写说明。

### 5.2 由谁处理

| 举报对象 | 处理者 |
|---|---|
| 组织内的页面、空间或用户 | 该组织的管理员，除非举报人选择站点管理员 |
| 个人主场的页面、空间或用户，或其他组织的用户 | 站点管理员 |
| 任何空间的公开页面或其发布者 | 仅站点管理员 |
| `child_safety`，无论位于何处 | 始终为站点管理员：运营者负有组织无法代为承担的法律责任 |

- **空间所有者不会收到举报**。所有者往往就是作者，告知他们等于指出举报人。所有者本来就可以删除页面和移除成员；当其空间被采取措施时，他们会收到通知。
- **举报人可以选择站点**而不是组织，与反馈相同，因为问题可能出在组织管理员身上。站点只能看到举报人选择发送的副本，看不到该组织的其他内容。
- **任何人都不处理与自己有关的举报**。举报对被举报人和被举报空间的所有所有者隐藏：列表、详情、副本、关闭操作和通知都不可见。这在读取时判断，因此之后更换所有者也会生效。组织中没有人可以处理时，举报立即或在下一次每日清理时转给站点。唯一的例外是站点只有一名管理员：此时没有其他人。仅为空间普通成员的管理员仍可处理；若排除他们，小型组织将无人可处理，而举报人可以选择站点。
- **公开页面由站点负责**。组织看不到这些举报，因此其管理员不会得知是谁举报，也无法通过下线页面、关闭举报、再重新公开来掩盖举报。组织通过发给所有者的通知和自己的审计日志得知所采取的措施，下线操作目前已记录在其中。组织成员可以把同一页面作为 `page` 向组织举报。
- **站点采取的措施只能由站点解除**。下线和停用空间都记录由站点还是组织执行。目前组织管理员可以解除任何一种；对于站点执行的，将返回 `409 site_decision`。持有站点范围权限的人执行的操作视为站点的操作。组织的下线或停用不会覆盖站点的。

### 5.3 副本

页面可能在举报之后立即被修改或删除，而处理者通常无权阅读该空间，因此服务器在举报时保留副本。**处理举报从不打开空间**。由此保持「站点管理员不阅读个人空间」的规则：个人空间没有其他成员，只有其公开页面能被举报，副本也就是所有人已经能看到的内容。

- **公开页面：保存渲染结果，而不是源文件**。Markdown 源文件包含的内容多于公开页面，例如它链接到的私有页面的标题和路径。副本就是正在对外提供的 HTML 文件。
- **共享空间的页面：保存 Markdown**，最多 1 MiB，以纯文本显示。对话框会说明将发送副本。
- **图片**：页面中的前 10 张位图，合计 20 MiB，在副本旁以图库显示。其他文件和超出限制的图片列出名称和大小，并注明未保留；其他网站上的图片以纯文本列出地址。
- **作者**。最后编辑者的姓名以文字保存，并注明「来自页面历史，未经核实」。Git 历史只有姓名而没有账号，任何从远程仓库推送的人都可以随意设置，而最后编辑者可能只是改了一个错字。因此页面举报不指认任何人。
- **多个版本**。对同一版本的举报共用一份副本；页面更改后的举报再增加一份。已登录和未登录的举报各有 3 份的空间：第一份始终保留，存满后最新一份替换其前一份。任何一方都不能挤掉另一方的证据。
- **清理**。保存之前替换无效的 UTF-8 和 NUL，因为 PostgreSQL 不接受它们，而来自远程仓库的页面可能包含。
- **文件**存放在 `DATA/reports/`，权限 0600，使用服务器自己的文件名。总量超过 2 GiB 后，新副本只保留文字并注明。
- **阅读副本**会写入审计日志（`report_viewed`，每人每个举报每小时一条）。HTML 附带 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'`，因此不运行任何脚本，也不加载任何内容，包括图片。图库在点击「显示图片」之前保持隐藏。

如果管理员需要了解更多，使用现有的、受审计的空间查看功能，其权限和原因要求不变。

### 5.4 每个对象一个举报，防止泛滥

发送给同一处理者、针对同一对象的举报合并为**一个待处理举报**：每次增加一条记录（谁、类别、说明），列表显示数量。

- 每个已登录用户一条记录，始终保存；再次提交会替换其说明。保留前 50 条的说明文字。未登录的举报另有 20 条的空间，此后只增加数量。
- **以「不采取措施」关闭之后**，对同一版本、同一类别的举报，如果来自未登录访客或曾经举报过的人，只计入已关闭的举报，不会新开，并告知其已处理。新版本、其他类别或另一名已登录用户的举报会新开。
- **已登录**：每人 24 小时内 20 次。
- **未登录**：每次都需要验证码（默认为内置图片验证码，不向外发送内容），每个地址每小时 5 次（一个 IPv6 /64 视为一个地址），整个服务器每小时新开 100 个举报，并入待处理举报的不计入。超过最后一项限制时，向访客显示联系方式；已登录用户的举报不受影响。
- 只有设置了 `legal.contact`，未登录举报才可用，使访客始终有其他途径。`moderation.publicReports` 可以将其关闭；此时 `/report` 显示联系方式和登录入口。

### 5.5 告知各方的内容

| | 时间 | 内容 |
|---|---|---|
| **举报人** | 提交时 | 已收到、谁会看到、目标时间 |
| | 关闭时 | 通知 `report_closed`：已采取措施或未采取措施。不说明是哪项措施，也不说明针对谁 |
| | 未登录 | 在页面上告知已收到。不询问邮箱，也不发送邮件；需要答复的人可以登录，或通过联系方式反映 |
| **处理者** | 新举报 | 通知 `report_received` 和邮件，每人每小时最多一条，附数量。`child_safety` 立即发送 |
| **被举报人** | 收到举报 | 不告知 |
| | 未采取措施而关闭 | 不告知 |
| | 采取措施 | 通知 `moderation_notice`，并向已验证的邮箱发送邮件：采取了什么措施、类别、管理员的说明，以及向何处提出异议。关于页面或空间的发给空间所有者，关于用户的发给本人 |

被举报人永远不会得知是谁举报，也不会得知有多少人举报。处理者**可以**看到已登录举报人的姓名，对话框会说明这一点。其他管理员会阅读审计日志，为避免由此泄露，`report_received` 不记录举报人的姓名和地址。由站点处理的举报，其审计记录属于站点，不属于组织。

**提出异议**。通知中写明 `legal.contact`；没有设置时，写明使用「反馈」。已关闭的举报可以标记为**已撤销**：处理者先用相应的功能解除措施，再作标记；当事人会收到通知，该举报不再计入其记录。

### 5.6 处理者可以做什么

关闭举报时提交一组措施（「不采取措施」为空）和一段说明。每项措施仍需要其现有的权限，因此处理举报不会让任何人获得对空间或账号的新权力。可以用相同的措施和说明一次关闭最多 50 个举报，以应对有 200 个页面的垃圾信息发布者。

| 措施 | 适用于 | 另需权限 | 是否已有 |
|---|---|---|---|
| `warn` | 全部 | – | 新增：只发送说明 |
| `unpublish_page` | `public_page` | `tenant.spaces.manage` | 新增：下线一个页面，直到解除 |
| `unpublish_space` | `public_page`、`publisher`、`space` | `tenant.spaces.manage` | 已有，即现在的下线功能 |
| `disable_space` | 与共享空间有关的全部举报 | `tenant.spaces.manage` | 已有 |
| `suspend_member` | 用户，在组织内 | `tenant.users.manage` | 已有 |
| `clear_profile` | 用户，由站点执行 | 站点范围的 `tenant.users.manage`，并重新验证身份 | 新增：移除头像，用户名和姓名改为自动生成的中性名称。通知会说明如何登录 |
| `disable_account` | 用户，由站点执行 | 同上 | 已有 |

- **针对用户的措施必须指明用户**。`person` 举报已经指明。对于其他举报，由处理者在关闭时选择账号，空间的所有者和成员排在最前。只有这样，该举报才计为关于此人的举报。
- **不会通过举报停用个人空间**。那会因为一个公开页面使本人无法打开自己的私人笔记；两种下线已经能移除他人可见的全部内容。
- **组织从不处置账号**，只暂停成员资格。
- 执行 `clear_profile` 之后，本人可以重新设置名称。再次违规时使用 `disable_account`；不保存禁用名称的列表。
- **目前停用账号不会下线其公开页面**，因为页面属于空间。因此对话框会在旁边提供「下线此空间的公开页面」，对公开页面的举报默认勾选。
- **没有针对共享空间中单个页面的措施**。若要隐藏一个页面，空间的每个读取途径都必须知道：搜索、链接、历史、导出、Git 和 MCP。管理员可以警告所有者；若所有者不处理，则接管空间（与现在相同，需要填写原因并写入审计日志），删除该页面后交还；或者停用空间。
- 先执行措施，且可以安全地重复执行；之后关闭举报。任何一项失败时，举报保持待处理，并说明是哪一项。

需要 `unpublish_page`，是因为现有的下线功能针对整个空间，不应为一个页面下线整本手册。与现有功能一样，它与页面的记录分开保存，因此重新公开页面不会解除下线。该调用在返回之前移除页面文件、首页和站点地图，与取消公开页面时相同。

### 5.7 保留时间

- 待处理的举报一直保留到关闭。超过 `moderation.respondHours` 的标为已超时。
- 已关闭的举报、记录和副本在 `moderation.keepDays`（默认 180 天）之后删除。审计记录遵循审计日志自身的规则。
- **保留**：处理者可以保留一个举报，在解除之前不会删除。用于法律或主管机关要求保存的情况。
- 彻底删除举报人的账号时，从其记录中移除姓名、地址和 ID，举报保留。彻底删除被举报人的账号时，副本保留到期满，隐私政策应说明这一点。
- 删除组织时，删除由其处理的举报；合并组织时，举报随之转移。如果双方对同一对象都有待处理的举报，先把记录和副本并入较早的一个。从组织转给站点的举报以同样方式合并。

## 6. 屏蔽用户

### 6.1 在个人主场

A 屏蔽 B 之后：

| | |
|---|---|
| B 搜索用户，两种搜索均包括 | 找不到 A，按 `@用户名` 查找也一样 |
| B 按用户名邀请 A 加入空间，单个或批量 | `404 user_not_found` / `not_found`：与名称不存在时的答复相同。如果 A 已是成员，则与其他人一样答复已是成员 |
| B 邀请 A 的某个邮箱地址加入空间 | 答复和待接受记录与任何地址相同，但不发邮件和通知，A 看不到也无法接受 |
| B 向 A 发出的未答复邀请 | 按用户名发出的移除。按邮箱地址发出的保留在 B 的列表中（一旦消失就会说明地址属于谁），但不向 A 显示 |
| B 从某个空间向 A 分享页面，而 A 不是该组织的有效成员 | 按 ID 或用户名时与名称不存在的答复相同；按邮箱地址时答复和待接受记录照常，但不发邮件和通知，A 看不到也无法接受 |
| A 邀请 B | 按用户名时 `409 blocked_person`：「你已屏蔽此用户，请先取消屏蔽。」按邮箱地址时照常邀请 B，不作任何说明 |
| 双方已共同使用的空间 | 不会自动改变。屏蔽后向 A 列出其中属于个人主场的空间，并提供「退出」，在 A 有权限时提供「移出空间」；同时列出 B 按姓名分享给 A 的页面，并提供「移除」 |
| B 在共享空间中的页面 | 仍然可见：共享空间是一个整体，隐藏部分内容会造成误解 |
| B 的公开页面 | 仍然可见：未登录也能阅读（第 2 节） |
| 是否告知 B | 否。B 可以从上述答复中推测，没有产品能避免这一点 |

检查是写入邀请语句的一部分，因此同一时刻进行的屏蔽不会遗漏。批量添加在解析名称时，还会用一次查询检查整批，并且在判断重复、填入 ID、用户名和姓名之前进行。否则试运行会答复 `ok`，或者某一行带有一个据称不存在的人的姓名。如果写入语句发现了刚刚进行的屏蔽，这些字段也会清空。

它只约束 B 以个人身份进行的操作：站点管理员通过管理后台进行的操作不受其阻止。

**屏蔽的入口**：成员行菜单（对每名成员都有，与自己的角色无关）；`invite` 通知；举报用户之后的确认界面；页面邀请和 `page_shared` 通知；设置中的「屏蔽用户」，输入完整用户名（`@用户名`）。不能按邮箱地址屏蔽：屏蔽必须显示对象是谁，也就会说明地址属于谁（第 15 节第 4 项）。与举报相同，持有对方的 ID 即可，因此已经离开空间的人仍然可以屏蔽。

### 6.2 在组织内

谁在组织的空间中工作由组织决定，屏蔽不能让一名成员把另一名成员排除在外。因此在组织内，B 仍然可以找到 A、将 A 加入空间、编辑相同的页面。以上适用于 A 是该空间所属组织的有效成员时；如果 B 是把 A 当作组织外部人员接触，例如从 A 不在其中的组织分享页面，屏蔽按 6.1 完全生效。组织内屏蔽的作用是免打扰：A 不会收到由 B 引起的通知（`invite` 和 `page_shared`，即由个人操作引起的两种），但空间仍会出现在 A 的列表中。对话框会说明这一点，并同时提供「举报」。屏蔽属于账号，因此如果双方日后都在个人主场，其余作用随之生效。

### 6.3 限制

- 最多屏蔽 1,000 人。屏蔽属于账号，不是设置项。
- **屏蔽是私密的**。不写入审计日志，管理员也无法列出。本人的账号数据导出中包含屏蔽列表。
- 第三人仍然可以让双方进入同一个空间，A 可以拒绝或退出。
- **群组**。B 可以添加 A 所在的群组，而 A 无法退出只通过群组到达的空间。个人主场的群组由站点管理员创建，管理员可以将 A 移出；A 可以举报该空间。接受这一限制：向陌生人开放的服务器不应在个人主场创建群组。
- 新账号视为新的人，应对方式是举报。

### 6.4 开发评论和提及时

Google 要求在可以标记或提及他人的地方提供屏蔽，因此这两项功能必须同时具备以下规则：

- `comment` 成为一种举报 `kind`，副本为该评论及其页面。
- 被屏蔽者的提及或回复不产生通知和邮件，在组织内也是如此。
- 其评论仅对屏蔽者折叠，并提供「显示」。
- 在个人主场，不能提及屏蔽者。

所有这些都通过同一个函数 `store.Blocks(ctx, q, by, person)` 判断。

### 6.5 个人主场中的首次接触

目前，在开放注册的服务器上，任何人注册后输入两个字母就能列出其中的账号，并把任何人加入空间。屏蔽只能在第一次骚扰之后起作用。以下两项改动已由所有者于 2026-12-21 决定，组织保持现状。

**加入改为邀请**。在个人主场的空间中，添加一个人会写入一条邀请，对方接受之后才成为成员。在此之前，对方只能看到空间名称、角色和邀请者，看不到任何页面。通知提供「接受」「拒绝」「屏蔽」和「举报」。邀请者在成员列表中看到「已邀请」，并可以撤回。接受时使用现有的 `AddMember` 及其检查。同一个人在同一空间只有一条待接受的邀请，一个空间最多 1,000 条，按用户名邀请不发送邮件。管理员通过管理后台添加仍然立即生效。

**按邮箱地址邀请时不查找持有者**。输入完整邮箱地址的人只会得到同一个答复「已邀请」，无论该地址是否已有账号。邀请发给地址本身，与页面分享相同：答复之前不查找持有者，之后查到的任何情况（账号、屏蔽、成员身份）都不会告知邀请者。该地址会收到邮件；证明自己持有该地址的人可以看到邀请，注册之后也可以。邮件中除邀请者的姓名外没有其撰写的内容，一个地址每天只会收到少量邀请邮件，并且可以全部拒收。理由见第 19 节。

**搜索用户显示更少的人**。设置 `people.homeSearch`：

- `all`：所有人，与现在相同。
- `known`：自己是直接成员的空间中的直接成员（不包括通过群组进入的人，否则又能列出整个服务器），以及输入**完整**用户名（写作 `@用户名`）时的对应用户。默认值。

无论哪个值，输入完整邮箱地址都找不到任何人，但可以邀请该地址。

查找或添加不认识的人，以及邀请邮箱地址，会计入每人每小时的额度，即页面分享的额度（`sharing.newPeoplePerHour`）：否则可以用词典逐一试出 `known` 下的账号。

这项设置和屏蔽都放在两种搜索共用的函数（`searchPeople`）中，在范围为个人主场时生效。为管理群组或通过管理后台管理空间而进行的搜索不受限制；站点管理员在自己的空间中与其他人相同。

## 7. 过滤

### 7.1 检查什么，何时检查

| 文字 | 检查时间 | 匹配时 |
|---|---|---|
| 页面的标题、正文、列出的属性和地址 | 公开页面时 | `422 content_refused`，页面保持私有 |
| 已经公开的页面 | 保存或推送后渲染新版本时 | 保存成功。新版本**不对外提供**（`404`），所有者收到 `publishing_withheld` |
| 空间的公开标题和地址 | 保存时 | `422` |
| 用户的姓名和用户名 | 本人设置或更改时 | `422` |
| 组织的名称和地址；共享空间的名称 | 创建或更改时 | `422` |

**从不检查**：私人笔记、个人空间、共享空间的页面、草稿、附件、中转站、反馈和举报。保存页面从不等待过滤，也不会因过滤而失败。

**一个版本一个结论**。除文字更改外，页面还会因其他原因重新渲染：所链接页面的地址变化、设置更改、服务器更新。因此结论与页面版本和所显示的属性列表一起保存，两者不变时一直沿用。重新公开页面时总会检查。`publishing_withheld` 只在页面停止对外提供时发送，之后仍未通过的版本不再重复发送。

未通过检查的页面返回 `404`，而不是显示上一个版本，因为新版本可能移除了隐私内容；服务器目前对变得过大的页面也是这样处理。

来自单点登录、SCIM 或管理员的名称不会被拒绝，否则会使人无法登录。未更改的名称不重复检查。

### 7.2 词表

- 服务器自带**一份简短的词表**，包含中文和英文（`internal/moderation/words/`）：侮辱性称谓、儿童性侵害和露骨的性招揽，且只收录没有正当用法的词。每种语言约 100 至 300 条，每条都由通晓该语言的人审核。
- **不附带大型公开词表**。最知名的一份（[LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words)，CC BY 4.0）是为避免某些词出现在搜索建议中而制作的，并自称条目带有主观性。用它来拒绝文字，会误伤医学、法律和文学页面。
- 管理员在 `moderation.words` 中添加词：`refuse`（拒绝）、`flag`（公开，同时新开举报供人工查看）和 `allow`（从不匹配）。组织的 `refuse` 和 `flag` 与站点的合并。**只有站点有 `allow`**：在允许用户创建组织的服务器上，发布者就是组织管理员，否则可以逐词关闭内置词表。
- **匹配方式**：Unicode NFKC、小写、去除零宽字符。拉丁字母条目匹配整词，因此「Scunthorpe」和「Essex」可以通过；中文条目匹配任意位置，包括简体和繁体。不追查变体拼写。

### 7.3 误判

- 向本人显示匹配的词及其位置，这是其自己的文字。
- 本人可以修改，或通过联系方式反映。站点管理员将该词加入 `allow` 后，即可重新公开。
- `flag` 用于含义取决于上下文的词。以「不采取措施」关闭之后，只要页面的后续版本没有匹配其他词，就不再新开举报。用户提交的举报仍遵循第 5.4 节的规则。
- 更改词表不会重新检查已有的公开页面，因此新增一个词不会意外使整个网站下线。这一点由保存的结论保证。

### 7.4 外部服务与图片

本阶段不使用、也不开发任何外部服务。

- **文字服务**会把用户写的内容发送给第三方。Google 的 Perspective API [将于 2026 年 12 月 31 日终止](https://perspectiveapi.com/)。OpenAI 的[审核接口](https://developers.openai.com/api/docs/guides/moderation)免费，支持文字和图片，但没有说明支持哪些语言。
- **图片在公开之前不检查**，由举报覆盖。相对于 Apple 的原文，这是最薄弱的一点，在此说明以免意外（第 15 节第 2 项）。
- 若日后增加服务，它将是一项站点设置，默认关闭，只用于公开页面，在隐私政策中列明，并由后台渲染调用，从不由保存操作调用。

### 7.5 成本

对已在内存中的文字扫描一遍，不查询数据库。预算为每 1 MiB 文字 5 毫秒，在切片 4 中用基准测试测量。每个公开版本只检查一次。50,000 个私有页面没有任何成本。

## 8. 条款、规则与联系方式

| | 已有 | 缺少 |
|---|---|---|
| 条款和隐私政策的链接 | `legal.termsUrl`、`legal.privacyUrl` | – |
| 注册时同意 | 有，设置链接后生效，邮件验证码注册也包括在内 | 没有链接时，用户没有同意任何内容。此时同一复选框改为引用 `/rules` 的内容规则；开放注册或存在公开空间而没有设置条款时，状态页给出提示 |
| 通过邀请、单点登录或管理员创建的用户同意条款 | 只有设置了 `legal.version` 才会要求：在同意之前，每个请求都返回 `403 terms_required` | 管理后台没有说明这一点。设置了链接而没有版本时将给出提示 |
| 定义并禁止不良内容的条款 | 条款文字由运营者提供 | 应用内的**内容规则**，位于 `/rules`，供条款引用；自有内容规则页面的运营者在 `legal.rulesUrl` 中填写，各处链接和 `/rules` 随之指向该页面 |
| 公布的联系方式 | 无 | **`legal.contact`**：邮箱地址或 `https` 页面 |

- **`legal.contact`** 显示在登录表单下方、账号菜单的帮助项、`/rules`、举报页面以及每条 `moderation_notice` 中。当它为空，且开放注册或存在公开空间时，状态页会给出提示。
- **官方服务器**在提交审核之前：设置两个链接、版本和联系方式；条款包含以下规则；向两家商店提供支持地址，以及**两个**位于个人主场、不属于任何组织的演示账号，带有共享空间、一条未答复的邀请和公开页面。屏蔽和邀请只有在那里才能看到。

内容规则，在所有服务器上相同：

> **内容规则**。请勿发布或共享：涉及未成年人的性内容；色情内容；威胁、骚扰或欺凌；因身份而针对他人的仇恨内容；宣扬暴力或自我伤害，或提供其方法；他人的隐私信息；垃圾信息、欺诈或恶意软件；你无权使用的内容；其他违反法律的内容。违反规则的内容可能被下线，违反规则的账号可能被停用。如发现问题，请使用页面或用户处的「举报」。

> **Content rules.** Do not publish or share: sexual content involving minors; pornography; threats, harassment or bullying; hatred against people for who they are; praise of or instructions for violence or self-harm; other people's private information; spam, fraud or malware; content you have no right to use; anything else that is against the law. Content that breaks these rules can be taken down, and accounts that break them can be disabled. Report a problem with "Report" on the page or the person.

## 9. 契约

仅限账号模式；单用户模式对所有这些路由返回 `404`。令牌得到 `403 token_scope`，以他人身份查看时得到 `403 view_as_read_only`。传输格式沿用反馈中的 `organisation` 拼写。

### 9.1 路由

| 路由 | 访问权限 | |
|---|---|---|
| `POST /api/reports` | 已登录 | `{"to"?, "target": {"kind", "space"?, "page"?, "user"?, "url"?}, "category", "text"?}` → `201 {"to", "respondHours"}`；计入已关闭的举报时为 `200 {"to", "respondHours", "reviewed": true}`。`url` 为公开地址，用于 `public_page` 和 `publisher` |
| `POST /api/public/reports` | 公开，验证码 `report` | `{"url": "/p/handbook/intro", "category", "text"?, "captcha"}` → `202 {"received": true, "respondHours"}` |
| `GET /api/account/blocks` | 已登录 | `{"blocks": [{"user": {"id", "username", "name"}, "created"}]}` |
| `POST /api/account/blocks` | 已登录 | `{"user": "@用户名"}`；答复同 `PUT` |
| `PUT /api/account/blocks/{user}` | 已登录 | `200 {"block", "shared": [{"id", "name", "canLeave", "canRemove"}], "pages": [{"space", "page", "title"}]}`；重复调用仍为 `200` |
| `DELETE /api/account/blocks/{user}` | 已登录 | `204` |
| `GET /api/account/space-invites` | 已登录 | `{"invites": [{"space": {"id", "name"}, "role", "by": {"id", "username", "name"}, "created", "email"?}]}`，`email` 仅用于发给其邮箱地址的邀请 |
| `POST`、`DELETE /api/account/space-invites/{space}` | 已登录 | 接受；拒绝。`204` |
| `DELETE /api/spaces/{space}/invited/{id}` | `members` | 撤回对某个地址的邀请。`204` |
| `POST /api/spaces/{space}/invited/{id}/resend` | `members` | 重新发送邮件。`200`，答复该行 |
| `POST /api/mail/stop` | 公开，凭邮件中的令牌 | `{"token", "stop": bool}`：不再向该地址发送邀请邮件，或恢复发送。`204` |
| `GET /api/admin/reports?state=&space=&person=&cursor=` | 任一举报权限 | `{"items": [Report], "next", "overdue": n}`，每页 50 条，按 `due` 排序：待处理的最早在前，已关闭的最晚在前 |
| `GET /api/admin/reports/{id}` | 同上 | 举报，含 `entries`、`copies`、`owners`、`members`、`earlier`、`actions` |
| `GET /api/admin/reports/{id}/copies/{n}` 和 `…/copies/{n}/files/{m}` | 同上 | 副本；图片 |
| `PATCH /api/admin/reports/{id}` | 同上 | `{"held": bool}` 或 `{"overturned": true, "note"?}` |
| `POST /api/admin/reports/close` | 同上，以及每项措施自身的权限 | `{"ids": [最多 50 个], "actions": ["unpublish_page"], "person"?, "note"}` → `{"results": [{"id", "error"?, "action"?, "username"?}]}`：每个举报各自关闭或被拒绝 |
| `POST`、`DELETE /api/admin/spaces/{space}/pages/{id}/takedown` | `tenant.spaces.manage` | `{"reason"}`；`204`。与空间的下线相同，但针对一个页面 |

```json
{"id": "019a…", "kind": "public_page", "state": "open", "category": "spam", "count": 4,
 "title": "Intro", "url": "/p/handbook/intro", "space": {"id": "6FAVM4ZE32", "name": ""},
 "person": null, "organization": null,
 "created": "…", "last": "…", "due": "…", "held": false, "outcome": null}
```

- 公开页面的 `space.name` 为空：空间的内部名称不公开。`person` 为被举报的用户，或处理者在关闭时选择的用户；其他情况为 `null`。页面副本带有 `editor`，即未经核实的姓名。
- `child_safety` 立即到期，因此排在列表最前。
- `text` 最多 2,000 个字符，`note` 最多 1,000 个。采取任何措施都必须填写 `note`，对方会看到。
- `earlier` 按结果统计此前关于同一人的举报数量；没有指明用户时，统计同一空间的。已撤销的不计入。
- 变更的答复：`GET /api/auth/providers` 和 `GET /api/settings` 增加 `contact`；`GET …/publishing` 增加 `withheld: [{"id", "title", "words"}]`，其页面增加 `takenDown: {"at", "reason", "by": "organisation" | "site"} | null`，空间的下线信息也增加 `by`。通知 `invite` 增加 `byId`，单个和批量添加均包括。
- 在个人主场的空间中，`POST …/members` 接受 `username` 或 `email`，答复 `202 {"invited": true}`，批量添加的行以 `invited` 代替 `ok`，试运行也是如此；`GET …/members` 增加 `invited`（有用户和地址两种结构）和 `adding`；`DELETE …/members/{user}` 可撤回对用户的邀请。
- 页面邀请和 `page_shared` 通知增加 `byId`。

### 9.2 错误

| 代码 | 状态 | 情况 |
|---|---|---|
| `invalid` | 400 | 未知的类型或类别；`other` 没有说明；举报自己；措施与类型不符 |
| `not_found` | 404 | 调用者看不到的对象，或未公开的页面。所有情况答复相同 |
| `captcha_failed` | 400 | 与其他地方相同 |
| `rate_limited` | 429 | 第 5.4 节，附 `Retry-After` |
| `content_refused` | 422 | `{"field", "words"}`，最多 5 个词 |
| `page_taken_down` | 409 | 公开一个已被下线的页面；`{"reason"}` |
| `blocked_person` | 409 | 添加或分享给自己已屏蔽的人；页面分享时带 `index` |
| `already_invited` | 409 | 已有一个待接受的邀请 |
| `address_cannot_own` | 409 | 以所有者身份邀请邮箱地址 |
| `invites_full` | 409 | 空间的邀请达到 `{"limit": 1000}`，且没有已过期的 |
| `blocks_full` | 409 | `{"limit": 1000}` |
| `site_decision` | 409 | 组织解除由站点执行的下线，或启用由站点停用的空间 |
| `conflict` | 409 | 举报已经关闭 |

### 9.3 设置

| 键 | 类型 | 层级 | 默认值 | 下级规则 |
|---|---|---|---|---|
| `moderation.filter` | 选项 `off` < `flag` < `refuse` | S、T | `refuse` | `tighten` |
| `moderation.words` | 文档 `{"refuse", "flag", "allow"}`，各最多 1,000 条；`allow` 仅限站点 | S、T | 空 | `allow` |
| `moderation.publicReports` | 布尔 | S!（由站点处理这些举报） | 开启 | – |
| `moderation.respondHours` | 数值，1 至 720 | S、T | 72 | `allow` |
| `moderation.keepDays` | 数值，30 至 3,650 | S、T | 180 | `allow` |
| `legal.contact` | 文本：邮箱地址或 `https` 页面 | S、T | 空 | `allow` |
| `people.homeSearch` | 选项 `all` < `known` | S!（个人主场属于站点自身） | `known` | – |

- 使用 `flag` 时，匹配内置词表的内容会公开，同时新开举报。这种举报有一条没有举报人的记录，类别为 `other`，并列出匹配的词。
- 用户的名称遵循站点的值，因为账号不属于组织。空间和公开页面遵循其所属组织的值。
- 举报功能本身没有开关。组织不能关闭它：商店对封闭社群同样要求举报。
- 没有空间层级：空间所有者不应能放宽对自己公开页面的检查，也没有加严的需要。
- `captcha.contexts` 增加 `report`，默认 `always`，仅限站点。

### 9.4 权限、审计与通知

- **权限键**：`site.reports.manage` 和 `tenant.reports.manage`：「阅读发送给……的举报并关闭」。内置管理员拥有这些权限。组织可以通过自定义角色授予其权限。
- **审计**：`report_received`（没有操作者和地址，只有 ID、类型、类别、处理者、是否登录）、`report_viewed`、`report_closed`（措施、说明）、`report_held`、`report_overturned`、`page_taken_down`、`page_takedown_lifted`、`profile_cleared`。本来就有审计记录的措施保留自己的记录；停用空间目前没有。`report_closed` 和 `profile_cleared` 属于敏感操作。
- **通知：**

| 类型 | 接收者 | 内容 |
|---|---|---|
| `report_received` | 最多 50 名处理者 | `{"to", "count"}` |
| `report_closed` | 已登录的举报人 | `{"kind", "title", "action": bool}` |
| `moderation_notice` | 空间的所有者；针对用户的措施则为本人 | `{"actions", "kind", "title", "category", "note", "contact", "overturned", "username"?}` |
| `publishing_withheld` | 空间的所有者 | `{"space", "page", "title", "words"}` |

  通过举报执行 `unpublish_space` 时发送 `moderation_notice`，不再发送 `publishing_taken_down`（第 16 节）。
- **邮件**：`report_received`、`moderation_notice`。使用固定文字，经发件队列发送，遵守现有的每地址限制。`space_invite` 发给被邀请加入空间的地址，有单独的限制（第 19 节）。

## 10. 数据表

直接修改 `internal/store/schema.sql`。产品尚未发布，因此没有迁移。

```sql
-- 一个举报：一个对象，以及向同一处理者举报它的所有人。
-- space_id、page_id 和 person 没有外键：举报的保留时间长于它们。
-- person 为被举报的用户，或处理者选择的用户；从不取自 Git。
CREATE TABLE reports (
  id            TEXT COLLATE "C" PRIMARY KEY,            -- 按时间排序，与 feedback 相同
  to_kind       TEXT COLLATE "C" NOT NULL CHECK (to_kind IN ('organisation', 'site')),
  tenant_id     TEXT COLLATE "C" NOT NULL REFERENCES tenants(id), -- 处理者所属（默认租户：站点）
  kind          TEXT COLLATE "C" NOT NULL CHECK (kind IN ('public_page', 'publisher', 'page', 'space', 'person')),
  space_id      TEXT COLLATE "C" NOT NULL DEFAULT '',
  page_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  person        TEXT COLLATE "C" NOT NULL DEFAULT '',
  target_key    TEXT COLLATE "C" NOT NULL,               -- 类型和各 ID 合成的字符串
  title         TEXT COLLATE "C" NOT NULL DEFAULT '',
  url           TEXT COLLATE "C" NOT NULL DEFAULT '',    -- /p/{space}/{page}
  space_name    TEXT COLLATE "C" NOT NULL DEFAULT '',
  org_id        TEXT COLLATE "C" NOT NULL DEFAULT '',    -- 内容所属的组织
  category      TEXT COLLATE "C" NOT NULL,               -- 第一条记录的类别；child_safety 优先
  entries       BIGINT NOT NULL DEFAULT 1,
  last_at       BIGINT NOT NULL,
  due_at        BIGINT NOT NULL,                         -- child_safety：举报的创建时间
  state         TEXT COLLATE "C" NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  actions       TEXT COLLATE "C" NOT NULL DEFAULT '',
  note          TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_by     TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_at     BIGINT NOT NULL DEFAULT 0,
  overturned    BIGINT NOT NULL DEFAULT 0,               -- 撤销时间，0 为否
  overturned_note TEXT COLLATE "C" NOT NULL DEFAULT '',
  held          BIGINT NOT NULL DEFAULT 0,
  expires       BIGINT NOT NULL DEFAULT 0,               -- 待处理或保留时为 0
  created       BIGINT NOT NULL
);
CREATE UNIQUE INDEX reports_open ON reports(to_kind, tenant_id, target_key) WHERE state = 'open';
CREATE INDEX reports_target ON reports(target_key, id);
CREATE INDEX reports_list ON reports(to_kind, tenant_id, state, due_at, id);
CREATE INDEX reports_space ON reports(space_id, to_kind, tenant_id, state, due_at, id) WHERE space_id <> '';
CREATE INDEX reports_person ON reports(person, to_kind, tenant_id, state, due_at, id) WHERE person <> '';
CREATE INDEX reports_expires ON reports(expires) WHERE expires > 0 AND held = 0;

-- 一名举报人提交的内容。未登录者和过滤产生的记录，user_id 为 ''。
CREATE TABLE report_entries (
  id        TEXT COLLATE "C" PRIMARY KEY,
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL DEFAULT '',
  category  TEXT COLLATE "C" NOT NULL,
  body      TEXT COLLATE "C" NOT NULL DEFAULT '',
  sends     BIGINT NOT NULL DEFAULT 1,                   -- 提交次数
  last_at   BIGINT NOT NULL,                             -- 最近一次
  created   BIGINT NOT NULL
);
CREATE INDEX report_entries_report ON report_entries(report_id, id);
CREATE UNIQUE INDEX report_entries_once ON report_entries(report_id, user_id) WHERE user_id <> '';
CREATE INDEX report_entries_user ON report_entries(user_id, last_at) WHERE user_id <> '';

-- 被举报内容当时的样子：html（公开页面）、markdown（页面）或 facts（JSON）。
CREATE TABLE report_copies (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  n         BIGINT NOT NULL,
  rev       TEXT COLLATE "C" NOT NULL DEFAULT '',
  visitor   BIGINT NOT NULL DEFAULT 0,                   -- 1：占用未登录举报的空间
  editor    TEXT COLLATE "C" NOT NULL DEFAULT '',        -- Git 中最后编辑者的姓名，未经核实
  format    TEXT COLLATE "C" NOT NULL CHECK (format IN ('html', 'markdown', 'facts')),
  body      TEXT COLLATE "C" NOT NULL,
  files     TEXT COLLATE "C" NOT NULL DEFAULT '[]',      -- [{name, type, bytes, file}]；未保留时 file 为 ''
  created   BIGINT NOT NULL,
  PRIMARY KEY (report_id, n)
);

-- 举报记下的空间所有者，他们始终看不到该举报：提交时的，以及空间被删除或移动时的。
CREATE TABLE report_owners (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (report_id, user_id)
);
CREATE INDEX report_owners_user ON report_owners(user_id);

CREATE TABLE person_blocks (
  user_id TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created BIGINT NOT NULL,
  PRIMARY KEY (user_id, blocked),
  CHECK (user_id <> blocked)
);
CREATE INDEX person_blocks_blocked ON person_blocks(blocked);

-- 按用户名发出的个人主场空间邀请，保留到得到答复为止。
CREATE TABLE space_invites (
  space_id   TEXT COLLATE "C" NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id    TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT COLLATE "C" NOT NULL,
  invited_by TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created    BIGINT NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX space_invites_user ON space_invites(user_id, created);
CREATE INDEX space_invites_by ON space_invites(invited_by, user_id);

-- 页面分享用来保存受邀地址的 share_invites 也保存对整个空间的邀请，此时 page_id 为 ''。
-- 增加一个索引，供彻底删除邀请者时使用。
CREATE INDEX share_invites_by ON share_invites(invited_by);

-- 发往一个地址的邀请邮件，以及该地址是否拒收。key_hash 是地址键的 MAC，
-- 因此仅凭这张表无法得知地址，猜测也不行。
CREATE TABLE invited_addresses (
  key_hash TEXT COLLATE "C" PRIMARY KEY,
  day      BIGINT NOT NULL,
  sent     BIGINT NOT NULL,
  refused  BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX invited_addresses_day ON invited_addresses(day) WHERE refused = 0;
```

- `publish_takedowns` 增加 `layer`（`organisation` 或 `site`）和 `page_id`（`''` 表示整个空间）；主键改为 `(space_id, page_id)`，现有的读取处增加 `page_id = ''`。
- 由站点停用的空间，`spaces.disabled` 为 2。现有的读取处本来就与 0 比较。
- `public_pages` 增加 `checked`（过滤结论所对应的版本和所显示的属性）和 `matched`（匹配的词，`''` 表示没有）。
- **被下线的页面保留其记录和地址**。`PublicPages` 仍然返回它并附带标记，因为地址是在所有记录中统一分配的：若将其排除，它的地址会分配给另一个页面，违反唯一键，并使整个空间无法渲染。渲染、首页、站点地图、链接和 GitHub Pages 构建跳过已下线和未通过过滤的页面；对外提供时使用的查询（`PublicPageBySlug`、用于重定向的 `PublicSlugOf`、`AnyPublicPage`）将其视为未公开。

**成本**。提交举报是一次按唯一索引进行的插入或更新，加上一次读取文件制作副本。列表是一个索引的一段范围。屏蔽在添加或邀请成员时是一次主键查找，在搜索用户时是每行结果一次，在批量添加时每 200 行一次查询。其他请求没有新增工作。邀请邮箱地址时每 200 个一次插入，不作查找；每封邮件按键对 `invited_addresses` 写入一次，除非该地址拒收，否则记录两天后删除。每日清理读取 `reports_expires` 和各组织待处理的举报。文件先于记录写入，没有记录引用的文件会被清理，与反馈相同。

`PurgeUserData` 需要显式删除一个人两个方向的屏蔽和邀请，因为彻底删除会保留 `users` 中的行。

## 11. 界面

触屏上的控件至少 44 px；375 px 下没有横向滚动；手机上的对话框为底部面板，与反馈对话框相同。

| 界面 | 375 | 768 | 桌面 |
|---|---|---|---|
| **举报对话框**。从页面的「…」菜单、成员行菜单和空间菜单打开 | 底部面板；类别为整行；按钮固定在底部 | 对话框，512 px | 对话框，512 px |
| **`/report?page=…`**，位于应用主机。已登录：举报页面或其发布者。未登录：带验证码的表单，或联系方式和登录入口 | 单列，边距 16 px | 居中，480 px | 居中，480 px |
| **屏蔽对话框**（从第 6.1 节所列入口打开），以及之后的共同空间列表 | 底部面板；每行一个空间，按钮在名称下方 | 对话框 | 对话框 |
| **设置 → 已屏蔽的用户** | 「屏蔽用户」；列表行，带「取消屏蔽」 | 相同 | 相同 |
| **邀请**，位于通知中和空间列表上方 | 空间名称、邀请者、同一行的两个按钮；「屏蔽」和「举报」在「…」中 | 相同 | 相同 |
| **管理后台 → 举报**，位于「反馈」之后，入口旁显示已超时数量 | 带复选框的列表，再以单独页面显示举报；关闭按钮固定在底部 | 先列表，再单独页面 | 左侧列表，右侧举报 |
| **发布面板** | 「未显示」分组，附原因 | 相同 | 相同 |
| **`/rules`**（设置 `legal.rulesUrl` 后跳转到该页面） | 阅读栏 | 相同 | 相同 |

中文公开页面的页脚为「使用 PetalBook 制作 · 举报此页面」（英文页面为「Made with PetalBook · Report this page」）。它是普通链接：公开页面不允许表单或脚本，其专用主机也不提供其他内容。无论 `moderation.publicReports` 如何设置，该链接始终存在。GitHub Pages 上的页面没有此链接，因为由 GitHub 托管。

文案（`copy.zh-CN.md` 新增术语：report 举报、block 屏蔽、content rules 内容规则）：

| | en-US | zh-CN |
|---|---|---|
| 菜单 | Report… | 举报… |
| 标题 | Report this page / its publisher / this space / this person | 举报此页面 / 发布者 / 此空间 / 此用户 |
| 问题 | What is the problem? | 存在什么问题？ |
| `spam` | Spam, fraud or malware | 垃圾信息、欺诈或恶意软件 |
| `harassment` | Harassment, bullying or threats | 骚扰、欺凌或威胁 |
| `hate` | Hatred against a group of people | 针对特定群体的仇恨内容 |
| `sexual` | Sexual content | 色情内容 |
| `child_safety` | Sexual content involving minors | 涉及未成年人的性内容 |
| `violence` | Violence or self-harm | 暴力或自我伤害 |
| `privacy` | Private information or impersonation | 泄露隐私或冒充他人 |
| `copyright` | Used without permission | 未经许可使用 |
| `other` | Something else, or against the law | 其他问题或违法内容 |
| 说明 | Details (optional) | 详细说明（可选） |
| 发送对象 | Goes to: administrators of {org}, or this site's if none of them can handle it / this site's administrators | 发送给：{org}的管理员；如无人可处理，则发送给本站点的管理员 / 本站点的管理员 |
| 隐私 | A copy of this page is sent with the report. The administrators see your name. The person you report does not. | 举报会附上此页面的副本。管理员可以看到你的姓名，被举报的人看不到。 |
| 儿童安全 | Reports of this kind go to the site's administrators. | 此类举报会发送给站点管理员。 |
| 提交 | Send report | 提交举报 |
| 已提交 | Report received. The administrators aim to review it within {n} hours. | 已收到举报。管理员会尽量在 {n} 小时内处理。 |
| 曾经处理 | You reported this version before. It was reviewed, and no breach of the content rules was found. | 你曾举报过此版本。经处理，未发现违反内容规则的情况。 |
| 过多 | Too many reports right now. Write to {contact}. | 当前举报过多，请联系 {contact}。 |
| 关闭，有措施 | Your report of "{title}" was reviewed. Action was taken. | 你对「{title}」的举报已处理，并已采取措施。 |
| 关闭，无措施 | Your report of "{title}" was reviewed. No breach of the content rules was found. | 你对「{title}」的举报已处理，未发现违反内容规则的情况。 |
| 屏蔽 | Block {name}? | 屏蔽 {name}？ |
| 屏蔽，个人主场 | {name} will not be able to find you or invite you to spaces. {name} is not told. | {name} 将无法找到你，也无法邀请你加入空间。对方不会收到通知。 |
| 屏蔽，组织 | In {org}, {name} can still add you to spaces and edit the same pages, but you get no notifications about it. To raise a problem there, report it. | 在{org}中，{name} 仍可将你加入空间，并编辑相同的页面，但你不会收到相关通知。如需反映问题，请使用举报。 |
| 邀请 | {name} invites you to the space "{space}" as {role}. Accept / Decline | {name} 邀请你以{role}身份加入空间「{space}」。接受 / 拒绝 |
| 已邀请 | Invited | 已邀请 |
| 共同空间 | You still share these spaces with {name}: | 你与 {name} 仍共同使用以下空间： |
| 取消屏蔽 | Unblock | 取消屏蔽 |
| 拒绝公开 | This text cannot be made public. It contains: {words}. Change it and try again, or write to {contact} if this is a mistake. | 此内容无法公开，其中包含：{words}。请修改后重试；如认为判断有误，请联系 {contact}。 |
| 拒绝名称 | This name cannot be used. Choose another one. | 此名称无法使用，请更换。 |
| 未显示 | "{title}" is not shown publicly. The latest version contains: {words}. | 「{title}」当前未公开显示。最新版本包含：{words}。 |
| 已下线 | An administrator took this page down: {reason} | 管理员已将此页面下线：{reason} |
| 告知 | An administrator took action on "{title}": {action}. Reason: {category}. {note} To object, write to {contact}. | 管理员对「{title}」采取了措施：{action}。原因：{category}。{note} 如有异议，请联系 {contact}。 |
| 已撤销 | The decision on "{title}" was withdrawn. {note} | 关于「{title}」的处理决定已撤销。{note} |
| 站点的决定 | This site's administrators did this. Only they can undo it. | 此操作由本站点的管理员执行，只有站点管理员可以解除。 |
| 管理后台 | Reports; Open; Closed; Overdue; Hold; Mark as overturned | 举报；待处理；已处理；已超时；长期保留；标记为已撤销 |
| 最后编辑者 | Last edited by {name} (from the page's history, not verified) | 最后编辑者：{name}（来自页面历史，未经核实） |
| 副本 | Copy made {time}. The page may have changed since. | 副本保存于 {time}，此后页面可能已更改。 |
| 关闭 | Close report… / No action | 处理举报… / 不采取措施 |
| 说明 | Note to the person. They will read it. The reporter is not named. | 给对方的说明。对方会看到此内容，但不会看到举报人。 |

没有设置联系方式时，省略包含 `{contact}` 的分句；在告知中改为「如有异议，请通过「反馈」提出。」（"To object, use Feedback."）。

## 12. 威胁

| 威胁 | 应对 |
|---|---|
| 多人集中举报以使页面被移除 | 无论数量多少，都不会自动移除。一个对象只有一个举报 |
| 未登录的大量举报 | 验证码、每地址和全服务器限制、每名处理者每小时一封邮件 |
| 用无害的版本或空白记录占满一个举报，使真正的证据无法保存 | 已登录的举报有单独的空间；第一份和最新一份副本始终保留 |
| 用副本占满磁盘 | 每个版本一份，每个举报 6 份，总量上限 2 GiB |
| 通过举报读取无权阅读的内容 | 举报时必须能阅读该对象；其他情况一律返回相同的 `404` |
| 站点管理员通过举报阅读私人笔记 | 副本就是举报人能阅读的内容，处理时不打开任何空间。公开页面的副本为公开渲染，不含私有链接 |
| 副本中的脚本或跟踪 | 沙箱、无脚本、不从外部加载；Markdown 以纯文本显示 |
| 查出举报人 | 告知、审计日志和向当事人显示的内容中都没有。管理员仍可能告诉对方；对话框说明管理员能看到姓名 |
| 组织掩盖关于其公开页面的举报，或解除站点的措施 | 组织看不到该举报，也不能解除站点执行的措施 |
| 管理员处理与自己有关的举报 | 对被举报人和空间所有者隐藏 |
| 把页面归咎于最后保存的人，或伪造的姓名 | 页面举报不指明账号；来自历史的姓名注明未经核实 |
| 下线后重新公开 | 拒绝：下线记录单独保存。可以复制成新页面，应对方式是下线整个空间 |
| 查明自己是否被屏蔽 | 批量添加的行、试运行和重复行的答复与名称不存在时相同。在个人主场仍可以推测。接受 |
| 通过邀请查明某个邮箱地址是否有账号 | 答复之前不查找；列表、限制、屏蔽和撤回对所有地址相同（第 19 节） |
| 利用邀请向陌生人发送文字，或向同一地址大量发信 | 邮件中只有邀请者的姓名，不含链接；同一邀请者每天 2 封，所有人合计 5 封；该地址可以拒收 |
| 查明页面的发布者 | 举报发布者不会显示姓名，公开页面上也不提供屏蔽 |
| 组织管理员为自己的页面关闭过滤 | `moderation.filter` 只能加严，且只有站点有 `allow` |
| 用屏蔽对抗组织 | 在组织内无效 |
| 用变体拼写避开词表 | 接受：由举报覆盖 |
| 副本中保留了违法图片 | 在主动显示之前隐藏，阅读受审计。运营者需要制定向主管机关报告的书面流程；这是法律事务，不是功能 |

## 13. 测试

每项都从失败的测试开始。存储层测试在 SQLite 和 PostgreSQL 上运行。

- **访问**：每种类型分别由成员、非成员、其他组织的人、未登录者、令牌、以他人身份查看者测试。所有无法阅读的情况返回相同的 `404`。新路由加入路由权限测试和隔离测试。
- **副本**：页面被更改、取消公开、删除，空间被彻底删除后，副本仍在。个人空间公开页面的副本不包含其链接到的私有页面的标题或路径。处理举报从不调用 `Acquire`。
- **合并**：对同一对象同时提交 100 次举报，得到一个待处理举报、正确的数量，每名处理者一条通知。以「不采取措施」关闭后，访客或同一人的重复举报不会新开，另一人的举报会新开。未登录举报的空间已满时，已登录的举报仍能保存说明和副本。
- **处理者**：组织永远看不到其他组织或站点的举报，包括关于自己公开页面的举报；拥有该空间的管理员不能列出、阅读或关闭其举报；组织中无人可处理的举报转给站点，最后一名可处理者日后离开时也是如此；`child_safety` 转给站点并排在最前。
- **站点的决定**：站点下线一个页面和一个空间，并停用一个空间；组织不能解除、启用或覆盖其中任何一项。
- **保密**：没有任何通知、邮件或审计记录指明举报人。
- **措施**：缺少自身权限的措施被拒绝，举报保持待处理；`disable_account` 要求重新验证身份；两名管理员同时关闭时只关闭一次；批量关闭时，一个被拒绝不影响其他；对个人空间拒绝 `disable_space`；已撤销的举报不再计入 `earlier`。
- **下线页面**：调用返回时，页面、附件、重定向、站点地图、列表和 GitHub Pages 副本都已消失，主页也是如此；取消公开再重新公开不会恢复；其他页面保留，标题相同的另一页面保持原地址并能正常渲染。
- **屏蔽**：单个和批量添加、试运行、两种搜索；被屏蔽行的 JSON 与名称不存在时完全相同，重复填写时也是如此；添加过程中进行的屏蔽；在组织内只缺少通知；在管理后台中无效；彻底删除任一方；账号导出；屏蔽的每个入口。
- **邀请**：接受之前没有页面、成员资格或搜索结果；接受、拒绝、撤回；空间停用或角色删除之后接受；组织内仍然立即加入。
- **受邀地址**：地址无人持有、属于某个账号、属于成员、属于已停用或已删除的账号、已填写但未验证，以及任一方向的屏蔽：单个添加、批量添加、试运行、重新发送、撤回和再次邀请时，状态、正文、响应头、列表、剩余额度、审计记录和组织的邮件计数都相同。在另一个浏览器中注册后可以看到邀请。邮件的限制，以及拒收和恢复。
- **过滤**：必须通过的文字表（医学、法律和地名，两种语言）与必须拒绝的一样长；全角和零宽形式；保存公开页面成功而其新版本不显示；来自远程仓库的推送也检查；私有页面和共享页面从不传入。新增一个词不影响重新渲染但未更改的页面；显示另一个属性时重新检查；多次未通过的保存只发送一条通知；已确认无问题的 `flag` 不再新开；组织的词不能解除内置词。
- **保留**：到期、保留、无主文件、删除组织，以及双方都有关于同一人的待处理举报时的合并。含有 NUL 和无效 UTF-8 的页面可以举报。
- **网页**：两种语言完整；每个界面在 375、768 和 1280 下没有横向滚动；用键盘和屏幕阅读器完成举报对话框；未登录的举报页面在 Firefox 和 WebKit 中可用。

## 14. 切片

在 #205 和 #330 合并之后进行。每个切片在 Core（契约、网页、模拟数据）和服务端各有一次改动，可以单独发布。顺序上优先完成商店检查的内容。

1. **联系方式与规则**。`legal.contact`、`/rules`、没有设置条款时在注册时同意内容规则、管理后台的提示。Core：`docs/api.md`、`docs/design/copy*.md`、`web/src/pages/RulesPage.tsx`、`web/src/components/auth/AuthLayout.tsx`、`web/src/App.tsx`、`web/src/i18n/moderation*`。Server：`internal/settings/registry.go`、`internal/api/settings.go`、`internal/api/signin.go`、`internal/auth/emailflows.go`、`emailcode.go`。
2. **已登录用户的举报与管理后台**。数据表、副本、用已有措施关闭、`clear_profile`、组织不能解除的站点决定、通知、邮件、清理。公开页面增加页脚链接，已登录用户可以使用 `/report`；未登录时显示联系方式。在切片 5 之前，公开页面只能随空间一起下线。Core：`client/userstate/notifications.go`、`engine/publish/theme.go`（页脚）、`web/src/pages/ReportPage.tsx`、`web/src/components/moderation/`、`web/src/components/admin/ReportsPanel.tsx`、`adminNav.tsx`、`PageMenu.tsx`、`MembersPanel.tsx`、`web/src/i18n/notify/`。Server：`internal/store/reports.go`、`publish.go`、`admin.go`、`internal/pubsite/`（页脚地址计入渲染指纹，因此页面会重新渲染一次）、`internal/api/public.go`、`internal/moderation/`、`internal/api/reports.go`、`internal/spaces/reports.go`（清理）、`internal/authz/keys.go`、`internal/auditlog/kinds.go`、`internal/notify/notify.go`、`internal/mail/templates.go`、`internal/store/userdelete.go`、`tenants.go`、`tenantmove.go`。
3. **屏蔽、邀请与搜索用户**。Core：`web/src/components/settings/BlockedPanel.tsx`、`sections.ts`、`AddPeopleDialog.tsx`、`MembersPanel.tsx`、`web/src/components/notifications/`、`web/src/components/moderation/`、`web/src/components/spaces/`。Server：`internal/store/blocks.go`、`spaceinvites.go`、`people.go`、`internal/spaces/members.go`、`batch.go`、`accountexport.go`、`internal/api/blocks.go`、`members.go`、`batch.go`（两种搜索、`byId`）。
4. **过滤**。Core：`PublishingPanel.tsx`、`ProfileDialogs.tsx`、设置页面。Server：`internal/moderation/filter.go`、`words/`、`internal/store/publish.go`、`internal/pubsite/render.go`、`manage.go`、`pages.go`、`internal/auth/`（名称）、`internal/api` 中空间的处理函数。
5. **公开页面：访客举报、下线单个页面**。Core：`ReportPage.tsx`、`PublishingPanel.tsx`。Server：`internal/api/publicreports.go`、`internal/store/publish.go`、`internal/pubsite/`、`internal/settings/captcha.go`、`registry.go`。

提交含有公开或共享内容的应用审核之前，切片 1 至 4 必须完成。切片 5 随后进行：两家商店都没有要求未登录举报，在此之前访客可以使用联系方式，公开页面可以随空间一起下线。切片 3 和 4 互不依赖。

**本阶段不包括**：评论和提及、图片和共享空间页面的检查、隐藏共享空间中的单个页面（第 5.6 节）、在公开页面上屏蔽发布者（第 2 节）、外部服务、申诉表单（使用联系方式）、给举报访客的邮件、按数量自动采取措施、统计，以及对组织的举报。

## 15. 所有者的决定


1. **已决定（2026-12-21）：72 小时内答复举报**，适用于官方服务器，也是所有部署的默认值。这个数字会显示给每位举报人。两位开发者都作为站点管理员接收邮件，并使用一个共用的联系地址。
2. **已决定（2026-12-21）：首次审核时保留三个已知的不足。** 过滤是一份只检查公开文字和名称的词表：图片由举报覆盖，共享空间的页面不检查，读者也不能在公开页面上屏蔽其发布者，而 Google 的原文有此要求。没有内容离开服务器，私人内容不被读取。只有审核人员提出异议时才逐项补上：用外部服务检查公开页面的文字和图片（隐私政策中多一个第三方）；在后台检查个人主场的共享页面；在公开页面上显示发布者姓名，使其可以被屏蔽。
3. **已决定（2026-12-21）：在个人主场，陌生人既不能找到所有人，也不能立即将其加入空间。** 加入改为由本人接受的邀请；搜索只能找到已经共同使用空间的人，或输入完整用户名或邮箱的对应用户。组织保持不变。我们对 Apple 过滤要求在共享空间上的理解以邀请为前提。代价是一张数据表，以及使用个人主场的家庭和社团多一个步骤；它们可以把搜索设为 `all`。
4. **已决定（2026-12-25）：输入完整邮箱地址的人永远不会得知它是否有账号。** 地址会被邀请，搜索则找不到任何人（取代第 3 项中的「或邮箱」）。在不开放注册的服务器上，邀请不能让任何人注册：否则任何成员都能绕过管理员的设置。不再提供按邮箱地址屏蔽；按用户名、从列表和从邀请中屏蔽仍然保留。

## 16. 编写切片 1 和 2 的契约时的改动

2026-12-21，对照已合并待办、导出页面和账号删除的代码。由代码决定的改动：

- **注册始终需要 `acceptTerms: true`**。此前服务器只在设置了链接时才要求，因此没有链接时不会有人同意内容规则。
- **`clear_profile` 同样要求重新验证身份**。它会更改用户名，而站点管理员更改他人用户名时本来就需要重新验证。
- **停用空间目前不写审计记录**。由 `report_closed` 记录，包含措施和空间。
- **列表没有 `to` 参数**。由管理后台的范围决定读取哪一方的举报。个人主场现在是独立的范围，但没有自己的举报，其举报属于站点。
- **启用第三方验证码时，应用的安全策略不允许内嵌自身页面**。`frame-src` 现已加入 `'self'`，用于显示公开页面的副本。
- **已删除的账号**。用户现在可以删除自己的账号。回收站中的账号作为举报对象时返回 `404`，也不会收到邮件。如果组织中最后一名可以处理举报的管理员以此方式离开，每日清理会把举报转给站点，与其他离开方式相同。

设计未说明或与此前不同的部分：

- **提交举报的答复不含 ID**。ID 按时间排序，返回所并入举报的 ID 会透露此前已有人举报。
- **限制按提交次数计算，而不是按记录数**。再次提交会替换记录，因此记录增加 `sends` 和 `last_at`，每日 20 次为其总和。
- **通过举报执行 `unpublish_space` 时发送 `moderation_notice`**。现有通知没有类别、联系方式和邮件，而第 5.5 节承诺提供这些内容。
- **举报用户时附带遇到对方的空间**（`space`），由此决定由谁的管理员处理。
- **详情列出调用者可以采取的 `actions`**，网页无需重复这些规则；`owners` 之外增加 `members`。
- **`markdown` 和 `facts` 副本以 JSON 返回**，只有 `html` 是文档。
- **`GET /api/admin/status` 增加 `legal`**，用于第 8 节的提示。它只针对站点自身的值，组织的管理后台不显示。
- **空间列表增加 `disabledBy` 和 `takenDownBy`**，使管理后台可以说明组织为什么不能解除。
- **类型是对象的一部分**。公开页面与其来源页面的读者、副本和措施都不同，处理者也可能不同。
- **举报记下空间的所有者**（`report_owners`）：提交时的，以及空间被删除或移动时的。如果只看当时的所有者，管理员可以先退出所有者身份或删除空间，再查看是谁举报了自己。
- **保留中的举报不会丢失副本**。两个举报合并时，任一方的保留继续有效，所有副本都保留，因此可能超过三份。
- **未采取措施的 `report_closed` 不指明任何人**：没有用户、空间或说明。当事人可能会阅读审计日志，而第 5.5 节规定此时不告知当事人。
- **对用户的举报始终针对该用户**。关闭时指定其他 `person` 会被拒绝。
- **对于其他举报，处理者可以通过用户名指定任何账号**，不限于列出的所有者和成员：作者可能两者都不是，空间也可能已不存在。
- 本人提交的举报不包含在其账号数据导出中，与反馈相同。

## 17. 编写切片 3 的契约时的改动

2026-12-25，对照已包含页面分享的代码。契约见 `docs/api.md` 的「Blocking, and invitations to a space」一节，此后以它为准。

- **只要被屏蔽者是外部人员，屏蔽就完全生效**（6.2）：页面分享晚于本设计，可以接触组织以外的人。
- **`page_shared` 与 `invite` 一样被静默**。按邮箱地址分享时不向任何一方说明，因为分享从不透露地址属于谁。
- **完整用户名写作 `@用户名`**，与页面分享一致：否则输入时的每次停顿都会查找一次陌生人。
- **「已经共同使用某个空间」仅指直接成员**。
- **不认识的人计入额度**，使用页面分享现有的设置项。
- **也可以用完整用户名屏蔽**（`POST /api/account/blocks`），`by` 带用户名。`page_shared` 和页面邀请带 `byId`。
- **屏蔽后的清单**还包括按姓名分享的页面，空间只列个人主场的：组织的空间不能因为某个人而退出。
- **新增**：`already_invited`、每个空间最多 1,000 条邀请；邀请者账号停用或删除期间邀请不显示。按用户名发出的邀请不会过期，也不发送邮件。
- **邀请的有效期与邀请者的权限一致**：否则，已被移出的所有者可以通过事先邀请的另一个账号，重新成为所有者。
- **反向屏蔽不会透露任何信息**：`blocked_person` 只依据调用者自己的屏蔽列表答复，与对方账号的状态无关。如果只对能找到的账号这样答复，就能区分「对方屏蔽了我」和「账号已停用」。
- **拒绝邀请不会告知邀请者，也不禁止再次邀请**，因此限制的是通知：同一空间只保留一条，来自同一个人的最多二十条。

## 18. 编写切片 4 的契约时的改动

2026-12-25，对照已包含屏蔽和页面分享的代码。契约见 `docs/api.md` 的「The filter」一节，此后以它为准。

- **只有公开网站算作「公开」**（7.1）。凭链接打开的页面（包括任何人可打开的）不检查：它直接从空间读取，只给选定的人，不出现在任何列表中，也没有可以扣下的版本。
- **每个新版本在生成网站和 GitHub Pages 的地方检查**，而不是在各个写入处，因此任何保存、推送、合并或离线修改都不会被拒绝、拖慢或丢失。公开页面在提交之前检查；分享路由只在把页面放上网站或更改其地址时检查。
- **地址以及（在显示时）文件夹与正文一样读取**，结论也涵盖它们。经拉取到达的公开标题在渲染时检查，被拒绝时以站点的 `slug` 代替（`titleWithheld`）。
- **「位置」是一个字段 `places`**：可见文字中的一行及词的位置，每个词一处，最多 5 处。
- **被扣下的页面在词表或设置改变后会重新检查**，时间是其空间下一次渲染时。通过检查的页面仍然不会（7.3）。
- **一次渲染只发一条通知**，带 `count`：一项设置可能一次扣下几百个页面。页面自身的分享对话框也会说明（`site.withheld`）。
- **只匹配组织自己的词时，举报发给组织**，公开页面也是如此；内置词和站点的词发给站点。该条记录用 `report_entries.filter` 列标记，因为空的用户也表示已清除的账号。副本是过滤器读到的文字，而不是实际提供的 HTML：取快照需要空间锁，且仅发布到 GitHub 的网站没有快照。
- **`moderation.words` 有自己的路由**（9.3）：列表设置整份发送，会超过设置请求的大小限制，后写者覆盖前者，组织管理员还会读到站点的词。新增代码 `words_full` 限制词表大小。
- **用户名从不由被拒绝的名称生成**，即使名称本身不被拒绝（单点登录、SCIM、管理员）。
- **组织的 `slug` 只在创建时检查**：之后只有站点管理员能改，而站点管理员的改动不会被拒绝。
- **数据表**：`public_pages` 还增加 `flags` 和 `flagged`（该版本的标记词，以及已据此发过举报的词），使结论与举报之间的中断不会丢失举报；`space_publish` 增加 `title_ok`。
- **内置词表起步时每种语言 40 至 80 条**，少于 7.2 节所述：一次误拒会让人失去页面，遗漏的由举报覆盖。两份词表上线前都要由人审阅。

## 19. 编写邀请邮箱地址的契约时的改动

2026-12-25，对照已包含屏蔽和页面分享的代码。契约见 `docs/api.md` 的「Inviting an address to a space」和「Invitations by mail」两节，此后以它们为准。

- **只保存地址，不查找**。页面分享就是这样做的，其数据表在设计时已考虑整个空间。答复之前没有查找，内容和耗时就都没有可透露的信息。
- **对调用者认识的人同样适用**。否则成员可以试出其他成员中谁持有某个地址。只读取调用者自己的地址。
- **用户名的答复不变**。用户名是公开的标识。
- **同一个人的地址和用户名是两行**，在给邀请者的答复中从不对照。对方加入时，只有其接受的邀请消失；发给其其他地址的邀请继续显示为等待，直到过期。
- **不能以所有者身份邀请**。填错的地址不应得到一个空间。
- **30 天后过期**，与按用户名发出的邀请不同：地址可能无人持有。
- **批量添加的限制按行计算**，而不是按文件。每个地址都计一次，否则 60 个地址的名单会整份被拒绝。试运行不为地址消耗额度。不再使用 `too_many_new_people`。
- **邮件中除姓名外没有邀请者撰写的内容**：不含空间名称，页面邀请也不再包含标题。邮件由站点的发件服务器发送，页面邀请也是如此。
- **邀请邮件有单独的限制**，因此不会妨碍重置密码的邮件。达到限制时不告知邀请者，所以帮助文字建议第二天重新发送。
- **由地址本身拒收**：在邮件链接打开的页面上点击按钮，并可在同一页面恢复。只保存地址的带密钥哈希。
- **注册链接不带邀请标记**，因为它可能在另一个浏览器中打开。地址得到证明时，由服务器生成通知。
- **已知的死角**：账号在回收站中的地址，在彻底删除之前收不到邮件；已拒绝的邀请不会因「重新发送」而恢复。两种情况下，邀请者看到的都是等待中的邀请。
- **在组织中**，按地址批量添加会找到以该地址显示的同事；组织隐藏地址时找不到任何人。
