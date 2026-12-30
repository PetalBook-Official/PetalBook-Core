# The connection to the server

How the web app decides whether PetalBook can be reached, what it does with a request that is not answered, and what it says. The server's side is in [api.md](../api.md), "Answers that never came".

## What counts as an answer

- An answer is the server's when it carries `PetalBook-API: 1`. Everything else is some network's, proxy's or sign-in page's, whatever its status: it signs nobody out, saves nothing and is never shown as the server's words.
- An answer whose body does not arrive whole is no answer.
- `api/exchange.ts` is the only place that reads an answer; every request goes through it.

## Every wait ends

The limits are in `api/limits.ts`. A request ends when its first byte, its next bytes or its upload stop coming for too long. A body that keeps moving is never ended for being long. Until something is said of an upload on its way (the apps' web view says nothing at all), its silence means nothing: it has the time its size needs at 8 KB a second, and then the wait for the answer. Reads are repeated once by themselves.

## A change whose answer was lost

- Every change carries `PetalBook-Request`, an id made once per action (`api/writeIds.ts`).
- When its answer is lost, the state is decided first (below). If the server answers, and is still the same one (`PetalBook-Instance`), the change is sent once more with the same id: the server then makes it once, or answers as it did.
- An import is such a change too. Sign-in, sign-out, drafts and commits are never sent again.
- Otherwise the person is told that the result is not known. The same action, pressed again within 10 minutes, takes the same id.
- "Try again" is said only while the server that remembers the change answers. While none does, or when another one came back, the person is asked to look first; after an import always, as pressed later than the server remembers it, it makes all its pages again. A press meanwhile is not sent if the server turns out to be another one, and says so once; the press after it is a new change.
- A later change can have undone the lost one, and its id would then bring back an old answer and change nothing. So a change that was made, or may have been, ends the ids kept from before it. An id of something that is made anew each time (a page, a file, an invitation) ends only with a deletion; otherwise it would be made twice.

## States

`lib/connection.ts` decides, in one place, and requests follow it at once.

| State | Meaning |
|---|---|
| good | Nothing speaks against it |
| doubt | A request got no answer, or none for 5 seconds; or the computer slept. A ping (`/api/ping`) is asking |
| away | Two pings failed: one within 5 seconds, one 2 seconds later within 8. One is enough when the system says that it is offline too |

- Any answer of the server's makes it good again, also a late one.
- Bytes that arrive or go out are proof for 10 seconds.
- One ping at a time, shared by all. It goes out at once when a person waits, otherwise within 3 seconds at random.
- While away the next pings follow after 5, 10, 20, 40 and then every 60 seconds, each up to half longer or shorter; in a window that is visible after 15 seconds at most, unless the server or its gateway says that it is not up: the system does not always tell of a network that returns. At once when the network changes, the window is looked at or focused again, or somebody presses Try again. A hidden window asks only while it holds unsent text, or when a poll of its own is due (the notices a person wants while looking elsewhere).
- `navigator.onLine` is a hint. It never decides alone.
- A timer that fires more than 10 seconds late means that the computer slept: what was on its way is ended, and nothing is judged for 5 seconds.
- All times come from `lib/clock.ts`: `performance.now()`, and the date where it runs ahead of it, because on macOS and Linux the former stands still during sleep. A date set back moves nothing.

## While away

- Polls stop (`lib/connectionWatch.ts` takes the focus from React Query). Only pings go out.
- A change is sent only after a ping was answered. If none is, it was certainly not made, and that is said.
- What has been silent for 10 seconds is ended.

## Coming back

- What is on screen and could not be read is read again by itself: after 15 seconds, a minute, then every 5 minutes, and at once when the state becomes good. The server's own `Retry-After` is kept, with up to a quarter more.
- Before that, a read that met a 5xx is asked for once more: after the time in `Retry-After` when that is 5 seconds or less, whoever names it; otherwise after a second when PetalBook answered, and when a proxy did, as soon as a ping shows whether the server is there. Only when that fails too is there an error, and its words are those of what is known by then.
- When the server was away, every window comes back at the same moment. So a screen with nothing on it asks at once, one that shows something within 15 seconds, unsent text goes within 5, and event streams open after 1 to 5 seconds. After a failure of one's own network, or a press, nothing waits. A draft or a preference that is stored by itself is no press.
- A draft that got no answer, or a fault of the server's, while the server can be reached is tried again after growing waits ([storage-and-sync.md](storage-and-sync.md), 4.4).
- Text that no editor is open for is sent by itself, one page at a time, after the open editors ([storage-and-sync.md](storage-and-sync.md), 4.4, "Sent by itself").

## The code of a page

Each page is a file of its own that is read when it is first needed (`lib/chunk`). In an app all of it is in the package, and none of this section applies.

- **Read ahead.** Once the first page is there, the code of the usual pages (the home page, a document with its editor, a list's table and tools, the settings; the lists and the search are in the app itself) is read, one file after the other (`lib/preload`, `readUsualWhenIdle`). Each waits until the browser is idle and the person has not typed, pressed or scrolled for a second, since what is read is also run. Nothing is read on a connection that saves data or is 2g; after a loss the rest is read when the connection is back. The administration is read only when somebody who has one reaches a way in.
- **A page whose code is not there is not gone to while nothing answers** (`lib/codeGate`). The person stays where they are with everything typed, and a message says so: not connected, and this page cannot be opened right now. That the text is kept on this device is added only when some was written that the server does not have, and it is there. Nothing is asked about unsaved text, as nothing is left. This holds for links, buttons, Back and Forward. The browser has already moved for the last two when the app hears of it: the router is not told, and the browser is sent back the same way, so the address and what lies before and after it are what they were.
- **How that is known.** Code that was read, or a server that was heard within the last second: the move is made at once, with the page's shape. Otherwise the server is pinged first, and the move waits for that one short answer; after a second that is said. The code itself is not asked for meanwhile, because a browser keeps an `import()` that hangs for as long as the page lives. When the system says that it is offline the code is tried all the same: the browser may have kept the file.
- **When the connection is back** the message offers the page, and a press goes there. It never opens by itself: by then the person may be typing again.
- **When the connection goes during the reading**, the part's place says so, with Try again, under the page's own bar. It is read again by itself when the connection is back: nothing can have been typed there. A dialog has no place in the page, so it says it in a message and is not opened.
- **A file that is gone** after an update looks the same to the browser. So the server is asked, and the page is loaded again for the new build, once, only when it answers (`lib/staleChunk`). Offline that reload would put the browser's error page in the app's place.

## A page with unsent text

A page that gets no answer has the notice of "What is said". One with text on this device that the server does not have opens on that text, in the editor (`components/editor/unreadPage.ts`, `EditorHost`).

- It is the person's own text of that page, as `draftsToOpen` gives it. Without write access as far as it is known, or with a text this version cannot read, the notice stays. So it does when only the title was written and the text under it is not known any more: an empty page would look like the page.
- In an app, a text the server has already opens the same way when its space is with the device and the device has not fetched that page yet ([server-spaces-offline.md §4.3](milestones/server-spaces-offline.md#43-online-and-offline-in-the-window)).
- In an app a page that was opened before opens the same way without such a text, to begin one ([apps.md §9.5](apps.md#95-show-then-renew)). A browser keeps no pages.
- What stands in for the page comes from the copy, from what this window read before the page was left (`editor/lastRead.ts`, in memory, a few pages), and from what a list says of it. There is no cache of pages.
- The save controller begins with a step that reads the page (`Unread` in `editor/saveController.ts`). Nothing is sent before it. Until something is typed the copy stays as it was found, with its mark, so that a later text of another window is known as later.
- Where nothing was typed, the copy is looked at again when the page has been read (`copyNow`). A text of another window that goes on from it is shown and sent in its place. When the copy is gone and the server has neither it nor a later one, it was let go in another window: nothing is sent and the person is asked, and asked again if they leave without an answer.
- Once the page is read, the text as it is by then goes through the same rule as at any opening (`planReturn`, `planRestore`): it goes on, or the person is asked, or the server's text is shown when it has this one or a later one. All of it happens in one go and in the same editor, so the caret, the undo steps and what is being typed stay.
- When the page is gone or may not be opened any more, nothing is sent. The text stays on screen and on this device, as in any open editor, and the next opening offers it.
- Left before the page was read, the text waits and goes like any other (`editor/draftSender.ts`).
- What is around the page says in its own place that it cannot be read: backlinks, history, sharing, pictures. The folders stay as they were last read.
- A page shared on its own is not opened this way, and the app itself does not start without a connection.

## Few connections

Over HTTP/1.1 a browser opens 6 connections to a server. At most 4 reads run at once there, so that a change and a ping always find one free. The newest read goes first; one that has been silent for 10 seconds makes room for one that waits, at most once in 10 seconds, and never a repeat.

## What is said

- The label at the bottom of the window (`lib/connectionLabel.ts`) follows more slowly than the state: it appears after 2 seconds away and goes after 3 seconds good. Away again within 2 minutes, it stays until 30 seconds passed without a failure.
- On this computer's own pages nothing is connected: what does not answer is the app itself (its engine starts again). All of these words are others there ("PetalBook is not responding"; `local` in `i18n/connection`).
- **The bar at the top** (`components/OfflineBar`, `lib/offlineBar`) says "Not connected" in the label's place, on every page with the app around it, the administration included, and on a page shared from outside, also for a reader without an account. The sign-in pages, the screen before the session is read and the print view keep the label. "Unstable", "slow" and "loading" are always the label's.
  - It is the announcement bar's row (`layout/TopRow`), on a gray that no announcement has, with Try again and nothing to close. It comes with the label. When the label goes, it turns green and says "Connected again" for 2 seconds, and goes.
  - A connection that comes and goes does not move the page each time: while the label says "unstable", the bar comes back only after 10 seconds away. After such a return it does not say "Connected again".
  - The reason stands after it only where it is known: the system reports no network, something else answered, or the server is not up.
  - That the text is kept on this device and will be sent is said only when it is true of every text the server does not have (`allGoByThemselves`, `anyStuck`). It is not said with a text that needs the person, one put aside, one of a page shared on its own, a conflict or a refused save in an open editor, or a text this device could not store.
  - Another row above the app (an announcement, a view as a person, a session for one organization) keeps the top of the window. This one stands under it, lower and in one line, so nothing that was there moves: 44 px, 36 in a window less than 500 px high.
  - It comes down from over the window's edge, or from under the row above it, and goes back there. The page and its bars go with it in one motion, with a page's time and curve (400 ms). The page is laid out at once as it will be, and each part goes there from where it stood, so that nothing is left to jump at the end. Where the page is scrolled only the bars go.
  - **Try again** is seen to do something: for at least 0.8 seconds the cloud is an arrow that turns (it stands with less motion) and the words are "Trying again". If nothing answered, the cloud is back with "Still not connected" for 3 seconds (`lib/tryAgain`). A screen reader hears both from the label's region. Trying by itself says nothing.
  - The same row says that the app's own engine for the spaces kept on the device stays stopped (`engineStopped` in `api/engine`), in the words of this computer's pages and with Restart in place of Try again. It comes before the connection: once the engine is there again the row says that, and then "Not connected" if that is still so. It is there with a space on the device's side or without a connection, as nothing else needs the engine.
  - The same row says that the app is too old for the server and has to be updated (`lib/appTooOld`; api.md, "An app that is too old"), once there is a connection: "Not connected" and the stopped engine come before it. Where the app updates itself it has "Check for updates"; where the shell can open the app's page in its store (`update.store`), "Update". Leaving a page says nothing more of a text that is on this device; one that could not be kept there is asked about and shown, as ever. To everything else in the app such a refusal is a request that did not go out (`lost` in `api/client`): what was read stays, a page with unsent text opens on that text, and every change waits on the device. It ends with the first answer to a request that an old app does not get.
  - When it has nothing of that to say, the same row says of the page that is open that a newer version made it and that it is only read (`lib/newerPage`; api.md, "Pages of a newer format"), also of a page shared on its own. Where the app can bring an update (the two abilities above) it says so and has the same button; elsewhere it says only that the page can be viewed. While something else has the row, the lock in the page's own bar says why.
    - It belongs to the page: it comes with it and goes with it. Where the format is known when the page is first drawn, both are laid out in the same step and nothing moves afterwards. On a phone it waits for the slide, as everything in this row does. From one such page to the next it stays, for up to 2 seconds also while the next one is read.
  - What is read stays in its place where the page is scrolled, and so does the line being written, also on a page too short to be scrolled. Where that line cannot be held (at the very top), the bar waits until nothing was typed for 1.5 seconds. It also waits while one page slides over another (`layout/topRowMotion`).
  - With a keyboard on the screen it is not there, as the announcement bar is not: the page is laid out for what the keyboard leaves. The save state's icon says it meanwhile.
- "Slow connection" only when a ping took over 2 seconds, until three answers in a row did not.
- After 10 seconds of loading that is said, with Try again; after 5 where nothing is on the screen but the bars of the wait (`lib/bareWait`).
- An error names the reason only as the last ping showed it. A browser does not say why a request failed, so nothing is guessed.
- What could not be read says so where it would have been (`ErrorState`), and the app around it stays usable: a part of a page or a dialog in its own box, a list in the list's place, a page under its bar. The whole screen is used only when nothing else can be shown: the app was opened and the session could not be read. What was read before stays when reading it again gets no answer.
- Such a notice gives the reason only for what got no answer; a refusal or a fault keeps its own words. That the system reports no network only picks the words: whether PetalBook can be reached is the pings' to decide.
- Under the bar such a notice does not say the state or its reason again. It says what that means there ("This page cannot be opened right now") and has its own Try again. It says so from the first moment, so that its words do not change when the bar comes. In a dialog, which may cover the bar, it says it all.
- Where there is no bar: while a notice is in view, the label is not seen to say "Not connected" again, nor between one such page and the next (`lib/awayNotice.ts`). A screen reader hears it from the label alone, whose region is always there; the notice is no live region of its own, and nor is the bar. That the connection is back is heard from there too, where the bar says it.
- On a page that is edited the save state is such a notice: its icon says offline as long as the label would, also with nothing unsaved. Where it has something more urgent to say, or cannot be seen, the label is there. The bar is there beside the icon, which has no words of its own until it is pressed.
- The label and the messages at the bottom of the window stand above a page's bar of tools (`--edit-bar`).
- Try again in a notice asks for the server first, and reads only once it answers, so that the notice does not go and come. It takes at least 0.8 seconds too.
