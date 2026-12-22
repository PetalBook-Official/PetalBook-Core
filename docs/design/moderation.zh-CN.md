# 举报、屏蔽与内容过滤

[English](moderation.md) | 简体中文

所有者于 2026-12-21 决定：用户可以举报内容、屏蔽他人，内容公开之前要经过检查。两家应用商店都要求这些功能。它们在待办功能（Core #205、Server #330）之后开发。本文是设计，目前没有代码。每个切片开发时，其契约写入 `docs/api.md`，此后以该文件为准。

`internal/` 和 `cmd/` 下的路径属于服务端仓库；`web/`、`engine/`、`client/` 和 `docs/` 属于本仓库。

## 1. 概要

- **举报**。能看到他人内容的人都可以举报：公开页面（无论是否登录）、共享空间中的页面、共享空间本身、用户。举报会保留一份举报人当时所见内容的副本。组织内的举报由组织管理员处理；公开页面、个人主场以及发送给站点的举报由站点管理员处理。空间所有者不会收到举报。
- **屏蔽**。陌生人只会在个人主场相遇。在那里，被屏蔽的人找不到屏蔽者，也不能将其加入空间。在组织内，屏蔽不改变谁与谁共事。
- **过滤**。只有当文字将要公开，或成为他人可见的名称时才检查。私人笔记和共享空间的页面从不检查。检查使用本服务器上的一份简短词表，不向外发送任何内容。
- **条款与联系方式**。同意条款的功能已经存在；联系方式和内容规则尚不存在，需要新增。

代码中的两个事实决定了本设计：**目前没有评论，也没有提及（@）功能**；**在个人主场，陌生人可以直接把任何人加入空间，立即生效，无需对方同意**。

「个人主场」指默认租户，即不属于任何组织的那一部分，所有账号都在其中。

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

- **怎样算「及时」**。Apple 在该条中没有给出数字。我们显示自己的目标时间，由设置决定，默认 24 小时（所有者问题 1）。
- **什么算「发布」**。两份文件都没有说明私人笔记、或共享给选定对象的文档是否必须过滤。我们把「发布」理解为*公开，或展示给没有选择查看它的人*。审核人员的理解可能更宽；若是如此，`moderation.filter` 可以扩展到共享空间，形式不变。
- **过滤必须用什么方法**。没有指定词表、服务或准确率。
- **未登录的访客是否必须能举报**。商店讨论的是应用的用户。我们把访客包括在内，因为公开页面会到达他们，也因为欧盟法律要求托管服务接受任何人的通知（[DSA 第 16 条](https://www.eu-digital-services-act.com/Digital_Services_Act_Article_16.html)）。该法律是否以及如何适用于官方服务器，应由律师判断；本设计只确保日后不难遵守。
- **儿童安全标准**。Google 的[另一项政策](https://support.google.com/googleplay/android-developer/answer/14747720)适用于列为社交或约会类、以及匿名或随机聊天的应用。笔记应用不在其中，因此 Play 的类别很重要：选择「效率」（Productivity）。

## 3. 一个人的内容在哪里到达他人

依据两个仓库 2026-12-21 的 `main`。

| 途径 | 目前什么内容到达谁 | 举报 | 屏蔽 | 过滤 |
|---|---|---|---|---|
| **公开页面**（`internal/pubsite`、`engine/publish`）：`/p/{space}/{page}` | 标题、正文、封面、列出的属性和附件，到达任何人。默认关闭 | 任何人都可以 | 无：未登录也能阅读 | 是 |
| **GitHub Pages** | 相同的页面，推送到所有者的仓库 | 向 GitHub 举报。在此下线也会移除我们推送的文件 | 无 | 是，同一检查 |
| **共享空间** | 页面、文件、历史和编辑者姓名，到达成员。成员来自空间所属的组织，或个人主场 | 成员可以 | 第 6 节 | 否 |
| **被加入空间**（`POST …/members`、`…/members/batch`） | 立即生效。对方收到 `invite` 通知，内含空间名称和添加者姓名 | 空间或用户 | 个人主场中有效 | 空间名称 |
| **搜索用户**（`GET /api/people`） | 所在组织所有人的 ID、用户名和姓名。在个人主场则是其中的**所有账号**，输入两个字符即可 | 用户 | 个人主场中有效 | 名称 |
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
| `public_page` | 任何人。未登录的访客通过页脚链接和验证码 | 与对外提供的页面完全一致 |
| `page` | 当前能阅读该页面的已登录用户 | 最后保存的标题和正文，不含草稿 |
| `space` | 成员 | 名称、图标、所有者 |
| `person` | 能看到此人的已登录用户（与头像路由的规则相同） | 姓名、用户名、头像 |

- 附件、封面或旧版本按其所属页面举报，在说明中写明位置。
- 不能举报自己（`400 invalid`）。
- 管理员查看空间时、以他人身份查看时、API 令牌和 MCP 客户端都不能举报。
- `category` 为 `spam`、`harassment`、`hate`、`sexual`、`child_safety`、`violence`、`privacy`、`copyright`、`other` 之一。选择 `other` 必须填写说明。

### 5.2 由谁处理

| 举报对象 | 处理者 |
|---|---|
| 组织内的页面、空间或用户 | 该组织的管理员，除非举报人选择站点管理员 |
| 个人主场的页面、空间或用户 | 站点管理员 |
| 任何空间的公开页面 | 站点管理员；所属组织的管理员也能看到 |
| `child_safety`，无论位于何处 | 始终为站点管理员：运营者负有组织无法代为承担的法律责任 |

- **空间所有者不会收到举报**。所有者往往就是作者，告知他们等于指出举报人。所有者本来就可以删除页面和移除成员；当其空间被采取措施时，他们会收到通知。
- **举报人可以选择站点**而不是组织，与反馈相同，因为问题可能出在组织管理员身上。站点只能看到举报人选择发送的副本，看不到该组织的其他内容。
- **任何人都不处理关于自己的举报**。这类举报不会出现在该管理员的列表中。组织没有其他管理员时，举报转给站点。唯一的例外是站点只有一名管理员：此时没有其他人。
- **公开页面与组织**。组织只有在页面不再对外提供时，才能关闭关于它的举报（否则返回 `409 still_public`）。组织不能代替站点驳回公开页面的举报。

### 5.3 副本

页面可能在举报之后立即被修改或删除，而处理者通常无权阅读该空间，因此服务器在举报时保留副本。**处理举报从不打开空间**。由此保持「站点管理员不阅读个人空间」的规则：个人空间没有其他成员，只有其公开页面能被举报，副本也就是所有人已经能看到的内容。

- **公开页面：保存渲染结果，而不是源文件**。Markdown 源文件包含的内容多于公开页面，例如它链接到的私有页面的标题和路径。副本就是正在对外提供的 HTML 文件。
- **共享空间的页面：保存 Markdown**，最多 1 MiB，以纯文本显示。对话框会说明将发送副本。
- **图片**：页面中的前 10 张位图，合计 20 MiB。其他文件只列出名称和大小。
- **多个版本**。对同一版本的后续举报共用一份副本；页面更改后的举报再增加一份，每个举报最多 5 份。
- **文件**存放在 `DATA/reports/`，权限 0600，使用服务器自己的文件名。总量超过 2 GiB 后，新副本只保留文字并注明。
- **阅读副本**会写入审计日志（`report_viewed`，每人每个举报每小时一条）。HTML 附带 `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'`，因此不运行任何脚本，也不从外部加载内容。图片在点击「显示图片」之前保持隐藏。

如果管理员需要了解更多，使用现有的、受审计的空间查看功能，其权限和原因要求不变。

### 5.4 每个对象一个举报，防止泛滥

发送给同一处理者、针对同一对象的举报合并为**一个待处理举报**：每次增加一条记录（谁、类别、说明），列表显示数量。

- 每个已登录用户一条记录，再次提交会替换其说明。最多保存 50 条，此后只增加数量。
- **以「不采取措施」关闭之后**，未登录访客对同一版本、同一类别的举报只计入已关闭的举报，不会新开。新版本、其他类别或已登录用户的举报会新开。
- **已登录**：每人 24 小时内 20 次。
- **未登录**：每次都需要验证码（默认为内置图片验证码，不向外发送内容），每个地址每小时 5 次（一个 IPv6 /64 视为一个地址），整个服务器每小时 100 次。超过最后一项限制时，向访客显示联系方式；已登录用户的举报不受影响。
- `moderation.publicReports` 可以关闭未登录举报，同时移除公开页面上的链接。

### 5.5 告知各方的内容

| | 时间 | 内容 |
|---|---|---|
| **举报人** | 提交时 | 已收到、谁会看到、目标时间 |
| | 关闭时 | 通知 `report_closed`：已采取措施或未采取措施。不说明是哪项措施，也不说明针对谁 |
| | 未登录 | 如果留了邮箱，通过邮件收到同样的两条消息；邮件不包含其填写的文字 |
| **处理者** | 新举报 | 通知 `report_received` 和邮件，每人每小时最多一条，附数量。`child_safety` 立即发送 |
| **被举报人** | 收到举报 | 不告知 |
| | 未采取措施而关闭 | 不告知 |
| | 采取措施 | 通知 `moderation_notice`，并向已验证的邮箱发送邮件：采取了什么措施、类别、管理员的说明，以及向何处提出异议 |

被举报人永远不会得知是谁举报，也不会得知有多少人举报。处理者**可以**看到已登录举报人的姓名，对话框会说明这一点。其他管理员会阅读审计日志，为避免由此泄露，`report_received` 不记录举报人的姓名和地址。

### 5.6 处理者可以做什么

关闭举报时提交一组措施（「不采取措施」为空）和一段说明。每项措施仍需要其现有的权限，因此处理举报不会让任何人获得对空间或账号的新权力。

| 措施 | 适用于 | 另需权限 | 是否已有 |
|---|---|---|---|
| `warn` | 全部 | – | 新增：只发送说明 |
| `unpublish_page` | `public_page` | `tenant.spaces.manage` | 新增：下线一个页面，直到解除 |
| `unpublish_space` | `public_page`、`space` | `tenant.spaces.manage` | 已有，即现在的下线功能 |
| `disable_space` | `page`、`space`、`public_page` | `tenant.spaces.manage` | 已有 |
| `suspend_member` | 组织内 | `tenant.users.manage` | 已有 |
| `clear_profile` | `person`，由站点执行 | 站点范围的 `tenant.users.manage` | 新增：移除头像，姓名改为用户名 |
| `disable_account` | 由站点执行 | 同上，并重新验证身份 | 已有 |

- **组织从不处置账号**，只暂停成员资格。
- **目前停用账号不会下线其公开页面**，因为页面属于空间。因此对话框会在旁边提供「下线此空间的公开页面」，对公开页面的举报默认勾选。
- **管理员没有「删除此页面」**。从共享空间移除页面仍由成员决定；管理员可以警告所有者、停用空间或接管空间，与现在相同。
- 先执行措施，且可以安全地重复执行；之后关闭举报。任何一项失败时，举报保持待处理，并说明是哪一项。

需要 `unpublish_page`，是因为现有的下线功能针对整个空间，不应为一个页面下线整本手册。与现有功能一样，它与页面的记录分开保存，因此重新公开页面不会解除下线。

### 5.7 保留时间

- 待处理的举报一直保留到关闭。超过 `moderation.respondHours` 的标为已超时。
- 已关闭的举报、记录和副本在 `moderation.keepDays`（默认 180 天）之后删除。审计记录遵循审计日志自身的规则。
- **保留**：处理者可以保留一个举报，在解除之前不会删除。用于法律或主管机关要求保存的情况。
- 彻底删除举报人的账号时，从其记录中移除姓名、地址和 ID，举报保留。彻底删除被举报人的账号时，副本保留到期满，隐私政策应说明这一点。
- 删除组织时，删除由其处理的举报；合并组织时，举报随之转移。

## 6. 屏蔽用户

### 6.1 在个人主场

A 屏蔽 B 之后：

| | |
|---|---|
| B 搜索用户 | 找不到 A |
| B 将 A 加入空间，单个或批量 | `404 user_not_found` / `not_found`：与名称不存在时的答复相同 |
| A 添加 B | `409 blocked_person`：「请先取消屏蔽此用户。」 |
| 双方已共同使用的空间 | 不会自动改变。屏蔽后向 A 列出这些空间，并提供「退出」，在 A 有权限时提供「移出空间」 |
| B 在共享空间中的页面 | 仍然可见：共享空间是一个整体，隐藏部分内容会造成误解 |
| B 的公开页面 | 仍然可见：未登录也能阅读 |
| 是否告知 B | 否。B 可以从上述答复中推测，没有产品能避免这一点 |

检查是添加成员语句的一部分，因此同一时刻进行的屏蔽不会遗漏。它只约束 B 以个人身份进行的操作：站点管理员通过管理后台进行的操作不受其阻止。

### 6.2 在组织内

谁在组织的空间中工作由组织决定，屏蔽不能让一名成员把另一名成员排除在外。因此在组织内，B 仍然可以找到 A、将 A 加入空间、编辑相同的页面，A 被加入时也会收到通知。对话框会说明这一点，并提供「举报」。在组织内进行的屏蔽会保存，并在个人主场生效。

### 6.3 限制

- 最多屏蔽 1,000 人。屏蔽属于账号，不是设置项。
- **屏蔽是私密的**。不写入审计日志，管理员也无法列出。本人的账号数据导出中包含屏蔽列表。
- 第三人仍然可以把双方加入同一个空间，A 可以退出。
- 新账号视为新的人，应对方式是举报。

### 6.4 开发评论和提及时

Google 要求在可以标记或提及他人的地方提供屏蔽，因此这两项功能必须同时具备以下规则：

- `comment` 成为一种举报 `kind`，副本为该评论及其页面。
- 被屏蔽者的提及或回复不产生通知和邮件，在组织内也是如此。
- 其评论仅对屏蔽者折叠，并提供「显示」。
- 在个人主场，不能提及屏蔽者。

所有这些都通过同一个函数 `store.Blocks(ctx, q, by, person)` 判断。

### 6.5 搜索用户

目前，在开放注册的服务器上，任何人注册后输入两个字母就能列出其中的账号，并把任何人加入空间。屏蔽只能在第一次骚扰之后起作用。新设置 `people.homeSearch` 限制个人主场中的搜索，组织内的搜索不变。

- `all`：所有人，与现在相同。
- `known`：已经共同使用某个空间的人，以及输入**完整**用户名或已验证邮箱时的对应用户。建议作为默认值（所有者问题 3）。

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

未通过检查的页面返回 `404`，而不是显示上一个版本，因为新版本可能移除了隐私内容；服务器目前对变得过大的页面也是这样处理。

来自单点登录、SCIM 或管理员的名称不会被拒绝，否则会使人无法登录。未更改的名称不重复检查。

### 7.2 词表

- 服务器自带**一份简短的词表**，包含中文和英文（`internal/moderation/words/`）：侮辱性称谓、儿童性侵害和露骨的性招揽，且只收录没有正当用法的词。每种语言约 100 至 300 条，每条都由通晓该语言的人审核。
- **不附带大型公开词表**。最知名的一份（[LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words)，CC BY 4.0）是为避免某些词出现在搜索建议中而制作的，并自称条目带有主观性。用它来拒绝文字，会误伤医学、法律和文学页面。
- 管理员在 `moderation.words` 中添加词：`refuse`（拒绝）、`flag`（公开，同时新开举报供人工查看）和 `allow`（从不匹配）。组织的词与站点的词合并。组织的 `allow` 可以解除内置词，但不能解除站点管理员添加的词。
- **匹配方式**：Unicode NFKC、小写、去除零宽字符。拉丁字母条目匹配整词，因此「Scunthorpe」和「Essex」可以通过；中文条目匹配任意位置，包括简体和繁体。不追查变体拼写。

### 7.3 误判

- 向本人显示匹配的词及其位置，这是其自己的文字。
- 本人可以修改，或通过联系方式反映。管理员将该词加入 `allow` 后，即可重新公开。
- `flag` 用于含义取决于上下文的词。
- 更改词表不会重新检查已有的公开页面，因此新增一个词不会意外使整个网站下线。

### 7.4 外部服务与图片

本阶段不使用、也不开发任何外部服务。

- **文字服务**会把用户写的内容发送给第三方。Google 的 Perspective API [将于 2026 年 12 月 31 日终止](https://perspectiveapi.com/)。OpenAI 的[审核接口](https://developers.openai.com/api/docs/guides/moderation)免费，支持文字和图片，但没有说明支持哪些语言。
- **图片在公开之前不检查**，由举报覆盖。相对于 Apple 的原文，这是最薄弱的一点，在此说明以免意外（所有者问题 2）。
- 若日后增加服务，它将是一项站点设置，默认关闭，只用于公开页面，在隐私政策中列明，并由后台渲染调用，从不由保存操作调用。

### 7.5 成本

对已在内存中的文字扫描一遍，不查询数据库。预算为每 1 MiB 文字 5 毫秒，在切片 5 中用基准测试测量。只有重新生成公开渲染时才检查页面。50,000 个私有页面没有任何成本。

## 8. 条款、规则与联系方式

| | 已有 | 缺少 |
|---|---|---|
| 条款和隐私政策的链接 | `legal.termsUrl`、`legal.privacyUrl` | – |
| 注册时同意 | 有，设置链接后生效，邮件验证码注册也包括在内 | – |
| 通过邀请、单点登录或管理员创建的用户同意条款 | 只有设置了 `legal.version` 才会要求：在同意之前，每个请求都返回 `403 terms_required` | 管理后台没有说明这一点。设置了链接而没有版本时将给出提示 |
| 定义并禁止不良内容的条款 | 条款文字由运营者提供 | 应用内的**内容规则**，位于 `/rules`，供条款引用 |
| 公布的联系方式 | 无 | **`legal.contact`**：邮箱地址或 `https` 页面 |

- **`legal.contact`** 显示在登录表单下方、账号菜单的帮助项、`/rules`、举报页面以及每条 `moderation_notice` 中。当它为空，且开放注册或存在公开空间时，状态页会给出提示。
- **官方服务器**在提交审核之前：设置两个链接、版本和联系方式；条款包含以下规则；向两家商店提供支持地址，以及带有共享空间和公开页面的演示账号。

内容规则，在所有服务器上相同：

> **内容规则**。请勿发布或共享：涉及未成年人的性内容；色情内容；威胁、骚扰或欺凌；因身份而针对他人的仇恨内容；宣扬暴力或自我伤害，或提供其方法；他人的隐私信息；垃圾信息、欺诈或恶意软件；你无权使用的内容；其他违反法律的内容。违反规则的内容可能被下线，违反规则的账号可能被停用。如发现问题，请使用页面或用户处的「举报」。

> **Content rules.** Do not publish or share: sexual content involving minors; pornography; threats, harassment or bullying; hatred against people for who they are; praise of or instructions for violence or self-harm; other people's private information; spam, fraud or malware; content you have no right to use; anything else that is against the law. Content that breaks these rules can be taken down, and accounts that break them can be disabled. Report a problem with "Report" on the page or the person.

## 9. 契约

仅限账号模式；单用户模式对所有这些路由返回 `404`。令牌得到 `403 token_scope`，以他人身份查看时得到 `403 view_as_read_only`。传输格式沿用反馈中的 `organisation` 拼写。

### 9.1 路由

| 路由 | 访问权限 | |
|---|---|---|
| `POST /api/reports` | 已登录 | `{"to"?, "target": {"kind", "space"?, "page"?, "user"?}, "category", "text"?}` → `201 {"id", "to", "respondHours"}` |
| `POST /api/public/reports` | 公开，验证码 `report` | `{"page": "/p/handbook/intro", "category", "text"?, "email"?, "lang"?, "captcha"}` → `202 {"received": true, "respondHours"}` |
| `GET /api/account/blocks` | 已登录 | `{"blocks": [{"user": {"id", "username", "name"}, "created"}]}` |
| `PUT /api/account/blocks/{user}` | 已登录 | `200 {"block", "shared": [{"id", "name", "canLeave", "canRemove"}]}`；重复调用仍为 `200` |
| `DELETE /api/account/blocks/{user}` | 已登录 | `204` |
| `GET /api/admin/reports?state=&from=members\|public&category=&cursor=` | 任一举报权限 | `{"items": [Report], "next"}`，最新在前，每页 50 条 |
| `GET /api/admin/reports/{id}` | 同上 | 举报，含 `entries`、`copies`、`earlier` |
| `GET /api/admin/reports/{id}/copies/{n}` 和 `…/copies/{n}/files/{m}` | 同上 | 副本；图片 |
| `PATCH /api/admin/reports/{id}` | 同上 | `{"held": bool}` |
| `POST /api/admin/reports/{id}/close` | 同上，以及每项措施自身的权限 | `{"actions": ["unpublish_page"], "note": "…"}` → 该举报 |
| `POST`、`DELETE /api/admin/spaces/{space}/pages/{id}/takedown` | `tenant.spaces.manage` | `{"reason"}`；`204`。与空间的下线相同，但针对一个页面 |

```json
{"id": "019a…", "kind": "public_page", "state": "open", "category": "spam", "count": 4,
 "title": "Intro", "url": "/p/handbook/intro", "space": {"id": "6FAVM4ZE32", "name": ""},
 "person": {"id": "01JD…", "username": "tang", "name": "Tang"}, "organization": null,
 "created": "…", "last": "…", "due": "…", "held": false, "outcome": null}
```

- 公开页面的 `space.name` 为空：空间的内部名称不公开。`person` 为历史中最后更改该页面的人、空间的第一位所有者，或被举报的用户。
- `text` 最多 2,000 个字符，`note` 最多 1,000 个。采取任何措施都必须填写 `note`，对方会看到。
- `earlier` 按结果统计此前关于同一人的举报数量。
- `email` 只向站点管理员显示。
- 变更的答复：`GET /api/auth/providers` 和 `GET /api/settings` 增加 `contact`；`GET …/publishing` 增加 `withheld: [{"id", "title", "words"}]`，其页面增加 `takenDown: {"at", "reason"} | null`。

### 9.2 错误

| 代码 | 状态 | 情况 |
|---|---|---|
| `invalid` | 400 | 未知的类型或类别；`other` 没有说明；举报自己；措施与类型不符 |
| `not_found` | 404 | 调用者看不到的对象，或未公开的页面。所有情况答复相同 |
| `captcha_failed` | 400 | 与其他地方相同 |
| `rate_limited` | 429 | 第 5.4 节，附 `Retry-After` |
| `content_refused` | 422 | `{"field", "words"}`，最多 5 个词 |
| `page_taken_down` | 409 | 公开一个已被下线的页面；`{"reason"}` |
| `blocked_person` | 409 | 添加调用者已屏蔽的人 |
| `blocks_full` | 409 | `{"limit": 1000}` |
| `still_public` | 409 | 组织在页面仍对外提供时关闭举报 |
| `conflict` | 409 | 举报已经关闭 |

### 9.3 设置

| 键 | 类型 | 层级 | 默认值 | 下级规则 |
|---|---|---|---|---|
| `moderation.filter` | 选项 `off` < `flag` < `refuse` | S、T | `refuse` | `tighten` |
| `moderation.words` | 文档 `{"refuse", "flag", "allow"}`，各最多 1,000 条 | S、T | 空 | `allow` |
| `moderation.publicReports` | 布尔 | S、T | 开启 | `allow` |
| `moderation.respondHours` | 数值，1 至 720 | S、T | 24 | `allow` |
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
- **审计**：`report_received`（没有操作者和地址，只有 ID、类型、类别、处理者、是否登录）、`report_viewed`、`report_closed`（措施、说明）、`report_held`、`page_taken_down`、`page_takedown_lifted`、`profile_cleared`。已有的措施同时保留自己的记录。`report_closed` 和 `profile_cleared` 属于敏感操作。
- **通知：**

| 类型 | 接收者 | 内容 |
|---|---|---|
| `report_received` | 最多 50 名处理者 | `{"to", "count"}` |
| `report_closed` | 举报人 | `{"kind", "title", "action": bool}` |
| `moderation_notice` | 当事人，或空间的所有者 | `{"actions", "kind", "title", "category", "note", "contact"}` |
| `publishing_withheld` | 空间的所有者 | `{"space", "page", "title", "words"}` |

  `unpublish_space` 沿用现有的 `publishing_taken_down`，不使用 `moderation_notice`。
- **邮件**：`report_received`、`report_update`（发给未登录的举报人：已收到、已关闭）、`moderation_notice`。使用固定文字，经发件队列发送，遵守现有的每地址限制。

## 10. 数据表

直接修改 `internal/store/schema.sql`。产品尚未发布，因此没有迁移。

```sql
-- 一个举报：一个对象，以及向同一处理者举报它的所有人。
-- space_id、page_id 和 person 没有外键：举报的保留时间长于它们。
CREATE TABLE reports (
  id            TEXT COLLATE "C" PRIMARY KEY,            -- 按时间排序，与 feedback 相同
  to_kind       TEXT COLLATE "C" NOT NULL CHECK (to_kind IN ('organisation', 'site')),
  tenant_id     TEXT COLLATE "C" NOT NULL REFERENCES tenants(id), -- 处理者所属（默认租户：站点）
  source_tenant TEXT COLLATE "C" NOT NULL DEFAULT '',    -- 被举报公开页面所属的组织
  kind          TEXT COLLATE "C" NOT NULL CHECK (kind IN ('public_page', 'page', 'space', 'person')),
  space_id      TEXT COLLATE "C" NOT NULL DEFAULT '',
  page_id       TEXT COLLATE "C" NOT NULL DEFAULT '',
  person        TEXT COLLATE "C" NOT NULL DEFAULT '',
  target_key    TEXT COLLATE "C" NOT NULL,               -- 处理者、类型和各 ID 合成的字符串
  title         TEXT COLLATE "C" NOT NULL DEFAULT '',
  category      TEXT COLLATE "C" NOT NULL,               -- 第一条记录的类别；child_safety 优先
  entries       BIGINT NOT NULL DEFAULT 1,
  last_at       BIGINT NOT NULL,
  due_at        BIGINT NOT NULL,
  state         TEXT COLLATE "C" NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  actions       TEXT COLLATE "C" NOT NULL DEFAULT '',
  note          TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_by     TEXT COLLATE "C" NOT NULL DEFAULT '',
  closed_at     BIGINT NOT NULL DEFAULT 0,
  held          BIGINT NOT NULL DEFAULT 0,
  expires       BIGINT NOT NULL DEFAULT 0,               -- 待处理或保留时为 0
  created       BIGINT NOT NULL
);
CREATE UNIQUE INDEX reports_open ON reports(target_key) WHERE state = 'open';
CREATE INDEX reports_target ON reports(target_key, id DESC);
CREATE INDEX reports_list ON reports(to_kind, tenant_id, state, id DESC);
CREATE INDEX reports_source ON reports(source_tenant, state, id DESC) WHERE source_tenant <> '';
CREATE INDEX reports_person ON reports(person, id) WHERE person <> '';
CREATE INDEX reports_expires ON reports(expires) WHERE expires > 0;

-- 一名举报人提交的内容。未登录且未留邮箱时，user_id 和 email 为 ''。
CREATE TABLE report_entries (
  id        TEXT COLLATE "C" PRIMARY KEY,
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  user_id   TEXT COLLATE "C" NOT NULL DEFAULT '',
  email     TEXT COLLATE "C" NOT NULL DEFAULT '',
  lang      TEXT COLLATE "C" NOT NULL DEFAULT '',
  category  TEXT COLLATE "C" NOT NULL,
  body      TEXT COLLATE "C" NOT NULL DEFAULT '',
  created   BIGINT NOT NULL
);
CREATE INDEX report_entries_report ON report_entries(report_id, id);
CREATE INDEX report_entries_user ON report_entries(user_id, id) WHERE user_id <> '';

-- 被举报内容当时的样子：html（公开页面）、markdown（页面）或 facts（JSON）。
CREATE TABLE report_copies (
  report_id TEXT COLLATE "C" NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  n         BIGINT NOT NULL,
  rev       TEXT COLLATE "C" NOT NULL DEFAULT '',
  format    TEXT COLLATE "C" NOT NULL CHECK (format IN ('html', 'markdown', 'facts')),
  body      TEXT COLLATE "C" NOT NULL,
  files     TEXT COLLATE "C" NOT NULL DEFAULT '[]',      -- [{name, type, bytes, file}]；未保留时 file 为 ''
  created   BIGINT NOT NULL,
  PRIMARY KEY (report_id, n)
);

CREATE TABLE person_blocks (
  user_id TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked TEXT COLLATE "C" NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created BIGINT NOT NULL,
  PRIMARY KEY (user_id, blocked),
  CHECK (user_id <> blocked)
);
CREATE INDEX person_blocks_blocked ON person_blocks(blocked);
```

`publish_takedowns` 增加 `page_id`（`''` 表示整个空间），主键改为 `(space_id, page_id)`，现有的读取处增加 `page_id = ''`。`PublicPages`、`PublicPageBySlug`、`PublicSlugOf` 和 `AnyPublicPage` 排除已下线的页面，因此页面、附件及其 GitHub Pages 副本会一并移除。

**成本**。提交举报是一次按唯一索引进行的插入或更新，加上一次读取文件制作副本。列表是一个索引的一段范围。屏蔽在添加成员时是一次主键查找，在搜索用户时是每行结果一次。其他请求没有新增工作。每日清理读取 `reports_expires`。文件先于记录写入，没有记录引用的文件会被清理，与反馈相同。

`PurgeUserData` 需要显式删除一个人两个方向的屏蔽，因为彻底删除会保留 `users` 中的行。

## 11. 界面

触屏上的控件至少 44 px；375 px 下没有横向滚动；手机上的对话框为底部面板，与反馈对话框相同。

| 界面 | 375 | 768 | 桌面 |
|---|---|---|---|
| **举报对话框**。从页面的「…」菜单、成员行菜单、空间菜单和 `invite` 通知打开 | 底部面板；类别为整行；按钮固定在底部 | 对话框，512 px | 对话框，512 px |
| **`/report?page=…`**，供未登录的访客使用，位于应用主机 | 单列，边距 16 px | 居中，480 px | 居中，480 px |
| **屏蔽对话框**，以及之后的共同空间列表 | 底部面板；每行一个空间，按钮在名称下方 | 对话框 | 对话框 |
| **设置 → 已屏蔽的用户** | 列表行，带「取消屏蔽」 | 相同 | 相同 |
| **管理后台 → 举报**，位于「反馈」之后 | 先列表，再以单独页面显示举报；关闭按钮固定在底部 | 先列表，再单独页面 | 左侧列表，右侧举报 |
| **发布面板** | 「未显示」分组，附原因 | 相同 | 相同 |
| **`/rules`** | 阅读栏 | 相同 | 相同 |

中文公开页面的页脚为「使用 PetalBook 制作 · 举报此页面」（英文页面为「Made with PetalBook · Report this page」）。它是普通链接：公开页面不允许表单或脚本，其专用主机也不提供其他内容。GitHub Pages 上的页面没有此链接，因为由 GitHub 托管。

文案（`copy.zh-CN.md` 新增术语：report 举报、block 屏蔽、content rules 内容规则）：

| | en-US | zh-CN |
|---|---|---|
| 菜单 | Report… | 举报… |
| 标题 | Report this page / space / person | 举报此页面 / 空间 / 用户 |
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
| 发送对象 | Goes to: administrators of {org} / this site's administrators | 发送给：{org}的管理员 / 本站点的管理员 |
| 隐私 | A copy of this page is sent with the report. The administrators see your name. The person you report does not. | 举报会附上此页面的副本。管理员可以看到你的姓名，被举报的人看不到。 |
| 儿童安全 | Reports of this kind go to the site's administrators. | 此类举报会发送给站点管理员。 |
| 提交 | Send report | 提交举报 |
| 已提交 | Report received. The administrators aim to review it within {n} hours. | 已收到举报。管理员会尽量在 {n} 小时内处理。 |
| 访客邮箱 | Email (optional). Used only to tell you the result. | 邮箱（可选）。仅用于告知处理结果。 |
| 过多 | Too many reports right now. Write to {contact}. | 当前举报过多，请联系 {contact}。 |
| 关闭，有措施 | Your report of "{title}" was reviewed. Action was taken. | 你对「{title}」的举报已处理，并已采取措施。 |
| 关闭，无措施 | Your report of "{title}" was reviewed. No breach of the content rules was found. | 你对「{title}」的举报已处理，未发现违反内容规则的情况。 |
| 屏蔽 | Block {name}? | 屏蔽 {name}？ |
| 屏蔽，个人主场 | {name} will not be able to find you or add you to spaces. {name} is not told. | {name} 将无法找到你，也无法将你加入空间。对方不会收到通知。 |
| 屏蔽，组织 | In {org}, {name} can still add you to spaces and edit the same pages. To raise a problem there, report it. | 在{org}中，{name} 仍可将你加入空间，并编辑相同的页面。如需反映问题，请使用举报。 |
| 共同空间 | You still share these spaces with {name}: | 你与 {name} 仍共同使用以下空间： |
| 取消屏蔽 | Unblock | 取消屏蔽 |
| 拒绝公开 | This text cannot be made public. It contains: {words}. Change it and try again, or write to {contact} if this is a mistake. | 此内容无法公开，其中包含：{words}。请修改后重试；如认为判断有误，请联系 {contact}。 |
| 拒绝名称 | This name cannot be used. Choose another one. | 此名称无法使用，请更换。 |
| 未显示 | "{title}" is not shown publicly. The latest version contains: {words}. | 「{title}」当前未公开显示。最新版本包含：{words}。 |
| 已下线 | An administrator took this page down: {reason} | 管理员已将此页面下线：{reason} |
| 告知 | An administrator took action on "{title}": {action}. Reason: {category}. {note} To object, write to {contact}. | 管理员对「{title}」采取了措施：{action}。原因：{category}。{note} 如有异议，请联系 {contact}。 |
| 管理后台 | Reports; Open; Closed; Overdue; From members; Public pages; Hold | 举报；待处理；已关闭；已超时；来自成员；公开页面；保留 |
| 副本 | Copy made {time}. The page may have changed since. | 副本保存于 {time}，此后页面可能已更改。 |
| 关闭 | Close report… / No action | 关闭举报… / 不采取措施 |
| 说明 | Note to the person. They will read it. The reporter is not named. | 给对方的说明。对方会看到此内容，但不会看到举报人。 |

没有设置联系方式时，省略包含 `{contact}` 的分句。

## 12. 威胁

| 威胁 | 应对 |
|---|---|
| 多人集中举报以使页面被移除 | 无论数量多少，都不会自动移除。一个对象只有一个举报 |
| 未登录的大量举报 | 验证码、每地址和全服务器限制、每名处理者每小时一封邮件 |
| 用副本占满磁盘 | 每个版本一份，每个举报 5 份，总量上限 2 GiB |
| 通过举报读取无权阅读的内容 | 举报时必须能阅读该对象；其他情况一律返回相同的 `404` |
| 站点管理员通过举报阅读私人笔记 | 副本就是举报人能阅读的内容，处理时不打开任何空间。公开页面的副本为公开渲染，不含私有链接 |
| 副本中的脚本或跟踪 | 沙箱、无脚本、不从外部加载；Markdown 以纯文本显示 |
| 查出举报人 | 告知、审计日志和向当事人显示的内容中都没有。管理员仍可能告诉对方；对话框说明管理员能看到姓名 |
| 组织掩盖关于其公开页面的举报 | 页面对外提供期间不能关闭 |
| 管理员处理自己的举报 | 不出现在其列表中 |
| 下线后重新公开 | 拒绝：下线记录单独保存。可以复制成新页面，应对方式是下线整个空间 |
| 利用 `/api/public/reports` 给陌生人发邮件 | 固定文字，不含提交者的内容，并遵守现有的每地址限制 |
| 查明自己是否被屏蔽 | 在个人主场可以推测。接受 |
| 用屏蔽对抗组织 | 在组织内无效 |
| 用变体拼写避开词表 | 接受：由举报覆盖 |
| 副本中保留了违法图片 | 在主动显示之前隐藏，阅读受审计。运营者需要制定向主管机关报告的书面流程；这是法律事务，不是功能 |

## 13. 测试

每项都从失败的测试开始。存储层测试在 SQLite 和 PostgreSQL 上运行。

- **访问**：每种类型分别由成员、非成员、其他组织的人、未登录者、令牌、以他人身份查看者测试。所有无法阅读的情况返回相同的 `404`。新路由加入路由权限测试和隔离测试。
- **副本**：页面被更改、取消公开、删除，空间被彻底删除后，副本仍在。个人空间公开页面的副本不包含其链接到的私有页面的标题或路径。处理举报从不调用 `Acquire`。
- **合并**：对同一对象同时提交 100 次举报，得到一个待处理举报、正确的数量，每名处理者一条通知。以「不采取措施」关闭后，未登录者的重复举报不会新开。
- **处理者**：组织永远看不到其他组织或站点的举报；关于其唯一管理员的举报转给站点；`child_safety` 转给站点；`still_public`。
- **保密**：没有任何通知、邮件或审计记录指明举报人。
- **措施**：缺少自身权限的措施被拒绝，举报保持待处理；`disable_account` 要求重新验证身份；两名管理员同时关闭时只关闭一次。
- **下线页面**：页面、附件、重定向、站点地图、列表和 GitHub Pages 副本都消失；取消公开再重新公开不会恢复；其他页面保留。
- **屏蔽**：单个和批量添加、试运行、搜索；添加过程中进行的屏蔽；在组织内和管理后台中无效；彻底删除任一方；账号导出。
- **过滤**：必须通过的文字表（医学、法律和地名，两种语言）与必须拒绝的一样长；全角和零宽形式；保存公开页面成功而其新版本不显示；来自远程仓库的推送也检查；私有页面和共享页面从不传入。
- **保留**：到期、保留、无主文件、删除和合并组织。
- **网页**：两种语言完整；每个界面在 375、768 和 1280 下没有横向滚动；用键盘和屏幕阅读器完成举报对话框；未登录的举报页面在 Firefox 和 WebKit 中可用。

## 14. 切片

在 #205 和 #330 合并之后进行。每个切片在 Core（契约、网页、模拟数据）和服务端各有一次改动，可以单独发布。顺序上优先完成商店检查的内容。

1. **联系方式与规则**。`legal.contact`、`/rules`、管理后台的两条提示。Core：`docs/api.md`、`docs/design/copy*.md`、`web/src/pages/RulesPage.tsx`、`web/src/components/auth/AuthLayout.tsx`、`web/src/App.tsx`、`web/src/i18n/moderation*`。Server：`internal/settings/registry.go`、`internal/api/settings.go`、`internal/api/signin.go`。
2. **已登录用户的举报与管理后台**。数据表、副本、用已有措施关闭、`clear_profile`、通知、邮件、清理。已登录用户在此切片即可举报公开页面；在切片 4 之前，只能随空间一起下线。Core：`client/userstate/notifications.go`、`web/src/components/moderation/`、`web/src/components/admin/ReportsPanel.tsx`、`adminNav.tsx`、`PageMenu.tsx`、`MembersPanel.tsx`、`web/src/i18n/notify/`。Server：`internal/store/reports.go`、`internal/moderation/`、`internal/api/reports.go`、`internal/spaces/reports.go`（清理）、`internal/authz/keys.go`、`internal/auditlog/kinds.go`、`internal/notify/notify.go`、`internal/mail/templates.go`、`internal/store/userdelete.go`、`tenants.go`、`tenantmove.go`。
3. **屏蔽与搜索用户**。Core：`web/src/components/settings/BlockedPanel.tsx`、`sections.ts`、`AddPeopleDialog.tsx`。Server：`internal/store/blocks.go`、`people.go`、`spaces.go`（`AddMember`）、`internal/spaces/members.go`、`batch.go`、`accountexport.go`、`internal/api/blocks.go`。
4. **公开页面：访客举报、下线单个页面**。Core：`engine/publish/theme.go`（页脚）、`web/src/pages/ReportPage.tsx`、`PublishingPanel.tsx`。Server：`internal/api/publicreports.go`、`internal/store/publish.go`、`internal/pubsite/`（页脚地址计入渲染指纹，因此页面会重新渲染一次）、`internal/settings/captcha.go`、`registry.go`。
5. **过滤**。Core：`PublishingPanel.tsx`、`ProfileDialogs.tsx`、设置页面。Server：`internal/moderation/filter.go`、`words/`、`internal/pubsite/render.go`、`manage.go`、`pages.go`、`internal/auth/`（名称）、`internal/api` 中空间的处理函数。

提交含有公开或共享内容的应用审核之前，切片 1 至 5 都必须完成。切片 3 和 4 互不依赖。

**本阶段不包括**：评论和提及、图片检查、外部服务、应用内申诉（使用联系方式）、按数量自动采取措施、统计，以及对组织的举报。

## 15. 需要所有者决定的问题

1. **官方服务器上由谁答复举报，多快答复？** 这个数字会显示给每位举报人。建议：24 小时，周末也包括在内；两位开发者都作为站点管理员接收邮件，并使用一个共用的联系地址。如果周末无法做到，应改为 72 小时；对审核人员而言，未兑现的承诺比较长的时限更糟。
2. **以词表作为过滤方法、图片只靠举报，是否足够？** 建议：首次审核时足够；没有内容离开服务器，按我们的理解，两家商店的文字允许这样做。另一种做法是把官方服务器公开页面的文字和图片发送给外部审核服务。它能覆盖图片，代价是隐私政策中多一个第三方，并且日后可以在不改变本设计的情况下增加。
3. **个人主场的用户是否仍可以用两个字母找到所有人？** 建议：不可以。`people.homeSearch` 默认为 `known`：只能找到已经共同使用空间的人，或输入完整用户名或邮箱的对应用户。组织保持不变。把个人主场当作通讯录的家庭或社团服务器可以设为 `all`。
