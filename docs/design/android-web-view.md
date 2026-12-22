# The interface inside an Android app

[简体中文](android-web-view.zh-CN.md)

**It works, with conditions.** Core's interface can be carried in the package on Android as on iOS, with Kotlin, the system's WebView and nothing else. Uploads are simpler than on iOS: every form arrives whole and reports its progress. **Everything here was measured on an emulator**, with sample data. No real phone has been tried yet.

The conditions:

1. **The app must draw behind the system bars, and the page must learn of the keyboard.** From WebView 139 on it notices by itself. For older ones Core has to listen to `keyboard.frame`, a small change that was tried and works from 113 to 149. Below 111 the interface loses its colors.
2. **Core must make every open layer a step of the history on a narrow screen.** Today going back leaves the page under an open menu, dialog or sidebar, and sometimes keeps the dialog. Once that is done the app only goes back in the history, and leaves back to the system where there is none.
3. **The app cannot stop redirects of what the page fetches.** The WebView follows them by itself and does not ask. What protects here is the page's own security policy, which must stay as strict in the package as it is on the server.
4. **The app downloads the server's files itself, and refuses every answer of `/api` as a page or a frame.**
5. **Passkeys need the app.** This WebView has no `PublicKeyCredential`, yet Core shows the button.

## Results

"Works", "does not work" and "not tested" are about Core's interface in the test app. Unless a row says otherwise: emulator with Android 17 (API 37.2), WebView 149.0.7827.5, 411 × 914 px.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Open, sign in, edit, save | Works | The draft reached the server (`PUT`, 200) and so did the saved version (`POST …/commit`, 200) |
| 2 | Cookie | Works | An `HttpOnly` cookie went back with every request; `document.cookie` was empty, and the page saw no `Set-Cookie`. The page is same-origin with the server, so `Origin`, `Referer` and `Sec-Fetch-Site` are what a browser sends |
| 3 | After the app was ended and started | Works | Still signed in; the text was there; `localStorage` and `IndexedDB` held the same values |
| 4 | Live updates | Works | Five messages, one each second, 0.20 to 0.22 s late. In the background for 25 s the stream went on: 26 messages, none missing, the same connection. Longer times and a phone that saves power: not tested |
| 5 | Uploads | Works | Table below |
| 6 | Choosing files, taking a photo | Works | A file of 300,000 bytes and a photo of 72,795 bytes arrived with the same SHA-256. Several files at once: not tested |
| 7 | Downloads | Works, by the app | 300,000 bytes, same SHA-256, kept in Downloads through the system's window |
| 8 | `blob:` downloads | Works, by the app | The page's policy forbids fetching a `blob:` address, so a script of the app keeps the object when its address is made. Core has no such download today |
| 9 | Copy and paste | Works | Text and a picture copied by the page and pasted with the system's paste key. Reading the clipboard without a paste is refused (`NotAllowedError`); Core does not do that |
| 10 | Pictures and video | Works | A video of 60 s played, moved to 50 s in 0.18 s and played on, with range requests |
| 11 | Canceled, broken off, no answer | Works, with no limit of its own | Canceled by the page or by `AbortSignal.timeout`: it ends at once and the server sees the connection closed. Broken off in the middle: `TypeError: Failed to fetch`. No answer, or half of one: the WebView was still waiting after 100 s, so only a limit set by the page ends it. In `src/api` Core sets one for the saved views alone (WebView 133) |
| 12 | The page's process ended | Works | Killed by the system's `kill -9`: the app opened the same page again by itself, with the text typed 3 s before |
| 13 | Five starts from the package and from the address | Works | Table below |
| 14 | The bar above the keyboard | Works from WebView 139 on; does not work before without a change | [Older WebViews](#older-webviews). WebView 149: the visual viewport shrinks from 890 to 610 px and the bar appears. The version is [Google's statement](https://developer.android.com/develop/ui/views/layout/webapps/understand-window-insets); 109, 113, 133 and 149 were tried |
| 15 | The page stays where it is when the keyboard opens | Does not work; fixed in [PR 232](https://github.com/PetalBook-Official/PetalBook-Core/pull/232) | The page was panned by 210 to 280 px. It is the same in Chrome. With the fix: 0 |
| 16 | Writing Chinese | Works | A small Pinyin keyboard of the test app composed and committed 你好，世界 in WebView 109, 113, 133 and 149. Gboard and Samsung's keyboard: not tested |
| 17 | The system's back, by the gesture | Does not work with the history alone, nor in Chrome except for the search | Below |
| 18 | Drawing behind the bars, camera cutout | Works | `env(safe-area-inset-*)` gave 52 and 24 px upright, and 52 px at the side in landscape. The app has to choose dark icons for the status bar on a light page |
| 19 | Large system text (200 %) | Works | The text doubles and wraps, and nothing overflows sideways. In the bottom bar "Notifications" is cut to "Notific…" |
| 20 | Turning the phone | Works, with little room | In landscape 107 px of the page are left above a keyboard of 280 dp in the app, and 51 px in Chrome, where the cursor is out of view after typing. That was so before PR 232 too |
| 21 | Phone, tablet and the widths while unfolding | Works | Below |
| 22 | Older WebViews | Works from 113 on; the keyboard needs a change before 139 | [Below](#older-webviews) |
| 23 | New windows (`target="_blank"`) | Works, by the app | The app is told and learns the address: other sites go to the browser |
| 24 | First start without a network | Works | Installed anew, airplane mode on, no way to the server. Within 5 s: "Could not read the sign-in state: PetalBook cannot be reached…" with "Try again", and 3 s later "Not connected". With the network back the page recovered by itself: the first change after 1.5 s, home after 4.8 s. `navigator.onLine` said `true` all the time. A network that swallows requests instead of refusing them: not tested |
| 25 | Printing | Does not work | `window.print` exists and does nothing: no window, no `beforeprint`, no `afterprint`. Core takes its existence for "can print" and offers it. An app can print a WebView through the system (`createPrintDocumentAdapter`): not tested |
| 26 | A real phone | Not tested | |

### Uploads

| Form | Sent | Received | Same content | Time |
|---|---|---|---|---|
| `FormData`, `Blob`, `ArrayBuffer`, `XMLHttpRequest`, 20 KB each | 20,000 | 20,000 | Yes | 23–51 ms |
| `FormData`, 50 MB | 50,000,000 | 50,000,000 | Yes | 8.5 s |
| `Blob`, 50 MB | 50,000,000 | 50,000,000 | Yes | 13.9 s |
| `ArrayBuffer`, 50 MB | 50,000,000 | 50,000,000 | Yes | 9.9 s |
| `ArrayBuffer` by `XMLHttpRequest`, as Core does, 50 MB | 50,000,000 | 50,000,000 | Yes | 10.9 s |

`XMLHttpRequest` reported progress 17 times in one run and 32 times in another. Over the four uploads of 50 MB the app's process grew from 271 to 419 MB and the page's process from 384 to 477 MB. The times are those of a busy machine.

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

### Older WebViews

Core as it is now, with the WebViews that came with the emulator's systems. "Shortened" means that the app makes the WebView shorter by the keyboard's height; "left alone" that it leaves the keyboard to the WebView.

| | 109 (Android 13) | 113 (Android 14) | 133 (Android 16) | 149 (Android 17) |
|---|---|---|---|---|
| Opens, signs in, edits, Chinese | Works | Works | Works | Works |
| Looks | **Colors, fills and soft lines missing** | Text shows through the bar at the top | Right | Right |
| Keyboard, left alone | Not tested | Not tested | **Covers the cursor and the lower part of the page**; the cursor stood 130 px below the keyboard's edge | Works |
| Keyboard, shortened | Cursor in view, **no bar** | Cursor in view, **no bar** | Cursor in view, **no bar** | Not tested |
| Keyboard, shortened, with `keyboard.frame` | Not tested | Works, with the bar | Works, with the bar | Works, with the bar |

- **How bad it is before 139:** if the app leaves the keyboard to the WebView, one types without seeing it. If the app shortens the WebView, writing works, and what is missing is the bar with bold, italic, code, link, moving a block, undo and "close the keyboard". The bar at the top stays.
- **What `keyboard.frame` takes:** the version tried added 21 lines in two files (`lib/shell.ts` and `hooks/use-visual-viewport.ts`). It still needs tests. The iPhone's app does not send the event, so nothing changes there. The app then does the same on every version and need not ask for 139.
- **The lower limit is 111**, the first with `oklch()` colors. That number is Chrome's; 109 and 113 were tried.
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
| Loads a picture that redirects to another site | No | **Followed and shown.** No cookie is sent, and only the origin as referrer |

Without the page's policy, a fetch to another site was followed too, and a header the page had set went with it.

## Changes needed

### In Core

1. **Listen to `keyboard.frame`** ([apps.md §7.2](apps.md#72-calls-and-events-version-1)) if WebViews from 111 to 138 are to be supported. The event is in the contract, and nothing in Core receives it.
2. **Hide passkeys, or take them through `passkey.get` and `passkey.create`,** where the browser has no `PublicKeyCredential`.
3. **Make every layer on a narrow screen a step of the history**, so that back closes only the topmost one. This is decided, and does not rest on `CloseWatcher`, which the WebView does not answer. The table above is to be measured again when it is done.
4. **Keep the security policy in the packaged page**, `connect-src 'self'` above all.
5. **Do not offer printing where it does nothing**, or hand it to the shell. The contract has no call for it.

### In the contract

1. **Back**: the app hands the system's back to the WebView's history, and leaves it to the system where there is no history. No event is needed, and no Escape key.
2. **[§6.9](apps.md#69-carrying-requests), "No redirect is followed"**: on Android the shell cannot promise that for what the page fetches. The page's policy does, except for pictures. The row for Android should say that `/api` is not forwarded: the WebView sends it itself, since `shouldInterceptRequest` is not given a request's body.
3. **An answer of `/api` is never a page or a frame**: on Android the shell refuses it in `shouldInterceptRequest`, when the request is for the main frame or accepts `text/html`.

### In the app

1. Draw behind the bars, and pass the insets on to the WebView without consuming them. With `keyboard.frame`: shorten the WebView by the keyboard, pass that inset on as zero, and send the event.
2. Handle downloads, `blob:` files, the file chooser with the camera, new windows and the end of the page's process. The WebView does none of these by itself.
3. Choose the color of the status bar's icons.

## How it was measured

The test app (Kotlin, `targetSdk` 36, `WebViewAssetLoader.setDomain`) is a Git repository on the development machine, not on GitHub. It serves the built interface from the package under the server's https address. `/api` goes through a local proxy to Core's sample data, and the proxy refuses every other host. A page of its own checks uploads, streams, storage and redirects, and the server compares sizes and SHA-256.

Not covered: a real PetalBook server, real sign-in providers, and Google Play.
