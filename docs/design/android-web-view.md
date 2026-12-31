# The interface inside an Android app

[简体中文](android-web-view.zh-CN.md)

**It works, with conditions.** Core's interface can be carried in the package on Android as on iOS, with Kotlin, the system's WebView and Google's `androidx.webkit` library, without a framework. Uploads are simpler than on iOS: every form arrives whole, and `XMLHttpRequest`, which Core uses for files, reports its progress. **Everything here was measured on an emulator**, with sample data. No real phone has been tried yet.

The conditions:

1. **The app needs Android 11 and WebView 140 or later, and must draw behind the system bars.** The page then notices the keyboard by itself. With an older WebView the app shows a page that asks to update it. [The lowest versions](#the-lowest-versions).
2. **Core must make every open layer a step of the history on a narrow screen.** Today going back leaves the page under an open menu, dialog or sidebar, and sometimes keeps the dialog. Once that is done the app only goes back in the history, and leaves back to the system where there is none.
3. **The app cannot stop redirects of what the page fetches.** The WebView follows them by itself and does not ask. What protects here is the page's own security policy, which must stay as strict in the package as it is on the server.
4. **The app downloads the server's files itself, and refuses every answer of `/api` as a page or a frame.**
5. **The app must switch passkeys on.** They are off in a WebView: there is no `PublicKeyCredential`, yet Core shows the button. One setting of `androidx.webkit` turns them on in WebView 133 and 149, not in 113 (row 27).

## Results

"Works", "does not work" and "not tested" are about Core's interface in the test app. Unless a row says otherwise: emulator with Android 17 (API 37.2), WebView 149.0.7827.5, 411 × 914 px.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Open, sign in, edit, save | Works | The draft reached the server (`PUT`, 200) and so did the saved version (`POST …/commit`, 200) |
| 2 | Cookie | Works | An `HttpOnly` cookie went back with every request; `document.cookie` was empty, and the page saw no `Set-Cookie`. The page is same-origin with the server, so `Origin`, `Referer` and `Sec-Fetch-Site` are what a browser sends |
| 3 | After the app was ended and started | Works | Still signed in; the text was there; `localStorage` and `IndexedDB` held the same values |
| 4 | Live updates | Works | Five messages, one each second, 0.20 to 0.22 s late. In the background for 25 s they kept coming: 26 messages, none missing. **In the background for 10 minutes the page handled 67 messages, about one minute's worth, and then no more.** Back in front, the 534 that had waited came within a second: none was missing, the connection was the same, and the oldest was about 9 minutes late. All this was measured with a stream of the test page. **Core closes its own stream as soon as it is hidden,** and opens it and asks for what changed when it is shown again (`web/src/api/drop.ts`); read in the code, not timed. A phone that saves power: not tested |
| 5 | Uploads | Works | Table below |
| 6 | Choosing files, taking a photo | Works | A file of 300,000 bytes and a photo of 72,795 bytes arrived with the same SHA-256, and so did three files chosen at once (100,000, 200,000 and 300,000 bytes) |
| 7 | Downloads | Works, by the app | 300,000 bytes, same SHA-256, kept in Downloads through the system's window |
| 8 | `blob:` downloads | Works, by the app | The page's policy forbids fetching a `blob:` address, so a script of the app keeps the object when its address is made. Core has no such download today |
| 9 | Copy and paste | Works | Text and a picture copied by the page and pasted with the system's paste key. Reading the clipboard without a paste is refused (`NotAllowedError`); Core does not do that |
| 10 | Pictures and video | Works | A video of 60 s played, moved to 50 s in 0.18 s and played on, with range requests |
| 11 | Canceled, broken off, no answer | Works; ending a wait is up to the page | Canceled by the page or by `AbortSignal.timeout`: it ends at once and the server sees the connection closed. Broken off in the middle: `TypeError: Failed to fetch`. No answer, or half of one: the WebView was still waiting after 100 s, so only a limit set by the page ends it. Core sets one for every request (`web/src/api/limits.ts`): for a read 15 s to the first byte, then one repeat of up to 60 s where the server is there. That is from the code; the waiting was measured with requests of the test page (WebView 133) |
| 12 | The page's process ended | Works | Killed by the system's `kill -9`: the app opened the same page again by itself, with the text typed 3 s before |
| 13 | Five starts from the package and from the address | Works | Table below |
| 14 | The bar above the keyboard | Works from WebView 139 on, on Android 11 and later | [The lowest versions](#the-lowest-versions). WebView 149: the visual viewport shrinks from 890 to 610 px and the bar appears. The version is [Google's statement](https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets); 109, 113, 133, 139, 140 and 149 were tried |
| 15 | The page stays where it is when the keyboard opens | Does not work; fixed in [PR 232](https://github.com/PetalBook-Official/PetalBook-Core/pull/232) | The page was panned by 210 to 280 px. It is the same in Chrome. With the fix: 0 |
| 16 | Writing Chinese | Works | A small Pinyin keyboard of the test app composed and committed 你好，世界 in WebView 133 and 149, and 你好 in 109 and 113. Gboard and Samsung's keyboard: not tested |
| 17 | The system's back, by the gesture | Does not work with the history alone, nor in Chrome except for the search | Below |
| 18 | Drawing behind the bars, camera cutout | Works | `env(safe-area-inset-*)` gave 52 and 24 px upright, and 52 px at the side in landscape. The app has to choose dark icons for the status bar on a light page |
| 19 | Large system text (200 %) | Works | The text doubles and wraps, and nothing overflows sideways. In the bottom bar "Notifications" is cut to "Notific…" |
| 20 | Turning the phone | Works, with little room | In landscape 107 px of the page are left above a keyboard of 280 dp in the app, and 51 px in Chrome, where the cursor is out of view after typing. That was so before PR 232 too |
| 21 | Phone, tablet and the widths while unfolding | Works | Below |
| 22 | Older WebViews | Not supported before WebView 140 (decided) | [Below](#older-webviews) |
| 23 | New windows (`target="_blank"`) | Works, by the app | The app is told and learns the address: other sites go to the browser |
| 24 | First start without a network | Works | Installed anew, airplane mode on, no way to the server. Within 5 s: "Could not read the sign-in state: PetalBook cannot be reached…" with "Try again", and 3 s later "Not connected". With the network back the page recovered by itself: the first change after 1.5 s, home after 4.8 s. `navigator.onLine` said `true` all the time. A network that swallows requests instead of refusing them: not tested |
| 25 | Printing | Does not work; no longer offered with [PR 253](https://github.com/PetalBook-Official/PetalBook-Core/pull/253) | `window.print` exists and does nothing: no window, no `beforeprint`, no `afterprint`. Core takes its existence for "can print" and offers it. With PR 253, tried in the test app, the export dialog and the print view offer it no more. An app can print a WebView through the system (`createPrintDocumentAdapter`): not tested |
| 26 | A real phone | Not tested | |
| 27 | Passkeys | Not tested to the end | By default the page has no `PublicKeyCredential`. With `WebSettingsCompat.setWebAuthenticationSupport` it has in WebView 133 and 149, and says that the device can check who is there. Making one opened the system's window, "Create passkey on another device?". None was made or used: that takes a server's address that names the app. **WebView 113 does not support the setting** |

### Uploads

| Form | Sent | Received | Same content | Time |
|---|---|---|---|---|
| `FormData`, `Blob`, `ArrayBuffer`, `XMLHttpRequest`, 20 KB each | 20,000 | 20,000 | Yes | 23–51 ms |
| `FormData`, 50 MB | 50,000,000 | 50,000,000 | Yes | 8.5 s |
| `Blob`, 50 MB | 50,000,000 | 50,000,000 | Yes | 13.9 s |
| `ArrayBuffer`, 50 MB | 50,000,000 | 50,000,000 | Yes | 9.9 s |
| `ArrayBuffer` by `XMLHttpRequest`, as Core does, 50 MB | 50,000,000 | 50,000,000 | Yes | 10.9 s |

`XMLHttpRequest` reported progress 17 times in one run and 32 times in another. Memory was sampled during `FormData`, `Blob` and part of `ArrayBuffer`, not during `XMLHttpRequest`: at most 419 MB in the app's process (271 at the start) and 477 MB in the page's (384 at the start). The times are those of a busy machine.

### Starts

From the start of the process to the first page that can be used, in ms, by turns, after the app was ended:

| | 1 | 2 | 3 | 4 | 5 | Median |
|---|---|---|---|---|---|---|
| Package | 2665 | 2049 | 2310 | 3922 | 6653 | **2665** |
| Address | 3971 | 1881 | 3546 | 3756 | 2274 | **3546** |

The spread is wide because the machine was busy, so these show only that both ways work. The address was a server on the same machine; over the internet it would be slower.

### The keyboard

Before and after [PR 232](https://github.com/PetalBook-Official/PetalBook-Core/pull/232), a line low on the page tapped. The gray area is the test app's keyboard, 280 dp high.

![Chrome 149, before and after](android-web-view/keyboard-chrome.png)

![WebView 149, before and after](android-web-view/keyboard-web-view.png)

### Back

The gesture was a swipe from the left edge, on a page opened from home. In Chrome the browser answers it. In the app there were two ways: the app goes back in the WebView's history, or it hands the page an Escape key. "Page stays" and "page left" are about the page underneath.

| Open at the time | Chrome | App, history | App, Escape key |
|---|---|---|---|
| Nothing | Home is shown | Home is shown | Nothing happens |
| Search | Closes, page stays | **Stays open, page left** | Closes, page stays |
| Quick note | **Stays open, page left** | **Stays open, page left** | Closes, page stays |
| Settings (an address of its own) | Closes, back to "Me" | Closes, back to "Me" | Closes, back to "Me" |
| Version history | **Closes, page left** | **Closes, page left** | Closes, page stays |
| "Delete this page?" | **Closes, page left** (nothing deleted) | **Closes, page left** (nothing deleted) | Closes, page stays |
| Sidebar | **Closes, page left** | **Closes, page left** | Closes, page stays |

- With the keyboard up, the first swipe only puts the keyboard away, in every case.
- On home, with no history left, going by the history leaves the app even with the sidebar or the search open.
- `CloseWatcher` exists in the WebView but never hears the system's back, also not when the app hands on the back key itself (`dispatchKeyEvent` returns false). It does hear the Escape key. In Chrome it hears back, and Core's search is the only one that uses it.
- The Escape key does the right thing with every layer, but the app does not learn whether there was anything to close.
- The system's preview: with the finger held during the swipe, only the arrow at the edge was seen, in Chrome between two views of the page as well as in the app. The test app answers back itself and draws no preview; one left to the system is not tested.

### The lowest versions

**WebView 140 on Android 11.** Decided: nothing is written for older ones. The keyboard needs 139, which the measurements below are of; the version required is one higher. The page then learns of the keyboard by itself, and blurs and focus rings are right.

| System | WebView | The view when the keyboard opens | Bar above the keyboard |
|---|---|---|---|
| Android 11 | 139.0.7258.0 | 842 → 547 px | Works |
| Android 11 | 140.0.7339.0 | 842 → 547 px | Works |
| Android 10 | 139.0.7258.0 | 890 px, unchanged after minutes | **None; the keyboard covers the page** |
| Android 10 | 140.0.7339.0 | 890 px, unchanged after 4 s | **None; the keyboard covers the page** |

- **Android 10 is not enough,** though WebView 139 installs on it: its lowest version is API 29 ([source](https://chromium.googlesource.com/chromium/src/+/refs/tags/139.0.7258.160/build/config/android/config.gni), [announcement](https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY)). WebView's own code leaves the keyboard alone before Android 11 ([140's source](https://chromium.googlesource.com/chromium/src/+/refs/tags/140.0.7339.51/android_webview/java/src/org/chromium/android_webview/AwDisplayCutoutController.java)). Google's page on insets does not say so.
- **Blurs and focus rings in 139:** right. With the Tab key 8 controls that have a ring of Tailwind's were reached, and each showed it. (Measured on Android 10.)
- 139 and 140 are Chromium's own builds from the point where each version was branched, put into a plain emulator system. A phone gets a later build of the same version from Google.
- As the keyboard opened, the page was pushed up and then put back. On the busy test machine that took seconds. Whether it can be seen on a phone is to be checked on one.

### Older WebViews

Measured before the lowest version was decided, and kept as the reason for it.

Core as it is now, with the WebViews that came with the emulator's systems. "Shortened" means that the app makes the WebView shorter by the keyboard's height; "left alone" that it leaves the keyboard to the WebView.

| | 109 (Android 13) | 113 (Android 14) | 133 (Android 16) | 149 (Android 17) |
|---|---|---|---|---|
| Opens, signs in, edits, Chinese | Works | Works | Works | Works |
| Looks | **Colors, fills and soft lines missing** | **No blurs, no focus rings of Tailwind's**; text shows through the bar at the top | Right | Right |
| Keyboard, left alone | Not tested | Not tested | **Covers the cursor and the lower part of the page**; the cursor stood 130 px below the keyboard's edge | Works |
| Keyboard, shortened | Cursor in view, **no bar** | Cursor in view, **no bar** | Cursor in view, **no bar** | Not tested |
| Keyboard, shortened, with `keyboard.frame` | Not tested | Works, with the bar | Works, with the bar | Works, with the bar |

- **How bad it is before 139:** if the app leaves the keyboard to the WebView, one types without seeing it. If the app shortens the WebView, writing works, and what is missing is the bar with bold, italic, code, link, moving a block, undo and "close the keyboard". The bar at the top stays.
- **`keyboard.frame` is not needed.** It gave the bar back in 113 and 133. A finished change stays on the branch `feat/keyboard-frame`, unused.
- **Why 113 has no blurs and focus rings:** Tailwind registers its variables (`@property`) and reads them with an empty fallback, `var(--tw-blur, )`. WebView 113 takes the whole declaration for invalid. The computed style was `none` for `backdrop-blur`, `blur`, `invert` and `ring-2`, and `normal` for `tabular-nums`; in 133 all of them were right. With the Tab key, 133 reached 8 controls that have such a ring, and each showed it. 113 reached 9, and none did; 3 of them still changed the color of their border, and 6 showed neither a ring, an outline nor another border.
- 111 is the first version with `oklch()` colors. That number is Chrome's; 109 and 113 were tried.
- The emulator's Android 14 reports no touch pointer (`pointer: coarse` is false), so there Core also uses the spacing it has for a mouse. Android 16 reports one. Whether the system or its WebView makes the difference is not known.
- **How many phones have an older one: no data.** No public figures on WebView versions were found, only on Android versions, which do not tell: the WebView is updated apart from the system.

Left: 133, left alone. Middle: 133, shortened. Right: 133, shortened, with `keyboard.frame`. The same line was tapped.

![WebView 133, three ways](android-web-view/keyboard-web-view-133.png)

### Widths while unfolding

A page was open in the editor while the display went from 1080 to 1500, 1900 and 2208 px and back. (The emulator's hinge changes only its posture, so the display's size was set with the system's `wm size`.) The page saw 411, 571, 724 and 841 px, was not loaded again, and changed from the phone's to the tablet's layout. While folding up it was 514 px wide in a window of 411 px for 157 ms.

![Folded and unfolded](android-web-view/unfolding.png)

![Text at 200 %, and a page that draws behind the bars](android-web-view/large-text-and-cutout.png)

## Requests that lead elsewhere

What the app is asked, and what then happens:

| The page | Is the app asked first? | Result |
|---|---|---|
| Follows a link or a script to `/api/…` | Yes | Saved as a file. The app's own download follows no redirect |
| Posts a form to `/api/…` | Only by `shouldInterceptRequest` | Was shown as a page; now refused. The WebView then shows its own error page, so Core must not post forms there. It does not |
| Shows `/api/…` in a frame | Only by `shouldInterceptRequest` | Was shown; now refused, and the frame stays empty |
| Fetches an address that redirects on the same server | No | Followed |
| Fetches an address that redirects to another site | No | Blocked by the page's policy before anything is sent |
| Loads a picture that redirects to another site | No | **Followed and shown.** No cookie is sent, and only the origin (scheme and host) as referrer |

Without the page's policy, a fetch to another site was followed too, and a header the page had set went with it.

## Changes needed

### In Core

1. **Hide passkeys where the browser has no `PublicKeyCredential`**, or take them through `passkey.get` and `passkey.create`.
2. **Make every layer on a narrow screen a step of the history**, so that back closes only the topmost one. This is decided, and does not rest on `CloseWatcher`, which the WebView does not answer. The table above is to be measured again when it is done.
3. **Keep the security policy in the packaged page**, `connect-src 'self'` above all.
4. **Do not offer printing where it does nothing.** [PR 253](https://github.com/PetalBook-Official/PetalBook-Core/pull/253) does this, and names the call `page.print` for the apps to make later.

### In the contract

1. **Back**: the app hands the system's back to the WebView's history, and leaves it to the system where there is no history. No event is needed, and no Escape key.
2. **[§6.9](apps.md#69-carrying-requests), "No redirect is followed"**: on Android the shell cannot promise that for what the page fetches. The page's policy does, except for pictures. The row for Android should say that `/api` is not forwarded: the WebView sends it itself, since `shouldInterceptRequest` is not given a request's body.
3. **An answer of `/api` is never a page or a frame**: on Android the shell refuses it in `shouldInterceptRequest`, when the request is for the main frame or accepts `text/html`.

### In the app

1. Draw behind the bars, and pass the insets on to the WebView without consuming them, the keyboard's too.
2. Ask for Android 11 (`minSdk` 30), and look at the WebView's version at the start: before 140 show a page that asks to update it, in place of the interface.
3. Handle downloads, `blob:` files, the file chooser with the camera, new windows and the end of the page's process. The WebView does none of these by itself.
4. Choose the color of the status bar's icons.
5. Switch passkeys on (`setWebAuthenticationSupport`) where the WebView supports it, and have the server's address name the app. Whether that is enough is to be tried with a real server.
6. Expect no live updates in the background: Core closes its stream there, and in the one run of 10 minutes the page itself stopped after about a minute. What must arrive on time needs a push message.

## How it was measured

The test app (Kotlin, `targetSdk` 36, `WebViewAssetLoader.setDomain`) is a Git repository on the development machine, not on GitHub. It serves the built interface from the package under the server's https address. `/api` goes through a local proxy to Core's sample data, and the proxy refuses every other host. A page of its own checks uploads, streams, storage and redirects, and the server compares sizes and SHA-256.

Not covered: a real PetalBook server, real sign-in providers, and Google Play.
