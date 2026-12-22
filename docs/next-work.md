# Work that is free to take

[简体中文](next-work.zh-CN.md)

Tasks in Core and Server that anyone, on any machine, can take. The apps for iPhone and iPad have their own [plan](https://github.com/PetalBook-Official/PetalBook-iOS/blob/main/docs/plan.md).

**How to take one.** Read [`CONTRIBUTING.md`](../CONTRIBUTING.md), "Work from several places". Look at the open pull requests first: a draft with the task's branch name means it is taken. Otherwise make the branch from the latest `main` and open a draft with the first commit. One task at a time. The maintainer merges, and takes finished tasks out of this page.

**Taken, please leave alone:** motion after loading (`feat/loading-motion*`), motion of the administration (`feat/admin-motion`), and in PetalBook-Desktop the title bar and the server window.

**For every task:** a failing test before each fix, the repository's own checks, English and Chinese texts, and what was not tried is called "not tested". Changes that can be seen follow [`motion.md`](design/motion.md) and carry pictures at 375, 768 and 1280 px, light and dark; the owner sees them before they are merged. There is no released version yet: change the schema in place, without migrations.

| # | Task | Repository | Best on |
|---|---|---|---|
| 1 | The steps of signing in | Core | Any |
| 2 | Count what public sites send | Server, Core | Linux |
| 3 | Offer interface updates | Core, Server | Linux |
| 4 | Tests that fail now and then | Core, Server | Linux |
| 5 | Small faults | Core | Any |
| 6 | The interface in Firefox and WebKit | Core | Linux |
| 7 | The desktop app on Linux | Desktop | Linux with a screen |
| 8 | Our interface in an Android app: a trial | Core (the report) | Linux with KVM |

## 1. The steps of signing in

Branch `feat/sign-in-steps`. `web/src/pages/auth/`.

- **No button for single sign-on on the first step.** Continue finds the organization by the domain of the address. Remove the button and its texts; `/login/sso` leads to `/login`. The passkey has a whole row again.
- **An organization where single sign-on is optional:** the address with Change; the main button "Sign in with {organization} SSO" (通过{组织} SSO 登录); a divider; then one list that looks like the first step: mailed code, password, the providers, passkey, each only where it is on. No loose links below the button.
- **Where it is required,** after a canceled or failed transition: the reason, the same main button, and one quiet button "Sign in with a password" (使用密码登录), with no remark about who may use it. A refusal after the password names the reason and leads back to the main button. The page must not reveal before that which accounts may use a password.
- **The code step:** its links ("Use a password instead", "Use another address", "Other ways to sign in") stand in one quiet row.
- **On phones no card frame:** the page is the card. Frames are for wide windows.

## 2. Count what public sites send

Branch `feat/publish-traffic` in both repositories. Counting only: nothing is limited or refused.

- A wrapper around the response counts the bytes really sent for each published site: a range counts as its part, a 304 as nothing, an aborted download as far as it went. It passes `ReadFrom` on, so that `sendfile` stays in use.
- Table `publish_traffic(day, space_id, sent, pictures, downloads, told)`, primary key `(day, space_id)`, without a foreign key, so that deleting and restoring a space does not reset the day. Rows older than 35 days are deleted once a day. Pictures are png, jpg, gif, webp, avif and svg; every other file is a download; pages and theme files count in `sent` only.
- Counters are in memory and written once a minute in one transaction, for sites that had readers. Nothing is written during a request. A failed write loses nothing; a restart goes on with the day.
- One address counts for at most 200 MB per site and day in `pictures` and `downloads`, and in full in `sent`. Addresses are held in memory only, at most 100,000, and forgotten at midnight UTC.
- Requests per address to public pages: 3,000 a minute instead of 300, which a class behind one address reaches today.
- The time limit for sending a public file or an administrator's download of an export follows its size: a minute and the size at 64 KB/s, at least the present 5 minutes.
- The administration shows the sites by traffic, today and in 30 days, with the existing way to take one down.
- `docs/api.md` says that nothing about readers is recorded. It becomes: "For each published site, the number of bytes sent is kept per day, for 35 days. Nothing about a reader is recorded, and there are no analytics."
- SQLite and PostgreSQL both.

## 3. Offer interface updates

Branch `feat/interface-updates`. The rules are [`apps.md`](design/apps.md#10-updates-and-compatibility) §10; the app's half is in the iOS plan.

- **Core:** a command in `scripts/` that packs a built interface, writes the list for a platform (`serial`, one interface for each line of app versions, size and hash) and signs its exact bytes with Ed25519. The private key is a file named on the command line; it is never in a repository, a log or on the server. A second mode checks a list and its packages the way an app does.
- **Server:** serves `/app/ui/<platform>.json`, its `.sig` and the packages from a directory given by a setting, off by default. Only names the list may have, never a path outside the directory; the right types and caching (the list for minutes, a package for good); whole files only appear when complete.
- Tests with a key made in the test: every refusal that §10 names, a list replaced while it is read, and a request for a file that is not offered.

## 4. Tests that fail now and then

One branch for each. Find out why by running it many times under load; a longer wait is not an explanation.

- Server: `TestOneSlowFileDoesNotFailTheOthers` (`internal/assetrepo`).
- Core: `reportPages.test.tsx`, "is not there on a server without accounts".
- The contract suite with accounts: an export job runs out of time.
- Core, on Windows: `TestRemoteTimerSyncsOpenSpacesAndNotClosedOnes` (`cmd/petalbook-engine`), "the space in use was closed", although a space may be idle for 3 seconds there. Find out first whether a request that is still running counts as use: if it does not, this is a fault of the engine and not of the test.

## 5. Small faults

One branch for each.

- `FeedbackDialog.tsx` works out the keyboard's height from `innerHeight`, which is wrong inside an iPhone app. Use the shared `use-visual-viewport`.
- Errors of the local engine speak of a server. In the local app they name this computer.
- A copy that synchronization makes of a page in conflict should never be public, even when the page is. Check every way such a copy is made, with a test for each.
- On macOS, `git fsmonitor--daemon` runs for hours and counts as a Git at work, so stale lock files stay (`engine/gitstore/gitrunning_darwin.go`). It never holds these locks: leave it out, by its arguments. A process whose arguments cannot be read still counts. Needs a Mac.

## 6. The interface in Firefox and WebKit

It was seen in Chrome only. Use the mock server (`npm run dev:mock:accounts` in `web/`) with Firefox and Playwright's WebKit, at 375, 768 and 1280 px, light and dark: home, lists, a page being written, to-dos, search, notifications, settings, the administration, signing in. Repair what is wrong, one fault for each pull request. Add no browsers to CI. Safari and real devices are in the iOS plan.

## 7. The desktop app on Linux

**Waits for** the title bar in PetalBook-Desktop (`feat/title-bar`). On a real desktop, GNOME and KDE if possible, X11 and Wayland: minimize, maximize and close; dragging and double-clicking the bar; full screen; two screens and 150 % scale; typing Chinese with fcitx5 or ibus; notifications; opening links and files; starting again after a crash. Report each as right, wrong or not tested, and repair what is wrong.

## 8. Our interface in an Android app: a trial

Not the app: a small test app that shows whether the interface can be carried in the package, as on iOS ([how it was measured there](https://github.com/PetalBook-Official/PetalBook-iOS/blob/main/docs/packaged-web.md)), and what the contract with the shells (`design/apps.md` §7) has to allow for Android before it settles. The app itself begins when navigation and sign-in work on iOS.

- Kotlin and the system's WebView, no framework around it, target API 36. Core's built web app is in the package and served by `WebViewAssetLoader` at an `https` address; `/api` goes to Core's mock server on this machine. Never a real account or real pages.
- **Check:** opening, editing and saving; cookies and storage after a restart; live updates, also after the background; uploads as `ArrayBuffer`, `Blob` and `FormData`, 20 KB and 50 MB, with size, SHA-256, progress and memory; choosing a file and taking a picture; downloads and `blob:` files; copying and pasting; canceled, cut off and silent requests; the web view's process ended; five starts of the package and of the address.
- **What is Android's own:** the bar over the keyboard and Chinese typing in the editor; the system's back gesture, also with a dialog open; edge to edge, the camera's cutout; large system text; turning; the widths of a phone, a tablet and a folding phone while it unfolds; an older WebView: name the oldest version that works.
- The emulator without a window, one at a time. The licenses of the Android tools are accepted by the owner, not by whoever does the task. A real phone comes last, together with the owner.
- The code stays on the machine, in a Git repository of its own, until PetalBook-Android exists. Nothing goes to Google Play.

**Result:** `docs/design/android-web-view.md` with its Chinese version: at the top whether it works and on which conditions, then a table with works, does not work or not tested for each check, and what Core should change. Faults of Core get their own pull requests.
