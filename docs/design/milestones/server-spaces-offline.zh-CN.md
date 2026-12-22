# 服务器空间离线：构建设计

[English](server-spaces-offline.md) | 简体中文

状态：提案，2026-12-21。这里的内容都还没有实现。本文把
[apps.md §9.3](../apps.md#93-then-after-s-server-spaces-offline-on-desktop)
变成可以动手构建的计划。它是负责人 2026-12-20 定下的 App 顺序中的第 2 步：
（1）合并在开的拉取请求并发布 Core；（2）服务器空间的离线副本；（3）原生
App 登录；（4）桌面外壳。apps.md 的所有决定都保留，只改 §9.3 的一个细节，
理由见 §1：写入发送的是一组文件，而不是 Git bundle。

依赖的已有部分：

- 只含客户端的引擎（E1）；
- 一个引擎服务多个空间（local-spaces.md）；
- 与个人仓库的双向同步（`Space.Sync`，`engine/space/sync.go`）；
- 按页三方合并（`engine/merge`）；
- `gitstore.Store` 接口；
- 部分克隆与附件缓存（storage-and-sync.md §4.5）；
- `--app-launch` 与 `--git`。

负责人已决定、本文直接采用的：

- App 中的服务器空间必须能离线使用（apps.md §13，2026-12-03）。
- 离线只属于 App；网页不保留副本（apps.md §1）。
- 离线数据不由 App 加密，退出登录时清除；管理员可以按组织允许或禁止离线
  副本（2026-11-23）。
- App 不带管理功能；崩溃报告只在用户按下按钮时发送；Linux 进入首个发布。
- 每个平台都要符合其商店和系统规则（2026-12-21；见本文 §10）。

下文用语：**副本**指保存在设备上的服务器空间；**服务器**指官方服务器；
**设备**指用户电脑上的引擎；**tip** 指服务器上该空间分支所指向的提交。

## 1. 传输方式

### 1.1 选择

| | 设备如何读 | 设备如何写 | 优点 | 缺点 |
|---|---|---|---|---|
| A. 直接访问托管方远端 | 用用户自己的凭据克隆 GitHub | 推送到 GitHub | 服务器无需改动 | 没有远端的空间做不到；绕过服务器的权限、校验、配额和作者规则 |
| B. 双向 Git smart HTTP | `upload-pack` | `receive-pack` | 标准工具；几乎整套复用 E2 | 推送会绕过写入路径直接写仓库（没有日志、索引、校验、配额、作者检查）。只允许快进的推送会和服务器自己的提交赛跑：一个繁忙的空间里，网页上每隔几秒就有人写，设备的推送可能被一次又一次拒绝。客户端的合并提交和客户端填写的作者字段也会进入服务器历史 |
| C. Git 读，文件写（**选定**） | `upload-pack`（只读、协议 v2、部分克隆） | `POST …/apply`：在服务器发出过的某个提交之上发送改动的文件 | 读取标准且便宜。每次写入都走和网页相同的写入路径，由服务器在空间锁内合并，繁忙空间不会让设备饿死。服务器历史保持线性，提交由服务器生成 | 要构建并保护两条路由 |
| D. 只用页面级 API（类似已删除的网页 4.1 的变更流） | 某个游标之后变化页面的 JSON | JSON 写入 | 设备上不需要 Git，适合手机 | 没有共同历史，因而没有真正的合并基点和本地历史；在 E2 之外又多一套同步设计；服务器需要游标表（4.1 的索引 v10 正因此被删除） |

**决定：C。** 对 apps.md §9.3 的两处修改：

1. **写入发送文件，而不是 Git bundle。** bundle 会在任何检查之前就把设备
   制造的对象放进空间仓库。由于 `safegit.go` 禁止 `gc` 和 `prune`，这些对象
   永远不会被清除。解析来自设备的 pack 也是这里毫无收益的攻击面。改为发送
   普通文件后，服务器在 Git 接触任何东西之前就检查大小、路径和 UTF-8，然后
   像网页保存一样通过写入路径写出自己的 blob。设备自己的提交 id 从不离开
   设备。
2. **两边都合并，服务器的版本保留在原页面。** 设备在发送之前，先把抓取到的
   内容合并进自己的改动（E2 的 join 步骤），因此通常情况下服务器只需写入。
   只有当服务器的 tip 在设备抓取之后、apply 之前移动了，服务器才合并。它在
   空间锁内合并，所以 apply 不会输掉竞争。两边都以服务器的版本为"ours"
   （§2）。

D 作为保留路由，留给没有 Git 的手机（§8），现在不实现。

### 1.2 读：Git smart HTTP，只抓取

- `GET /api/app/git/{space}/info/refs?service=git-upload-pack` 与
  `POST /api/app/git/{space}/git-upload-pack`。服务器通过 `gitstore` 的
  runner 运行 `git upload-pack --stateless-rpc`，带
  `GIT_PROTOCOL=version=2`。`safegit.go` 新增一种允许的形式，标注"added:
  为空间成员的设备提供抓取"，并允许 `-c` 键
  `uploadpack.allowFilter=true`、`uploadpack.allowAnySHA1InWant=true`（按需
  抓取会按 id 请求 blob）和 `uploadpack.hideRefs=refs/petalbook`。
  `transfer.hideRefs` 同时隐藏标签。设备只看到一个引用：空间的分支。
- `git-receive-pack` 回答 `403 read_only_transport`。Git 上没有其他写入
  途径。
- **认证。** Git 在 `401` 质询后发送 HTTP Basic。密码是凭据（§5.1），用户
  名被忽略。引擎已经通过环境变量把 https 令牌交给 Git（`gitstore/cred.go`），
  所以设备上不需要新的凭据代码。服务器像判断 `/api` 上的 bearer 令牌一样判断
  每个请求。每个请求都受用户在该空间的 `SpaceRead` 和组织开关（§3.4）约束。
- **部分克隆。** 设备用 `--filter=blob:none` 克隆，检出时一次批量抓取 tip
  的 blob。旧版本在在线时按需抓取。离线时，历史只显示内容在设备上的版本。在线
  时窗口显示服务器自己的网页，那里有完整历史，所以这代价很小。
- **服务器自己的克隆可能是部分的**（3.1）：tip 总是完整的，但旧 blob 可能
  缺失。它的 `upload-pack` 绝不能替设备去托管方按需抓取。服务器以
  `GIT_NO_LAZY_FETCH=1` 运行它（**待验证**：服务器所带 Git 的版本是否支持，
  以及缺失对象时是否给出干净的错误）。设备只会在那个旧版本上抓取失败，并像
  服务器一样报告为 `not_cached`。
- **权限只到空间一级。** Git 抓取无法在树内部过滤，所以副本依赖"读权限按
  空间划分"，现在正是如此。如果将来加入按文件夹或按页面的权限，这类空间必须
  拒绝副本。这条作为对那个未来设计的约束记录在此。

### 1.3 写：`apply`

分两个请求，这样大的附件可以重试而不必重发文本：

1. **`PUT /api/app/blobs/{sha256}`**：一个非页面文件（附件）的新内容或改动
   内容，大小不超过组织的单文件上限。服务器在 `DATA/staging/<person>/` 保留
   24 小时。调用是幂等的：重复上传回答 `200`、无正文；`HEAD` 可以查询某个
   blob 是否已暂存。暂存按人限额（同时最多 1 GiB），apply 之前不计入配额。
   清理任务删除超过 24 小时的暂存。
2. **`POST /api/app/spaces/{space}/apply`**：

```json
{"change": "01JG…", "base": "9c41…40 位十六进制", "files": [
  {"path": "Tang/暮雪.md", "id": "01JD3K8Q7Z", "baseBlob": "3b18…", "data": "---\nid: 01JD3K8Q7Z\n…"},
  {"path": "assets/01JD3K8Q7Z/photo.jpg", "sha256": "…"},
  {"path": "Old/note.md", "delete": true, "baseBlob": "77aa…"}]}
```

- `change` 是设备为每次 apply 生成的 id。服务器把 `(space, person, change) →
  回答` 记录 7 天（表 `app_applies`）。重复的 `change` 得到记录下的回答且不写
  任何东西，所以丢失的回答不会导致重复写入。
- `base` 是设备合并时用的 tip，即服务器发出过的某个提交。它必须是当前 tip
  的祖先（`IsAncestor`），否则回答 `409 base_unknown`，设备重新抓取、重新
  合并。
- 页面以完整文本发送，服务器从不读取设备的对象。`baseBlob` 是该文件在
  `base` 时的 Git blob id。服务器用 `BlobIDAt(base, path)` 核对，这不需要读
  内容，所以设备无法声称一个它没有过的基点。
- **快速路径：** tip 仍是 `base` 时，文件原样写入。
- **合并路径：** tip 已移动时，服务器用 `engine/merge` 对请求中的页面做三方
  合并：基点是 `base` 时的文件，ours 是 tip，theirs 是设备的版本。服务器的
  部分克隆缺少的基点内容用一次 `EnsureBlobs` 取回；取回失败则回答
  `503 unavailable`，不写任何东西。冲突副本按 §2 生成。
- **每次 apply 一个提交**，在回答之前提交：作者是该用户，提交者是服务，和
  所有写入一样。主题为 `Offline changes`，附通常的改动页面列表，并加一个
  trailer：`PetalBook-Via: offline`。trailer 不带设备名称，因为历史可能被推
  送到 GitHub。跟随远端的空间在回答前推送，和所有写入一样。远端不可达时回答
  `503 unavailable`，不应用任何东西，设备保留它的改动。
- **写入之前的检查**（任一失败即 `400`/`403`/`413`/`507`，不写任何东西；
  apply 要么全部成功，要么完全不写）：
  - 只允许普通文件（mode `100644`）：不允许符号链接、子模块、可执行文件、
    `.git*` 或 `..`；
  - 不允许 `.petalbook/` 下的路径（§2.4）；
  - 页面必须是有效 UTF-8，`id` 与请求中的 `id` 一致；
  - 不允许两个路径只差大小写；
  - 每个文件不超过单文件上限；
  - 整个 apply 不超过空间、个人和组织的配额（`internal/quota`）；
  - 每次 apply 最多 10,000 个文件、64 MiB 页面文本（更大的改动集由设备拆成
    多次 apply，每次都是原子的）。
- **回答：** `200 {"tip": "…", "conflicts": [Conflict…], "written": n}`。
  conflict 的形状与引擎同步的 `result` 相同（docs/api.md "Your own
  repository"），所以网页对两种同步显示同一种提示。
- **服务器上的草稿从不被碰。** apply 改动的页面若有服务器草稿，该草稿会像任何
  保存之后一样变为过期（stale），用户打开页面时看到两个版本（"永不隐式丢弃
  草稿"）。

### 1.4 一次同步的步骤（设备）

1. **冲刷。** 提交副本中待提交的内容，包括用户在该副本中的本地草稿（副本上
   设备只保存这个人的草稿）。
2. **Heads。** 每个账户一次调用，查明哪些副本的 tip 移动了（§5.2）。
3. **抓取** 每个移动了的副本的 tip `T`（协议 v2，带过滤）。
4. **合并。** 没有本地改动时，对有差异的文件快进工作树和索引。有本地改动时，
   把它们与 `T` 合并（E2 的 join），双方改了同一部分时保留服务器的版本（§2）。
   合并后的本地 tip 记作 `L`。
5. **Apply** `diff(T, L)`，`base = T`：先传 blob，再 apply。
6. **收尾。** 抓取回答中的 tip `T'`。如果切出之后本地没有新的写入，`T'` 的
   树等于 `L` 的树（快速路径），或在其基础上有增加（合并路径）。分支移到
   `T'`。切出之后的编辑通过一次合并带过去：基点 `L`，ours `T'`，theirs 本地
   tip。已发送的本地提交变为不可达。它们很小（文本），也不运行 `gc`；重新
   克隆的副本是紧凑的。
7. **被拒绝**（配额、权限、校验）：副本保持 `L`，其中已经包含服务器的改动。
   空间标记为"有改动未发送"并给出原因，只在有新改动或手动时重试。

因此设备的历史就是服务器的历史，加上至多还未发送的本地提交。提交 id 与服务器
一致，所以 `base` 总是一个真正共有的提交。

### 1.5 与服务器模型的契合

- **提交。** apply 是普通的写入。日志、后台提交器、合并提交（group commit）
  和打包（`Maintain`）都不变。
- **`baseRev`。** 页面的 `rev` 就是它的 blob id，`baseBlob` 是同一个值，所以
  apply 是 `baseRev` 规则的多页形式。网页在冲突时回答 `409 conflict` 并让用户
  选择；apply 则合并并保留两个版本，因为此时没有人在屏幕前。
- **链接改写。** 设备上的重命名已经用同一套引擎代码改写了设备副本中的链接，
  服务器不会再改写 apply 发来的文本。它只改写 apply 没有发送、却指向被 apply
  重命名的页面的链接，与网页上的重命名相同。

### 1.6 规模与服务器负载

- **一个人多台设备。** 每台设备的稳定开销是：App 打开期间每分钟一次 heads
  调用（一次状态数据库查询读该人的成员关系，tip 从内存读）。只有 tip 移动了
  的副本才抓取，开销与改动量成正比。
- **大空间的首次复制**（50,000 页，约 192 MB 文本）是最贵的请求：
  `upload-pack` 要清点 tip 的每个对象和历史中的树。服务器目前没有可达性位图
  （bitmap）。在 O2 用 Openlab（Slurm，一个 50,000 页的空间）测量，对比有无
  `repack --geometric=2 -d --write-midx --write-bitmap-index`。只有位图能把
  时间减半或更好时，才在 `safegit.go` 中允许这种形式。在那之前有全站的并发
  `upload-pack` 进程上限（默认核数的一半，至少 2），另加每人 2 个。超出上限
  时回答 `429` 并带 `Retry-After`，绝不排一个占内存的队列。
- **被驱逐的空间。** heads 从不打开或恢复空间。抓取被驱逐的空间会启动恢复，
  并回答 `503 restoring` 和 `Retry-After`，和网页一样。
- **附件。** 设备只通过服务器取附件（§3.2），从不直接访问托管方或 S3，服务器
  已有的批量与共享抓取（storage-and-sync §4.5）原样适用。

## 2. 冲突

### 2.1 规则

与 E2 及 storage-and-sync §4.6–4.7 相同，并为副本定下一个选择：**服务器的
版本保留在原页面，设备的版本成为冲突副本。** 其他人看到并链接的是服务器的
版本；离线的那个人是被告知的人，也是负责解决的人。

- 页面按 `id` 配对，不按路径。一边重命名、另一边编辑可以合并。
- **头部逐字段。** 同一字段的值不同即为冲突：服务器的值保留，设备持有的整个
  页面放进冲突副本。
- **正文逐行**（diff3）。重叠且不同的行即为冲突：页面保留服务器的正文，加上
  设备改动中所有不重叠的部分；副本完整保存设备的版本。
- **每页每次同步一个副本**，不论冲突有几处。副本的 id 由页面和其文本派生
  （`merge.copyID`），所以设备和服务器对同一输入的合并产生同一个副本，重复的
  apply 不会产生第二个。
- **改动胜过删除**，两个方向都是。
- **两个页面落在同一路径**（按文件系统的方式比较）时，后来的一个得到带编号
  的名字。
- **非页面文件**（附件）：取改动了它的那一边。两边都改了，服务器的保留，
  设备的保存在旁边，命名为 `<name> (conflict copy <7 位十六进制>)<ext>`。

### 2.2 合并中新增的部分

- `engine/merge` 和 `Space.Sync` 可以选择哪一边是"ours"。E2 保持本地为
  ours；副本把服务器的 tip 作为 ours。一个选项，不另写第二套合并。
- **冲突副本记录它的原页面。** 副本获得头部字段
  `conflict_of: <原页面 id>`。它加入保留键（`publish`、`slug`、
  `cover_position`），所以 `PATCH …/props` 拒绝它。这对 E2 也有用。代价只是
  副本上多一行头部，以及索引中该字段的一行，没有别的。没有它，网页只能凭标题
  猜测哪个是副本。

### 2.3 冲突如何显示和解决（共享网页）

同一个界面，在 Core 的网页中，供服务器网页、本地空间和 E2 的个人仓库同步
共用：

- **提示。** 有冲突的同步之后，执行同步的那个人收到服务器的新类型通知
  `sync_conflict`（"2 个页面在这台设备上和服务器上都被改动了，两个版本都已
  保留"），带链接。在本地空间里，空间的同步状态也这样说。其他人不会收到通知：
  他们看到的是多了一个页面，和任何新页面一样。
- **在冲突副本上**（带 `conflict_of` 的页面）显示横幅："*标题* 的冲突副本，
  于 12 月 21 日发送离线副本的改动时生成。"它有三个操作：
  - **对比。** 原页面与副本并排显示，复用 `ConflictDialog` 的差异视图（它
    已用于显示过期草稿与文件的对比）。
  - **保留原页面。** 确认后删除副本。副本仍在历史中，可以恢复。
  - **使用此版本。** 以原页面的 `rev` 作为 `baseRev`，把副本的头部和正文写
    入原页面，这样之后的改动仍会按通常的方式冲突；然后删除副本。一个提交。
  - 手动合并：编辑任一页面，然后"保留原页面"。
- **在原页面上**显示一行不显眼的提示："此页面有一个冲突副本"，链接到副本。
  它通过索引中的 `conflict_of` 查到（打开页面时一次带索引的查找）。
- **列表。** 空间的检查（`GET …/checks`）新增类型 `conflict_copy`，一个空间
  所有未解决的冲突都在一处。

不覆盖任何东西，不悄悄合并任何东西。每次解决都是一次普通的页面改动，保留在
历史中。

### 2.4 空间设置只在线修改

**副本拒绝** `.petalbook/` 下的改动（类型、视图、标签属性、模板、
`space.yml`）。本地引擎回答 `403 copy_setting`，网页在副本中隐藏这些编辑器，
并说明"空间设置请在线修改"。理由：

- 这些文件很少改动；
- 它们在服务器上需要比 `write` 更高的权限；
- `space.yml` 的冲突副本会是 `.petalbook/` 里的一个坏文件。

apply 同样拒绝这些路径（§1.3）。

## 3. 复制什么

### 3.1 哪些空间

- **每个空间、每台设备一个开关**："保留在此设备上"。副本只在主动开启时才建立。
  新设备默认复制哪些空间是负责人问题 1（§12）。
- 开关在服务器网页的空间菜单中，只在外壳内显示（桥调用 `copies.set`，§7），
  在浏览器中隐藏。
- 开启之前，App 显示大小：tip 的文本、随之一起下载的附件（§3.2）和历史。
  服务器用它已有的测量（`sizeBytes`、附件表）给出这些数字。可用磁盘少于该
  大小加 1 GiB 时，设备拒绝开启。
- 只读成员（viewer）也可以保留副本，副本为只读（§3.5）。

### 3.2 附件

| 空间把附件放在哪里 | 副本保存什么 |
|---|---|
| 空间自己的仓库（`assets/`） | 全部：它们在树中，随检出一起到来。开启前显示的大小已计入它们 |
| 单独的附件仓库，或 S3 | 通过服务器按需获取，设备上每个账户一个有上限的缓存（默认 1 GiB，最久未用的先淘汰）。每个副本可选"保留所有附件"，在可用磁盘范围内提前全部取回 |

离线时设备没有的文件回答 `503 not_cached`，网页已能显示这种情况。设备通过
`POST /api/app/spaces/{space}/files` 获取（每次最多 100 个文件或 32 MiB，
即服务器自己的批量规则）。服务器从它的缓存、部分克隆或存储桶中读取，权限检查
与 `GET …/files/{path}` 相同。设备一侧是空间附件接口
（`engine/space/attachments.go`）的一个新实现，背后是这条路由和缓存。托管方
或存储桶的凭据绝不到达设备。

离线时新加的附件保存在副本中，随下一次 apply 发送（§1.3），由 apply 存到
空间存放附件的地方。

### 3.3 上限与淘汰

- **只要副本还保留着，文本就从不淘汰。** 副本只会因为用户操作、退出登录或
  §3.4 的规则而删除。
- **附件缓存**按最久未用淘汰，但不会淘汰未发送改动引用的内容。
- **有未发送改动的东西，不问就绝不删除**，唯一例外是丢失设备的"删除副本"
  信号（§3.4），那正是它的目的。
- **不为副本新增服务器上限。** 空间的大小已由配额限制。如果将来需要，再加
  一个分层设置。

### 3.4 组织开关，以及失去访问权

- **设置 `offline.copies`**：布尔值，层级为站点和租户，默认 `true`，和所有
  设置一样支持允许、限制、锁定（`internal/settings/registry.go`）。这正是网页
  4.1 用过的键，它随网页离线存储一起被删除了。租户在站点允许的范围内决定。
  个人空间跟随站点层。
- **当空间所属组织关闭该开关时：**
  - heads 把该空间报告为 `off`；
  - 抓取回答 `403 feature_off`；
  - `apply` 仍然接受，让已经做出的改动到达服务器。它是用户本来就可以在网页
    上做的普通写入，拒绝它会把用户的文字困在设备上；
  - 设备先发送未发送的改动，然后删除副本并说明原因。发送失败时，副本保持只读，
    提供"发送"和"导出未发送的改动"，直到发送成功，或用户导出后删除。
- **失去访问权**（被移出空间、空间被删除或归档、被移出组织）：抓取和 apply
  回答 `404`。副本变为只读，标记"已不再与你共享"。如有未发送的改动，"导出未
  发送的改动"会把设备改过的页面和文件（只有这些）以 Markdown 写到用户选择的
  文件夹，然后由用户删除副本。没有未发送改动时，设备立即删除副本。
- **被改为只读成员：** apply 回答 `403 no_permission`。副本变为只读。未发送的
  改动保留，并提供"导出未发送的改动"，直到用户导出或重新获得 `write`。
- **退出登录**删除该账户在设备上的所有副本。若有未发送的改动，先询问："发送并
  退出"、"导出并退出"、"退出并丢弃"、"取消"。这是 4.1 的规则（"4.2 之后，如有
  待发送的改动先询问"）。
- **丢失的设备**（§6.2）：撤销设备凭据时选择"同时删除离线副本"，该设备的下一
  次调用回答 `401` 并带 `"wipe": true`。设备随即删除该账户的所有副本，包括
  未发送的改动。
- **账户被删除或停用**：下一次调用回答 `401 account_deleted` 或
  `401 account_disabled`。删除：副本被删除；App 内的删除流程会先警告本设备上
  的未发送改动（§10）。停用：副本保留为只读并退出登录，与不带 wipe 的会话撤销
  相同。
- **服务器无法自行删除设备上的任何东西。** 以上每个信号都在设备下一次联系
  服务器时生效，设置页面会说明这一点。

### 3.5 只读副本

用户无写权限的副本：本地引擎对它的每条写路由都回答 `403 no_permission`，与
服务器相同。网页根据空间的 `role`（服务器的 Space 已有此字段）把空间显示为只读。

## 4. 设备一侧

### 4.1 副本存放位置

在引擎的数据目录中（local-spaces.md），每个账户一个文件夹：

```
<data>/
  local.db                       注册表行增加：account、服务器空间、role、副本状态
  accounts/<account>/            <account> = sha256(服务器源, 用户 id) 的前 16 位十六进制
    credential                   secretfile（0600 / DACL）；仅第 2 步使用，App 有自己的（§5.1）
    cache/                       该账户的附件缓存
  spaces/<id>/                   副本和其他空间一样，是一个 Git 仓库
  state/<id>/                    索引、日志、同步状态
```

- 副本有自己的本地 id。注册表把 `(account, 服务器空间)` 映射到它。引擎路由
  `GET /api/copies` 列出副本及两个 id，这样窗口切换位置时，外壳可以把
  `/s/{服务器空间}/p/{页面}` 翻译成 `/s/{本地 id}/p/{页面}`（页面 id 两边
  相同）。
- 各系统的文件夹和各平台的要求见 §10。由此对 apps.md §6.3 有一处修改：
  Windows 上数据目录是 `%LOCALAPPDATA%\PetalBook`，而不是 `%APPDATA%`。
  漫游配置文件会在每次登录域时复制几个 GB 的仓库。
- **一台设备上多个账户**各有自己的文件夹、凭据和副本。两个账户可以复制同一个
  空间，得到两份副本。退出一个账户从不影响另一个账户的副本或本地空间。

### 4.2 同步循环（`client/copies`）

它仿照 `client/spaces/remote.go`（让 E2 的空间保持连接的那部分代码），区别
如下：

- **触发：**
  - App 启动时；
  - App 运行且账户在线时每 60 秒（一次 heads 调用覆盖该账户所有副本）；
  - 副本中最后一次本地提交后 10 秒（去抖）；
  - 网络恢复时（外壳的提示，§7）；
  - 窗口切回服务器时（§4.3）；
  - 手动（"立即同步"）。
- **关闭的副本靠 heads 同步，不必打开。** heads 在内存中比较 tip。只有 tip
  移动了、或有未发送提交的副本才为抓取而打开，之后由空闲计时器再关闭。
- **离线检测**来自引擎自己的请求：无法连接的请求把账户设为 `offline`，不额外
  发探测流量。离线期间除每 60 秒一次 heads 调用外不按计时器重试；外壳的网络
  事件会提前结束等待。
- **退避**（针对非离线的失败，即 `5xx`、`429`）按副本计算：先等一个周期，之后
  每次加倍，最长 30 分钟。一次成功即复位，"立即同步"不受退避限制。需要用户处理
  的错误（不带 wipe 的 `401`、`403`、配额、校验）会停止该副本的计时器，直到
  一次手动同步。
- **并发：** 每个副本同时只有一次同步（`syncer.mu`）。每个账户同时最多两个
  抓取。
- **每个副本的状态**为 `ok`、`syncing`、`offline`、`unsent`（带数量）、
  `readonly`、`error` 或 `off`。它保存在注册表中，所以列出时不打开任何东西。
  最后一次结果（冲突）像 E2 一样保存在内存中。

### 4.3 窗口中的在线与离线

apps.md §13 决定：在线时服务器空间显示服务器的实时网页，离线时显示本地副本。

- **切到副本：** 服务器网页的请求因无网络失败，或外壳发现网络断开时，网页调用
  `copies.handoff`，带上打开的页面和尚未保存的输入：`{space, page, baseRev,
  meta, body}`。引擎把它存为副本中的本地草稿，基于页面的 `rev`。外壳随后在
  本地空间打开同一页面。输入内容在切换中保留，之后的同步把这份草稿变成针对该
  `rev` 的普通改动。
- **切回服务器：** 副本的下一次同步成功后，本地空间显示"已恢复在线，改动已
  发送。打开在线空间"，用户点击时切换，或在下一次导航时自动切换，所以不会有人
  在打字途中被切走。
- 没有副本的空间显示服务器的"你已离线"页面，与现在相同。

### 4.4 索引

设备从工作树建立自己的索引，与任何本地空间相同。服务器的索引从不下发：

- **首次复制：** 在后台完整构建一次。空间显示 `restoring`，阶段为
  `indexing`，与服务器相同；构建完成后列表和搜索可用。
- **抓取之后：** 只为改动的文件更新索引，与 E2 相同。
- **App 更新改变索引版本之后：** 从工作树重建，不需要网络。

## 5. 服务器一侧

### 5.1 谁可以调用这些路由

- **现在（第 2 步）：个人 API 令牌**，`access` 为 `write` 或 `read`。令牌已经
  存在：它列出自己的空间，绑定一个组织，可列出、可撤销，只能访问空间路由。副本
  需要一个列出了该空间的令牌。这让整个设计在原生登录之前就能构建和测试，也让
  用户可以不用桌面外壳、直接运行带服务器副本的 `petalbook-engine --data`。
  是否向用户开放这一点，还是只供团队使用，是负责人问题 3（§12）。
- **第 3 步之后：`app` 授权。** 它的访问令牌获得 apps.md §9.3 所说的第二个
  audience：除了 handoff 之外，只有这些路由。路由调用同一个认证接口，第 3 步
  把授权加进去，这里什么都不用改。
- **每个请求**都受以下约束：
  - 用户在该空间的权限（heads、info、抓取和文件需要 `SpaceRead`；apply 需要
    `SpaceWrite`）；
  - 组织的门槛（单点登录、`offline.copies`、停用的账户）；
  - 最低客户端版本（apps.md §10，`426 client_too_old`）。

  `internal/api/routes.go` 的路由表为每条路由写明所需权限，与其他路由一样。

### 5.2 路由

全部在 `/api/app/` 之下，全部需要凭据（§5.1）：

| 路由 | 用途 |
|---|---|
| `GET /api/app/copies/heads?spaces=a,b,…`（最多 100 个） | `{"spaces": [{"id", "tip", "state": "ok\|off\|gone\|readonly\|restoring", "role"}]}`。tip 来自内存中的映射，每次提交和拉取都更新。不打开任何空间。一次查询读取该人的角色 |
| `GET /api/app/copies/{space}` | 开启副本所需的信息：名称、分支、大小（文本、树中的附件、历史）、附件后端、单文件上限、角色、组织 |
| `PUT` / `DELETE /api/app/copies/{space}` | 设备告知它现在保留或不再保留某个副本（§5.3） |
| `GET …/git/{space}/info/refs`、`POST …/git/{space}/git-upload-pack` | 抓取（§1.2） |
| `PUT` / `HEAD /api/app/blobs/{sha256}` | 暂存附件（§1.3） |
| `POST /api/app/spaces/{space}/apply` | 写入（§1.3） |
| `POST /api/app/spaces/{space}/files` | 按路径或 id 批量获取附件（§3.2） |

保留、不实现（§8）：`GET /api/app/spaces/{space}/changes?since=<commit>`。

### 5.3 状态，写入基线 schema

schema 原地修改，不写迁移（v0 规则），SQLite 与 PostgreSQL 都要：

- **`offline_copies(credential, space, person, created, last_fetch)`**，键为
  `(credential, space)`。`credential` 现在是令牌 id，第 3 步后是授权 id。由
  `PUT …/copies/{space}` 写入，抓取时最多每小时更新一次，与令牌写
  `lastUsed` 的方式相同。它是用户设备列表所显示的内容，也是负责人问题 2 的
  基础。行随凭据一起删除。
- **`app_applies(space, person, change, answer, at)`**，键为
  `(space, person, change)`，用于幂等。超过 7 天的行由现有的清理任务删除。
- **被撤销的凭据记住 `wipe`**：令牌上一个布尔值（第 3 步后 app 授权上也有）。
  已撤销令牌本来就保留 90 天，足以覆盖很久之后才回来的设备。

### 5.4 速率限制（`internal/ratelimit`，字符串键）

| 内容 | 限制 | 键 |
|---|---|---|
| heads | 每分钟 6 次 | 凭据 |
| 抓取 | 每个空间每分钟 30 次；每人同时 2 个；全站上限（§1.6） | 凭据 + 空间；人 |
| apply | 每个空间每分钟 10 次 | 人 + 空间 |
| 暂存 | 同时 1 GiB，每天 4 GiB | 人 |

超限回答 `429 rate_limited` 并带 `Retry-After`。设备的退避取两者中较大的。

### 5.5 审计（`internal/auditlog/kinds.go`）

- `offline_copy_added` 与 `offline_copy_removed`：`space`、`device`（凭据的
  名称）、`via`（`person`、`wipe`、`access_lost`、`feature_off`）。
- `device_wiped`：凭据以"删除离线副本"撤销；`device`。
- apply 不审计：每次 apply 都是带作者的提交，与每次写入一样。被拒绝的 apply
  记一行带原因的日志，不写审计行。

### 5.6 配额与指标

- **配额：** apply 是一次写入，像上传一样受空间、个人和组织配额以及单文件上限
  约束。暂存不计入。副本不占服务器的存储。
- **指标：** 服务器只有内存计数器（`internal/usage`）。新增计数：抓取次数、
  抓取字节、`upload-pack` 耗时、apply（快速路径与合并路径）、冲突、按错误码
  的拒绝、`429`。与其他计数一起显示在站点概览中。这里不引入 Prometheus。

## 6. 安全

### 6.1 凭据

- 第 2 步：个人令牌存放在 `accounts/<account>/credential`，由
  `internal/secretfile` 写入（mode 0600，Windows 上为 DACL），位于
  `CredentialStore` 接口之后，并从日志和错误中清除（与 E2 的凭据相同）。有了
  App 之后，刷新令牌留在外壳的 `safeStorage` 中（apps.md §8.4）。引擎只通过
  启动密钥通道从外壳获得短期访问令牌，并只保存在内存中。
- **范围：** 读取用户可读的空间，通过 apply 写入，除此之外什么都不能做。app
  令牌在 `/api` 的其他路由上被拒绝；其他来源的令牌在这里被拒绝，依据是
  audience。

### 6.2 设备

- **设备列表**就是用户的会话与令牌页面，每个凭据增加它持有的副本
  （`offline_copies`）和最后同步时间。
- **撤销**有一个选项："同时删除此设备上的离线副本"，它设置 `wipe`。
- 管理员能否看到持有本组织空间的设备，是负责人问题 2。

### 6.3 静态存储

按 2026-11-23 的决定：App 不加密。系统的磁盘加密覆盖副本（FileVault、
BitLocker、LUKS；手机上是系统的文件保护，§10）。离线设置页面在"删除所有离线
数据"旁边用一句话说明这一点。

### 6.4 恶意内容

来自服务器，或来自设备：

- **设备上**，每个 Git 进程都经过 `gitstore` 的 runner 和 `safegit.go` 的
  允许列表：`core.hooksPath=/dev/null`、`GIT_CONFIG_NOSYSTEM`、全局配置为
  `/dev/null`，不允许 `--upload-pack`、`--exec` 或 `ext::` 传输。抓取来的
  仓库的 `.git/config` 是设备自己的，绝不是服务器的（Git 不传输配置）。抓取
  来的文件由引擎检出，引擎已经拒绝逃出空间的路径、`.git` 条目和大小写冲突
  （`sync_case`）。新增一项：Windows 无法保存的名字（`CON`、`aux.md`、
  `a:b`、结尾的点或空格）。tip 中含有这类名字的副本在建立时被拒绝，并列出
  名单（"请在网页上重命名这些文件"）。引擎新生成的名字已经在三个系统上都安全
  （`page.FileStem`；需用测试确认）。
- **服务器上**，apply 从不对设备的数据运行 Git：文件先作为字节检查（§1.3），
  再由写入路径写出。`upload-pack` 在同一个 runner 下运行，隐藏引用，不按需
  抓取。由于不接收任何 pack，pack 炸弹无从谈起。
- **两处用同一个网页、同一个清洗器和同一个 CSP 渲染 Markdown**，所以来自设备
  的页面并不比在网页上输入的更危险。

## 7. 桥接口新增（apps.md §7.2）

| 名称 | 类型 | 参数 | 结果 | 没有时 |
|---|---|---|---|---|
| `copies.list` | 调用 | 无 | `[{space, state, unsent}]` | 隐藏 |
| `copies.set` | 调用 | `{space, keep: bool}` | 无 | 隐藏 |
| `copies.handoff` | 调用 | `{space, page, baseRev, meta, body}` | `{ok}` | 网页的离线页面 |
| `copies.changed` | 事件 | `{space, state}` | | |
| `net.changed` | 事件 | `{online}` | | `navigator.onLine` |

它们是新增的调用和事件，桥的主版本仍为 1。

## 8. 手机：哪些可以沿用

- **设备一侧已构建且与 Git 无关的部分：** apply（文件和 id）、blob 暂存、
  heads 调用、附件路由、凭据处理、冲突显示、桥调用。手机引擎原样使用它们。
- **唯一绑定 Git 的部分是读取。** 设备上的每个 Git 进程都在 `gitstore.Store`
  （和 `PartialStore`）之后。读取经过 `copies.Upstream` 接口：`{Heads,
  Fetch(since) → tip + 改动的文件, Apply}`。桌面用 `upload-pack` 实现
  `Fetch`。如果在真实手机上测量的纯 Go Git（apps.md §9.4）足够好，手机就在
  同样的接口之后使用它，同一套测试对两者都运行。如果不够好：
  - 保留的 `GET …/changes?since=<commit>` 返回该提交与 tip 之间有差异的文件
    （路径、blob id、内容，在一个流中，每页最多 32 MiB）。服务器用 `DiffRaw`
    和 `ReadBlobsByID` 计算；
  - 手机的存储保存 tip 的文件，以及作为不透明字符串的最后共有提交 id，并自己
    计算 blob id（`sha1("blob <n>\0" + bytes)`），所以 apply 不需要 Git；
  - 没有 Git 的手机没有本地历史；在线时显示服务器的历史。
- 所以桌面的工作不会把手机逼进死角：协议从不要求设备提供 Git 对象，合并在
  `engine/merge` 中，它不认识 Git。

## 9. 里程碑与拉取请求

每个里程碑一个拉取请求（squash 合并），合并前审查，并且都从失败的测试开始。
Core 的改动先合并并发布，服务器再提升它固定的 Core 版本。

| | 仓库 | 内容 | 测试 |
|---|---|---|---|
| **O1** | Core | 引擎。`engine/merge` 和 `Space.Sync` 的"ours"选项；`conflict_of`（保留键，在副本上设置，进入索引）；`Space.Apply(by, base, files)`，即 §1.3 的服务器一半，放在 `engine/space` 以便共享；Windows 无法保存的名字检查；`safegit.go` 中 `upload-pack` 的形式与配置键 | merge：两个方向的 ours、`conflict_of`、同一输入得到同一副本 id。Apply：快速路径、合并路径、改动胜过删除、双方都重命名、`base` 不是祖先、`baseBlob` 造假、拒绝 `.petalbook/`、大小写冲突、mode、大小、原子失败。safegit：新形式被允许，receive-pack 和其他选项被拒绝。名字：在各系统上被拒绝或允许的名字表 |
| **O2** | Core | `client/copies`：注册表列、账户文件夹、凭据、基于 Git 的 `Upstream`、同步循环、只读与 `copy_setting`、通过服务器的附件后端、`/api/copies` 路由、导出未发送的改动。一个用 Go 写的测试上游：从仓库提供 `upload-pack` 并运行 `Space.Apply`，也就是不含服务器的服务器逻辑 | **两台设备**对测试上游：交叉的编辑、删除和重命名；两台都离线后都上线；一台设备离线期间积累 500 个提交；apply 的回答丢失（重复只得到一个提交）；apply 期间 tip 移动；配额拒绝后再发送；`wipe`；有无未发送改动时的 `feature_off`；只读成员；失去访问权并导出；一台设备两个账户；收尾时被杀（日志重放，不丢东西）；Windows 路径与大小写折叠（casefold 任务）。50,000 页副本：首次复制和单页同步的时间与内存，记录在拉取请求中 |
| **O3** | Server | §5.2 的路由、令牌认证、权限与门槛检查、`offline.copies`、速率限制、审计类型、使用计数、`offline_copies`、`app_applies`、`wipe`、暂存及其清理、供 heads 用的 tip 映射、`GIT_NO_LAZY_FETCH`。把 Core 提升到含 O1+O2 的版本 | 每条路由在 **SQLite 和 PostgreSQL** 上测试（`make test-postgres`）：成员、只读成员、非成员（404）、其他组织、`feature_off`（拒绝抓取，允许 apply）、停用的所有者、单点登录门槛、带或不带 wipe 的撤销、`429`。端到端：真实引擎（`petalbook-engine --data`）用两个数据目录对 `petalbook serve --data`，在 Go 测试中交叉编辑并制造一个冲突。在 Openlab 上测量 50,000 页空间的首次复制，有无位图对比 |
| **O4** | Core（网页） | §2.3 的共享冲突界面、`conflict_copy` 检查、`sync_conflict` 通知的显示、本地空间中的副本横幅和状态、副本中隐藏设置编辑器、离线设置页面（大小、缓存、删除）、§7 的桥封装及其后备 | 使用假桥和夹具的网页测试；375 px 与 768 px 布局 |
| **O5** | Server + Core + Desktop | 第 3 步登录之后：这些路由接受 `app` audience、带副本的设备列表、带 wipe 的撤销；外壳中的 `copies.*`、`net.changed` 和 §4.3 的窗口切换 | 同 S2，另加每个系统手动跑一次切换检查表 |

O1 和 O2 只涉及 Core。第 2 步之后的部分（O5）按负责人的顺序等第 3、4 步。

**与待办提醒并行。** O1 和 O2 只涉及 `engine/merge`、`engine/space`、
`engine/gitstore` 和新的 `client/copies`，提醒功能都不碰，所以可以同时进行。
O3、O4 与提醒功能共享以下文件：服务器的 `internal/store/schema.sql`、
`internal/settings/registry.go`、`internal/auditlog/kinds.go`、
`internal/api/routes.go`、通知类型，以及 Core 的 `docs/api.md` 和网页中的
通知列表。这些里程碑按顺序进行，不重叠：先准备好的先合并，另一个在自己合并
之前合并最新 main，并检查对方的行都还在。两个分支绝不同时修改 `schema.sql`。

## 10. 平台与商店要求

各平台的规则对副本意味着什么。标注 *2026-12-21 已读* 的来源在当天读过；其余
引自其文档，**待验证**，在构建对应平台外壳时核实。

| | 副本存放位置 | 备份 | 后台同步 | 卸载 App 时 |
|---|---|---|---|---|
| **macOS** | `~/Library/Application Support/PetalBook`。若通过 Mac App Store 发布，必须启用 App Sandbox（准则 2.4.5(i)，*2026-12-21 已读*），同一个 API 路径会解析到 App 的容器 `~/Library/Containers/<bundle id>/Data/…` 内。届时随附的 `git` 必须是继承沙箱的已签名辅助程序（**待验证**）。首个发布用 Developer ID 并公证（apps.md S3），不要求沙箱 | Time Machine 像备份用户其他文件一样备份它；不排除 | 只在 App 运行时（不安装 launch agent） | 拖进废纸篓不会删除。App 内提供"删除所有离线数据" |
| **Windows** | `%LOCALAPPDATA%\PetalBook`（§4.1），绝不用 Roaming。MSIX 打包（Microsoft Store）时，AppData 下新建的文件写到每个包私有的位置，**卸载时删除**（Microsoft，"Understanding how packaged desktop apps run on Windows"，*2026-12-21 已读*） | 按系统的文件历史记录 | 只在 App 运行时 | NSIS：卸载程序询问是否删除数据；MSIX：由系统删除 |
| **Linux** | 数据在 `$XDG_DATA_HOME/petalbook`（`~/.local/share`），附件缓存在 `$XDG_CACHE_HOME/petalbook`（`~/.cache`），依照 XDG Base Directory 规范。以后的 Flatpak 或 Snap 会把这些映射进各自的沙箱 | 用户自己负责 | 只在 App 运行时 | `.deb` 和 AppImage 从不碰主目录。App 内提供"删除所有离线数据" |
| **iOS / iPadOS**（以后） | App 容器的 `Library/Application Support` | 副本可以重新下载，因此按 Apple 关于 iCloud 备份的指引标记 `isExcludedFromBackup`（**待验证**）。代价直说：未发送的改动不在设备备份中 | heads 和小的 apply 用 `BGAppRefreshTask`，较大的工作用 `BGProcessingTask`；由系统决定何时运行，前者约 30 秒（**待验证**）。App Store 准则 2.5.4 规定后台服务只能用于其本来目的（*2026-12-21 已读*）。同步主要在启动时和前台进行 | 随 App 删除 |
| **Android**（以后） | 副本放 `getNoBackupFilesDir()`，附件放 `getCacheDir()` | 这两个目录不参与 Auto Backup，也避开了它每个 App 25 MB 的上限（Android，"Back up user data with Auto Backup"，*2026-12-21 已读*） | 带网络约束的 `WorkManager`。Doze 会把它推迟到维护窗口并暂停网络访问。不申请电池优化豁免：除非 App 的核心功能需要，Google Play 禁止这样做（Android，"Optimize for Doze and App Standby"，*2026-12-21 已读*） | 随 App 删除 |

**存储用量披露。** 离线设置页面显示每个副本的大小、附件缓存和总量，每个副本
有"删除"，另有"删除所有离线数据"。商店隐私标签（Apple 的隐私详情、Google Play
的数据安全表单）说明内容保存在设备上并同步到官方服务器。

**删除。** App Store 准则 5.1.1(v) 和 Google Play 的账户删除政策（App 内和
网页上都要有；*2026-12-21 已读*）要求在 App 内提供账户删除。账户被删除时：

- 执行删除的设备在警告未发送的改动之后，立即删除该账户的副本；
- 其他设备在下一次联系服务器时删除（`401 account_deleted`，§3.4）；
- 退出登录会删除该账户的副本（§3.4）。

**手机上的文件。** iOS 数据保护：副本使用"首次用户认证前完全保护"
（complete until first user authentication），以便首次解锁后、锁屏期间后台
同步仍可读取（**待验证**）。Android 基于文件的加密默认覆盖 App 存储。

来源：
[App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)；
[Optimizing your app's data for iCloud backup](https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup)；
[BGTaskScheduler](https://developer.apple.com/documentation/backgroundtasks/bgtaskscheduler)；
[MSIX: how packaged desktop apps run](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes)；
[XDG Base Directory specification](https://specifications.freedesktop.org/basedir-spec/latest/)；
[Android Auto Backup](https://developer.android.com/identity/data/autobackup)；
[Doze and App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby)；
[Google Play: account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)。

## 11. 构建时待验证

- 服务器 `upload-pack` 中的 `GIT_NO_LAZY_FETCH`：支持它的 Git 版本，以及缺少
  旧 blob 时设备得到的错误（O3）。
- 协议 v2 的 `fetch` 配合 `allowAnySHA1InWant` 与隐藏引用：隐藏的引用不被
  通告，按 blob id 的按需抓取可用（O1）。
- 50,000 页空间首次复制的开销，有无位图对比（O3，Openlab）。
- `page.FileStem` 生成的名字三个系统都接受（O1）。
- macOS App Sandbox 与随附的 `git` 辅助程序；iOS 备份排除与文件保护；
  `BGAppRefreshTask` 的时长（各自在其平台外壳中验证）。

## 12. 给负责人的问题

1. **新设备默认离线保留哪些空间？**
   - (a) 都不保留：由用户逐个开启；
   - (b) 立即保留用户的个人空间，其他空间开启后才保留；
   - (c) 在总大小上限内保留所有空间。

   *建议：(b)。* 个人空间离线时用得最多，而且很小。组织空间可能很大，而且是
   组织的数据。
2. **组织管理员能否看到哪些成员的设备持有本组织空间的副本，并从某台设备上删除
   本组织的副本？** 删除在设备下一次联系服务器时生效，并记入审计。*建议：
   可以。* 开关已经让组织能停止副本；看到副本在哪里，并能从某个人丢失或离职
   的设备上删除，正是有人离开时组织需要的。只删除本组织的副本，绝不碰这个人的
   其他数据。它显示在网页的组织控制台中，不在 App 中。
3. **是否允许用户用个人 API 令牌在不使用 App 的情况下离线保留服务器空间**
   （单独运行 `petalbook-engine`、脚本、无界面的机器）？*建议：允许*，限于对
   所列空间有 `write` 的令牌，受同样的开关和限制约束。原生登录出现之前这些路由
   本来就需要令牌，而令牌页面已经能列出、限制和撤销令牌。App 自己的登录仍是
   App 的方式。
