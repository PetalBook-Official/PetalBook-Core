# 在 Android App 中运行界面

[English](android-web-view.md)

**可行，但有条件。** Core 的界面可以像 iOS 那样包含在安装包中，使用 Kotlin、系统的 WebView 和 Google 的 `androidx.webkit` 库，不用其他框架。上传比 iOS 简单：每种形式都能完整到达；Core 传文件用的 `XMLHttpRequest` 会报告进度。**这里的结果都在模拟器上测得**，使用模拟数据，还没有在真机上试过。

条件：

1. **App 需要 Android 11 和 WebView 140 或更新的版本，并且必须把界面画到系统栏后面。** 这样页面能自己发现键盘。WebView 更旧时，App 显示一页说明，请人更新。见[最低版本](#最低版本)。
2. **在窄屏上，Core 必须让每个打开的弹层都成为历史记录中的一步。** 目前返回时，菜单、对话框或侧栏底下的页面会离开，有时对话框还留着。改好后，App 只需按历史记录后退，没有历史记录时交还系统。
3. **App 无法阻止页面所发请求的重定向。** WebView 自己跟随，不会询问。起保护作用的是页面自己的安全策略，安装包中的策略必须与服务器上的同样严格。
4. **服务器的文件由 App 自己下载，并且 `/api` 的任何回答都不能作为页面或框架打开。**
5. **App 必须打开通行密钥。** WebView 默认关闭它：没有 `PublicKeyCredential`，但 Core 仍显示该按钮。用 `androidx.webkit` 的一项设置可以在 WebView 133 和 149 中打开，113 不行（第 27 行）。

## 结果

“正常”“不正常”和“未测”指 Core 的界面在测试 App 中的情况。除非另有说明，环境为模拟器，Android 17（API 37.2），WebView 149.0.7827.5，411 × 914 px。

| # | 检查 | 结果 | 依据 |
|---|---|---|---|
| 1 | 打开、登录、编辑、保存 | 正常 | 草稿到达服务器（`PUT`，200），保存的版本也到达（`POST …/commit`，200） |
| 2 | Cookie | 正常 | `HttpOnly` Cookie 随每个请求发回；`document.cookie` 为空，页面看不到 `Set-Cookie`。页面与服务器同源，`Origin`、`Referer` 和 `Sec-Fetch-Site` 与浏览器发送的一致 |
| 3 | 结束 App 后重新启动 | 正常 | 仍处于登录状态，文字还在；`localStorage` 和 `IndexedDB` 的值不变 |
| 4 | 实时更新 | 正常 | 每秒一条，共五条，延迟 0.20 至 0.22 秒。在后台 25 秒期间持续收到：26 条，没有遗漏。**在后台 10 分钟时，页面处理了 67 条，约一分钟的量，之后不再处理。** 回到前台时，积压的 534 条在一秒内一次补齐，没有漏，仍是同一个连接，最早的一条迟了约 9 分钟。以上用测试页面的连接测得。**Core 自己的连接在页面隐藏时立即关闭，** 回到前台后重新打开并获取变化（`web/src/api/drop.ts`）；这是从代码得知的，没有计时。省电状态下的手机：未测 |
| 5 | 上传 | 正常 | 见下表 |
| 6 | 选择文件、拍照 | 正常 | 300,000 字节的文件和 72,795 字节的照片到达后 SHA-256 相同；一次选择三个文件（100,000、200,000 和 300,000 字节）也相同 |
| 7 | 下载 | 正常，由 App 完成 | 300,000 字节，SHA-256 相同，通过系统窗口保存到“下载” |
| 8 | `blob:` 下载 | 正常，由 App 完成 | 页面的策略不允许请求 `blob:` 地址，因此由 App 的脚本在生成地址时保留对象。Core 目前没有这种下载 |
| 9 | 拷贝和粘贴 | 正常 | 页面拷贝的文字和图片，可以用系统的粘贴键粘贴。不经粘贴直接读取剪贴板会被拒绝（`NotAllowedError`），Core 不这样做 |
| 10 | 图片和视频 | 正常 | 60 秒的视频可以播放，0.18 秒内跳到第 50 秒并继续播放，使用分段请求 |
| 11 | 取消、中断、没有响应 | 正常，等待由页面负责结束 | 由页面或 `AbortSignal.timeout` 取消：立即结束，服务器看到连接关闭。中途断开：`TypeError: Failed to fetch`。没有回答或只回答一半：100 秒后 WebView 仍在等待，只有页面自己设的时限才能结束。Core 为每个请求都设了时限（`web/src/api/limits.ts`）：读取时等待首字节 15 秒，如果服务器还在，再重试一次，最长 60 秒。这是从代码得知的；等待时间用测试页面的请求测得（WebView 133） |
| 12 | 页面进程被结束 | 正常 | 用系统的 `kill -9` 结束后，App 自动重新打开同一页面，3 秒前输入的文字还在 |
| 13 | 从安装包和从地址各启动五次 | 正常 | 见下表 |
| 14 | 键盘上方的工具栏 | Android 11 及以上、WebView 139 起正常 | 见[最低版本](#最低版本)。WebView 149：可视区域从 890 缩小到 610 px，工具栏出现。版本号来自 [Google 的说明](https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets)，实际试过 109、113、133、139、140 和 149 |
| 15 | 键盘弹出时页面保持原位 | 不正常，由 [PR 232](https://github.com/PetalBook-Official/PetalBook-Core/pull/232) 修复 | 页面被移动 210 至 280 px，Chrome 中也一样。修复后为 0 |
| 16 | 输入中文 | 正常 | 用测试 App 自带的简易拼音键盘，在 WebView 133 和 149 中组字并输入“你好，世界”，在 109 和 113 中输入“你好”。Gboard 和三星键盘：未测 |
| 17 | 系统返回手势 | 只按历史记录后退时不正常；Chrome 中除搜索外也不正常 | 见下文 |
| 18 | 全面屏、摄像头开孔 | 正常 | `env(safe-area-inset-*)` 竖屏为 52 和 24 px，横屏时侧面为 52 px。页面为浅色时，App 需要把状态栏图标设为深色 |
| 19 | 系统大字体（200%） | 正常 | 文字放大一倍并换行，没有横向溢出。底栏的“Notifications”被截断为“Notific…” |
| 20 | 旋转 | 正常，但空间很小 | 横屏时，280 dp 高的键盘上方在 App 中剩 107 px，在 Chrome 中剩 51 px，输入后光标在视野外。PR 232 之前也是这样 |
| 21 | 手机、平板和展开过程中的宽度 | 正常 | 见下文 |
| 22 | 较旧的 WebView | 不支持 WebView 140 之前的版本（已决定） | 见[下文](#较旧的-webview) |
| 23 | 新窗口（`target="_blank"`） | 正常，由 App 完成 | App 会收到通知并得知地址，其他网站交给浏览器打开 |
| 24 | 没有网络时首次打开 | 正常 | 重新安装，打开飞行模式，并切断到服务器的通道。5 秒内显示“Could not read the sign-in state: PetalBook cannot be reached…”和“Try again”，3 秒后显示“Not connected”。恢复网络后页面自行恢复：1.5 秒后开始变化，4.8 秒后显示首页。`navigator.onLine` 始终为 `true`。网络不拒绝、只是没有回应的情况：未测 |
| 25 | 打印 | 不正常；[PR 253](https://github.com/PetalBook-Official/PetalBook-Core/pull/253) 之后不再提供 | 有 `window.print`，但没有任何作用：没有窗口，也没有 `beforeprint` 和 `afterprint`。Core 看到它存在就认为可以打印，并提供该功能。在测试 App 中试过 PR 253，导出对话框和打印页面都不再提供打印。App 可以通过系统打印 WebView（`createPrintDocumentAdapter`）：未测 |
| 26 | 真机 | 未测 | |
| 27 | 通行密钥 | 未测完整流程 | 默认情况下页面没有 `PublicKeyCredential`。使用 `WebSettingsCompat.setWebAuthenticationSupport` 后，在 WebView 133 和 149 中就有，并报告设备可以验证使用者。创建时，系统打开了“Create passkey on another device?”窗口。没有实际创建或使用：这需要服务器的地址声明这个 App。**WebView 113 不支持这项设置** |

### 上传

| 形式 | 发送 | 收到 | 内容相同 | 用时 |
|---|---|---|---|---|
| `FormData`、`Blob`、`ArrayBuffer`、`XMLHttpRequest`，各 20 KB | 20,000 | 20,000 | 是 | 23–51 毫秒 |
| `FormData`，50 MB | 50,000,000 | 50,000,000 | 是 | 8.5 秒 |
| `Blob`，50 MB | 50,000,000 | 50,000,000 | 是 | 13.9 秒 |
| `ArrayBuffer`，50 MB | 50,000,000 | 50,000,000 | 是 | 9.9 秒 |
| 用 `XMLHttpRequest` 发送 `ArrayBuffer`（Core 的做法），50 MB | 50,000,000 | 50,000,000 | 是 | 10.9 秒 |

`XMLHttpRequest` 在一次测试中报告了 17 次进度，另一次 32 次。内存在 `FormData`、`Blob` 和部分 `ArrayBuffer` 上传期间采样，没有包括 `XMLHttpRequest`：App 进程最高 419 MB（开始时 271 MB），页面进程最高 477 MB（开始时 384 MB）。测试时机器繁忙，用时仅供参考。

### 启动

结束 App 后交替启动，从进程开始到页面可以使用，单位毫秒：

| | 1 | 2 | 3 | 4 | 5 | 中位数 |
|---|---|---|---|---|---|---|
| 安装包 | 2665 | 2049 | 2310 | 3922 | 6653 | **2665** |
| 地址 | 3971 | 1881 | 3546 | 3756 | 2274 | **3546** |

机器繁忙，数值差别很大，只能说明两种方式都可以使用。“地址”指同一台机器上的服务器，经过互联网会更慢。

### 键盘

[PR 232](https://github.com/PetalBook-Official/PetalBook-Core/pull/232) 之前和之后，点击页面靠下的一行。灰色区域是测试 App 的键盘，高 280 dp。

![Chrome 149，修复前和修复后](android-web-view/keyboard-chrome.png)

![WebView 149，修复前和修复后](android-web-view/keyboard-web-view.png)

### 返回

手势为从左边缘滑入，位于从首页打开的页面。Chrome 中由浏览器处理。App 中试了两种方式：按 WebView 的历史记录后退，或向页面发送 Escape 键。“页面不变”和“页面已离开”指底下的页面。

| 当时打开的内容 | Chrome | App，历史记录 | App，Escape 键 |
|---|---|---|---|
| 没有 | 显示首页 | 显示首页 | 没有反应 |
| 搜索 | 关闭，页面不变 | **仍开着，页面已离开** | 关闭，页面不变 |
| 快速记录 | **仍开着，页面已离开** | **仍开着，页面已离开** | 关闭，页面不变 |
| 设置（有自己的地址） | 关闭，回到“我” | 关闭，回到“我” | 关闭，回到“我” |
| 版本历史 | **关闭，页面已离开** | **关闭，页面已离开** | 关闭，页面不变 |
| 删除页面的确认 | **关闭，页面已离开**（没有删除） | **关闭，页面已离开**（没有删除） | 关闭，页面不变 |
| 侧栏 | **关闭，页面已离开** | **关闭，页面已离开** | 关闭，页面不变 |

- 键盘弹出时，第一次滑动都只收起键盘。
- 在首页且没有历史记录时，按历史记录后退会离开 App，即使侧栏或搜索还开着。
- WebView 中有 `CloseWatcher`，但收不到系统返回；App 自己转交返回键时也收不到（`dispatchKeyEvent` 返回 false）。它能收到 Escape 键。在 Chrome 中它能收到返回，而 Core 只有搜索使用它。
- Escape 键对每种内容都能正确关闭，但 App 无法得知是否有内容可以关闭。
- 系统的返回预览：滑动中手指停住时，只看到边缘的箭头，Chrome 中在页面的两个视图之间后退时也一样。测试 App 自己处理返回，没有绘制预览；交给系统处理的情况未测。

### 最低版本

**Android 11，WebView 140。** 已决定不为更旧的版本写代码。键盘只需要 139，下面的测量也是在 139 上做的；要求的版本高一版。这样页面能自己发现键盘，模糊效果和焦点框也都正常。

| 系统 | WebView | 键盘弹出时的可视高度 | 键盘上方的工具栏 |
|---|---|---|---|
| Android 11 | 139.0.7258.0 | 842 → 547 px | 正常 |
| Android 11 | 140.0.7339.0 | 842 → 547 px | 正常 |
| Android 10 | 139.0.7258.0 | 890 px，几分钟后仍不变 | **没有，键盘盖住页面** |
| Android 10 | 140.0.7339.0 | 890 px，4 秒后不变 | **没有，键盘盖住页面** |

- **Android 10 不够，** 虽然能安装 WebView 139：它的最低要求是 API 29（[源码](https://chromium.googlesource.com/chromium/src/+/refs/tags/139.0.7258.160/build/config/android/config.gni)、[公告](https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY)）。WebView 自己的代码在 Android 11 之前不处理键盘（[140 的源码](https://chromium.googlesource.com/chromium/src/+/refs/tags/140.0.7339.51/android_webview/java/src/org/chromium/android_webview/AwDisplayCutoutController.java)）。Google 关于边距的页面没有提到这一点。
- **139 的模糊效果和焦点框：** 正常。用 Tab 键到达 8 个带 Tailwind 焦点框的控件，每个都显示。（在 Android 10 上测得。）
- 139 和 140 用的是 Chromium 官方在各版本分支点的构建，装进不带 Google 服务的模拟器系统。手机从 Google 得到的是同一版本中更新的构建。
- 键盘弹出时，页面先被推上去，再回到原位。测试机器繁忙，这个过程持续了几秒。在手机上是否看得见，需要在真机上检查。

### 较旧的 WebView

以下在决定最低版本之前测得，作为决定的依据保留。

现在的 Core，使用模拟器各系统自带的 WebView。“缩短”指 App 把 WebView 缩短一个键盘的高度，“不处理”指把键盘交给 WebView 处理。

| | 109（Android 13） | 113（Android 14） | 133（Android 16） | 149（Android 17） |
|---|---|---|---|---|
| 打开、登录、编辑、中文 | 正常 | 正常 | 正常 | 正常 |
| 外观 | **缺少颜色、底色和浅色线条** | **没有模糊效果和 Tailwind 的焦点框**，正文从顶部栏后面透出来 | 正常 | 正常 |
| 键盘，不处理 | 未测 | 未测 | **盖住光标和页面下部**，光标在键盘上沿以下 130 px | 正常 |
| 键盘，缩短 | 能看到光标，**没有工具栏** | 能看到光标，**没有工具栏** | 能看到光标，**没有工具栏** | 未测 |
| 键盘，缩短并发送 `keyboard.frame` | 未测 | 正常，有工具栏 | 正常，有工具栏 | 正常，有工具栏 |

- **139 之前有多严重：** 如果 App 把键盘交给 WebView，输入时看不到文字。如果 App 缩短 WebView，可以正常书写，缺少的是带有粗体、斜体、代码、链接、移动段落、撤销和“收起键盘”的工具栏。顶部的工具栏仍在。
- **不需要 `keyboard.frame`。** 它在 113 和 133 上能让工具栏恢复。写好的改动留在分支 `feat/keyboard-frame`，没有使用。
- **113 为什么没有模糊效果和焦点框：** Tailwind 注册了自己的变量（`@property`），读取时带一个空的备用值，如 `var(--tw-blur, )`。WebView 113 会把整条声明判为无效。`backdrop-blur`、`blur`、`invert` 和 `ring-2` 的计算结果都是 `none`，`tabular-nums` 是 `normal`；在 133 上全部正确。用 Tab 键依次移动焦点：133 中到达 8 个带这种焦点框的控件，每个都显示。113 中到达 9 个，都不显示；其中 3 个的边框仍会变色，另外 6 个没有焦点框、轮廓线，边框也不变。
- 111 是第一个支持 `oklch()` 颜色的版本。这个数字来自 Chrome，实际试过 109 和 113。
- 模拟器的 Android 14 报告没有触摸指针（`pointer: coarse` 为 false），所以 Core 在那里还使用了为鼠标准备的间距。Android 16 会报告有。差别来自系统还是其中的 WebView，还不清楚。
- **有多少手机使用较旧的版本：没有数据。** 没有找到公开的 WebView 版本分布，只有 Android 版本的分布，而 WebView 与系统分开更新，所以不能用来推断。

左：133，不处理。中：133，缩短。右：133，缩短并发送 `keyboard.frame`。点的是同一行。

![WebView 133 的三种做法](android-web-view/keyboard-web-view-133.png)

### 展开过程中的宽度

在编辑器中打开页面，显示宽度从 1080 依次变为 1500、1900 和 2208 px，再变回来。（模拟器的铰链只改变姿态，因此用系统的 `wm size` 设置显示尺寸。）页面得到的宽度为 411、571、724 和 841 px，没有重新加载，布局从手机变为平板。折叠时有 157 毫秒，内容宽 514 px，而窗口宽 411 px。

![折叠和展开](android-web-view/unfolding.png)

![200% 的文字，以及画到系统栏后面的页面](android-web-view/large-text-and-cutout.png)

## 重定向和其他去向

App 会被问到什么，以及结果：

| 页面的操作 | 是否先询问 App | 结果 |
|---|---|---|
| 通过链接或脚本前往 `/api/…` | 是 | 保存为文件。App 自己的下载不跟随重定向 |
| 向 `/api/…` 提交表单 | 仅 `shouldInterceptRequest` | 原先显示为页面，现在拒绝。拒绝后 WebView 显示自己的错误页，因此 Core 不能向那里提交表单，目前也没有 |
| 在框架中显示 `/api/…` | 仅 `shouldInterceptRequest` | 原先会显示，现在拒绝，框架为空 |
| 请求的地址重定向到同一服务器 | 否 | 跟随 |
| 请求的地址重定向到其他网站 | 否 | 在发送之前被页面的策略阻止 |
| 图片重定向到其他网站 | 否 | **跟随并显示。** 不发送 Cookie，来源只包含协议和域名 |

如果没有页面的策略，发往其他网站的请求也会被跟随，页面设置的请求头也一起发出。

## 需要的修改

### Core

1. **浏览器没有 `PublicKeyCredential` 时隐藏通行密钥**，或通过 `passkey.get` 和 `passkey.create` 使用。
2. **在窄屏上，让每个弹层都成为历史记录中的一步**，返回只关闭最上面的一层。这一点已经决定，不依赖 `CloseWatcher`，因为 WebView 不会触发它。完成后按上面的表重测。
3. **安装包中的页面保留安全策略**，尤其是 `connect-src 'self'`。
4. **打印没有作用时不要提供。** [PR 253](https://github.com/PetalBook-Official/PetalBook-Core/pull/253) 完成了这一点，并登记了 `page.print` 这个调用，以后由 App 实现。

### 约定

1. **返回**：App 把系统返回交给 WebView 的历史记录，没有历史记录时交还系统。不需要增加事件，也不需要 Escape 键。
2. **[§6.9](apps.md#69-carrying-requests) 的“不跟随重定向”**：在 Android 上，外壳无法对页面的请求作出保证。页面的策略可以做到，图片除外。Android 一行应写明 `/api` 不经转发，由 WebView 自己发送，因为 `shouldInterceptRequest` 得不到请求的正文。
3. **`/api` 的回答不作为页面或框架打开**：在 Android 上，当请求属于主框架或接受 `text/html` 时，外壳在 `shouldInterceptRequest` 中拒绝。

### App

1. 画到系统栏后面，并把边距原样交给 WebView，包括键盘的边距，不要消费掉。
2. 要求 Android 11（`minSdk` 30），并在启动时检查 WebView 的版本：低于 140 时不打开界面，显示一页说明，请人更新。
3. 处理下载、`blob:` 文件、文件选择和相机、新窗口，以及页面进程结束。WebView 自己都不处理。
4. 设置状态栏图标的颜色。
5. 在支持的 WebView 上打开通行密钥（`setWebAuthenticationSupport`），并让服务器的地址声明这个 App。这样是否足够，需要用真实服务器试过才知道。
6. 在后台没有实时更新：Core 会关闭自己的连接；在唯一一次 10 分钟的测试中，页面本身也在约一分钟后停下。必须准时到达的内容需要推送消息。

## 测量方法

测试 App（Kotlin，`targetSdk` 36，`WebViewAssetLoader.setDomain`）是开发机上的一个 Git 仓库，不在 GitHub 上。它从安装包中提供构建好的界面，使用服务器的 https 地址。`/api` 经本机代理转到 Core 的模拟数据，代理拒绝其他所有主机。另有一个检查页面负责上传、实时更新、存储和重定向，由服务器比较大小和 SHA-256。

未覆盖：真实的 PetalBook 服务器、真实的登录服务，以及 Google Play。
