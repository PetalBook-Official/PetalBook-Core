[中文](motion.zh-CN.md)

# Motion

How the web app moves: which changes have a transition, how long it takes, and what it may never do. The tokens and classes are in `web/src/motion.css`, the script side in `web/src/lib/motion.ts`, the shared components in `web/src/components/ui/motion.tsx`. A change to the interface ships with its motion.

## What motion is for

- It shows what became what: the address typed on one step is the address shown on the next; a message pushes what is below it, it does not replace it.
- It answers a touch at once, and says that something is still running when it takes a while.
- It is never decoration. A change that explains nothing gets a plain fade, or nothing.

## Rules

1. **Nothing waits for motion.** No request, navigation, focus or keystroke. The finished page is put in place first and the motion is drawn over it: the new field has the focus and takes text in the first frame.
2. **It can be cut short.** The next change starts from the finished page. Two changes in quick succession end in the right place, with nothing left over.
3. **Copies are for the eye alone.** What leaves is a copy: inert, out of the accessibility tree, without ids, names or roles. What was typed is still to be read in it, but for secrets: a password, shown or hidden, a one-time code, and every field marked `data-secret` (a token, a key, a link with a token in it) never put their value into a copy. A hidden one has as many dots, any other is empty. A field is taken for a secret when it is `type=password`, or was at any time, or has `autocomplete` `one-time-code`, `current-password` or `new-password`; a new secret field of any other kind takes `data-secret` (`hideSecrets`, `exitGhost.ts`).
4. **Less motion means none.** With `prefers-reduced-motion`, nothing moves, no copy is made, and the page is the same. The one exception is a sheet, which fades in 150 ms. What waits before it shows (a spinner, a placeholder) still waits.
5. **Only `transform`, `opacity` and colors move freely.** Height and margins move where the room itself changes (a message, a step, a list that got longer), on small surfaces.
6. **Few things at a time.** One surface changes; rows do not come in one after another.
7. **What is used all day is quicker than what is seen once.** Typing, results that follow the words as they are typed, and moving through a list have no motion. Only what writes text counts as typing: a tick, a switch or a choice from a list does not. A page that is opened begins to move with the press, is 400 ms on its way on a phone and 200 ms elsewhere, and can be used from the first frame ([below](#from-page-to-page)).
8. **Nothing pops.** What takes the place of a placeholder, and what appears, opens, goes or moves by itself, has one of the patterns below. What stays still is on a list, with the reason.

## Tokens

| Token | Value | For |
| --- | --- | --- |
| `duration-press` | 100 ms | the release of a press; pressing down takes no time |
| `duration-fast` | 150 ms | color, fades, everything that leaves |
| `duration-base` | 200 ms | arriving, moving, height, steps |
| `duration-slow` | 250 ms | drawers and large surfaces only |
| `duration-grow` | 320 ms | a menu on a phone; a [sheet](#sheets) that gets another height |
| `duration-rise`, `duration-sink` | 450 ms, 300 ms | a [sheet](#sheets) that comes and goes |
| `duration-page` | 400 ms | a [whole page](#from-page-to-page) on a phone, and a [step](#steps) that is one |
| `ease-enter` | `cubic-bezier(.22, 1, .36, 1)` | what arrives |
| `ease-leave` | `cubic-bezier(.4, 0, 1, 1)` | what leaves the screen for good (a drawer) |
| `ease-move` | `cubic-bezier(.32, .72, 0, 1)` | what goes from one place to another, height |
| `ease-page` | `cubic-bezier(.4, 0, .2, 1)` | with `duration-page`: a whole screen in motion begins more gently, or half of the way is gone before the eye follows |

Fades use `ease-out`. Arriving content travels 8 px, no more; a whole page on a phone goes the width of the screen. Another duration or curve is added here first; a test keeps the stylesheet, the script and the 150–250 ms range (320 for a menu on a phone, 450 and 300 for a sheet, 400 for a page) together, and another (`motionGuard.test.ts`) finds every other duration, curve, animation or transition of everything in the sources, and names the few that have a reason.

## Patterns

| Pattern | Use | What it does |
| --- | --- | --- |
| Press | `pb-press` with an `active:` look; built into `Button` | darker in the same frame, lets go in 100 ms |
| Busy | `<Button busy>` | keeps its full color and its place, takes no second press; the spinner comes after 300 ms. A button as wide as its words takes `busy={waiting && 'Saving…'}`: it keeps its words and its width, the spinner takes their place, and the text is for screen readers |
| Steady label | `ui/steady-label` | a button whose words change (Copy, then Copied; Retry, then Retrying…) is as wide as the widest of them from the start, so it keeps its width while its request runs |
| Appear | the first card of `Steps join` | a surface whose room is already there: its content fades in from 8 px below |
| Fade | `pb-fade`, `<Swap on>` | content that takes the place of other content, or that appears where nothing was and moves nothing |
| Sweep | `pb-sweep` | a ring that arrives is drawn once around, 250 ms, `ease-enter`; with less motion it is there at once |
| Arrive | the shapes of `skeletons.tsx`, `<Skeleton>`, `<Arrive waiting>` | the content fades in where its placeholder was (below) |
| Open | `useOpening(on)` | a tab or a view that takes the place of another fades in, also when it is there at once; a page does too, except on a phone, where it slides (below) |
| Rows | `<Rows>` | a list whose rows come, go and change places (below) |
| Reveal | `<Reveal open>` | something that needs room of its own (a message, a section, a banner with `edge`): the room opens and closes, and the gap of a flex column, or of a grid of one column, with it. Never directly in `space-y-*`, whose margins it does not know |
| Disclosure | `ui/disclosure` | what is folded away under a line opens and closes with its room. Never `<details>`, which does both in one frame |
| Pill | `Segmented`, `SegmentedIndicator` | the ground under the chosen one of a few choices or tabs slides to the next in 200 ms |
| Sideways | `<Sideways on>` | what stands over a view goes along to its place at the side when another view makes the column wider or narrower |
| Steps | `<Steps step depth>` | one surface with several stages (below) |
| Theme | `providers/theme.tsx` | the browser fades a picture of the page in its old colors out over the page in the new ones |
| Placeholder | `[data-placeholder]`, `pb-late` | shows only after 150 ms, so a quick answer never shows it; one wait counts once, however many placeholders it goes through |
| Cover | `raiseCover`, `raisePageCover`, `<Crossover>` | a copy of the page left fades off the finished new one (below) |

A message about a failed try stays while the next try runs, at 60%, and fades in again even when its words are the same (`useNotice`, `FormNotice`).

### The notice at the top

Everything that is said across the top of a page is one row, drawn by one template (`<Notice>`, `components/layout/Notice`): an icon, a sentence of at most two lines, a button or two beside it, and a cross where it can be put away. A caller draws nothing where it stands; `<NoticeHost>` draws one row at a time over the top of the window, the most important by the order in `lib/notices`. A panel over the page has a host of its own at its top (`<NoticeArea>`), for what its page says.

- The row's color fills the window from side to side and up to its very top, behind the status too, above the sidebar and the page; it is square and has no shadow (the white one has a line under it). It is 52 px high on a phone, 48 elsewhere, 40 in a window less than 500 px high, and as high as a text of two lines and 20 px where that is more. Its ends are 16 px, 12 under 360 px. On a touch screen 10 px stay between it and the capsules below. In a window with no title bar it is that window's row. In a panel it is as wide as the panel and flush with its top.
- How it looks is said by a few variables in one place of `edges.css`; the host, the order, the contents and the motion do not depend on them.
- One that came with the page is there in its first frame, with no motion. One that comes or goes later moves the page and its bars with it, in one motion with a page's time and curve (400 ms); where the page is scrolled only the bars go, and the line being written stays where it is. One that takes another's place fades its words over, and the height goes where it has to.
- `notices.test` fails on a strip drawn by hand.

### What was waited for

- **By itself.** A component that starts with `if (query.isPending) return <SectionSkeleton />` needs nothing more. A placeholder says that it is one (`usePlaceholder`), and when it leaves the page, what stands in its place fades in over 200 ms, without travel. The content is not wrapped and not made anew: focus, values and scrolling are its own.
- **Words, a spinner.** `<Arrive waiting={query.isPending && <p>{t.loading}</p>}>…</Arrive>`. Never bare.
- **The whole window** is never blank: an error that takes the place of the wait for the app itself stands at once (`ErrorState`, `place="screen"`).
- **Nothing at all.** A part that shows nothing while it waits is given `pb-fade` where it moves nothing, `<Reveal>` where it needs room.
- **Late, once.** A placeholder shows after 150 ms. One that follows another (the code of a page, then its data) goes on with the same wait: it neither waits again nor fades in again. The same holds when nothing stands between the two for a moment (a redirect), and when one is drawn anew.
- **The same room.** The placeholder has the size of what comes. Where the number of rows is known, it has that many. Words that are known before the answer stand in it unseen, so they break where the real ones do.
- **What is left of the difference** is handed over: when a placeholder leaves, what is below it goes to its new place in 200 ms instead of jumping. `Rows` and `Swap` do the same. Over 240 px it goes at once: that much of a page in motion says nothing.
- **Not again.** An answer that is there from the start, and one that is read again, play nothing. A page that is opened from the cache has the fade of the page.
- **What stands.** The top bar, its bell and the button of the sidebar are the same from page to page: `data-stands="frame"` keeps an element and fades what is in it, `data-stands="all"` keeps all of it. `data-stands="name"` is the title in the bar: it stands when the next page has the same words in it, and fades otherwise. `useStays(key)` is for what a placeholder shows already of what comes (the title, icon and cover of a document, and on a phone the buttons of its bar): the same key stands, another fades in. Back stands (`all`), and moves as below.
- **The bar of a page whose code is read.** `RouteWaiting` draws the real top bar with the page's name, and the placeholder below it with what the page has over its list. A bar is never a placeholder.
- **Code.** `chunk(() => import(…))` with `waiting={…}` instead of `lazy` and `Suspense`: React holds back what follows a fallback for 300 ms, and leaves the old page on screen while the code of the new one is read. `.ahead()` reads it before it is asked for; code that was read is drawn at once. While the server does not answer, a page whose code is not there is not gone to ([connection.md](connection.md), "The code of a page").
- **One surface fades once.** Where a part of the page and what is in it would both fade in, the part does (`arrive`, `settleFades`): two fades over each other are slower than either. What comes into a part that is already half seen has a fade of its own, and the rest of the part goes on by itself; a part with a ground or a line of its own keeps its fade.
- **Under a cover** nothing of this plays while the copy is in full: the copy that fades off the page is its motion. It waits for the placeholders under it, within its longest time. If the wait is longer, the copy fades to the placeholder, which then shows without its delay, never to bare ground; content that comes while the copy is still going fades in as the copy goes on from where it is. What comes after that fades in as anywhere.

### A page as a whole

A page of the settings (`<PageGate>`, `components/ui/page-gate`) appears at once: its code and the first answer of every part of it (not of the app around it) are waited for behind one placeholder, then it fades in over 200 ms, and nothing comes in one after another or moves afterwards. A part whose request failed counts as there and says so in its place. The placeholder shows after 200 ms and then stays at least 300 ms. After 3 s what is there is shown, and the late part keeps its own placeholder. Reading again never brings the placeholder back. A section says nothing of this: it waits for what it reads as any component does.

The code of the listed sections is read when the settings are open and the page is idle (not where data is saved), and what a section reads first is asked for as its entry is pointed at, pressed or moved to (`components/settings/sectionData`).

### The theme

A change of theme or palette touches every element. A transition on each of them costs more the longer the page is, and holds up the first frame; `document.startViewTransition` fades one picture instead, whatever is on the page. Only the old page is a picture. The new one is the page itself, so presses and keys reach it while the picture fades. Without it, or with less motion, the colors change at once.

### Rows

- `<Rows>` is the list itself (`as` is `ul`, `ol`, `div` or `tbody`), and each child a row with a key. A new row fades in, one that is gone leaves a copy that fades out in its place, the others move there in 200 ms, and what is below follows the end of the list.
- A list that became another one, or was sorted anew, fades in as a whole. One row that was moved goes to its place, and the others make room.
- **The same rows in another size** (a chip that gets or loses its value, a line of details in every row) are told by `on`: when it changes, the others move to their new places as well, once. Everything in one line that makes room for each other is one `Rows`: buttons that come with a choice, a button that becomes a question.
- One thing that takes the place of one other (a button that becomes a form) fades in as the other fades out.
- A button that opens a form in its place closes as the form opens, in the same time.
- **A mark beside a setting** (saved, set by the site) goes on the line of the setting's title, where there is room for it: it fades in and moves nothing.
- Nothing is measured unless the keys or `on` change. Rows that follow typing stay still by themselves; `still` is for a list under a hand that drags.
- In a table the rows move, and what is gone goes at once: a table has no place for a copy.

- **The Save of a field or a form** is there only while something differs from what is kept (`SettingsSave`): it opens under what was typed (`Reveal`), so nothing above it moves, and it is announced to a screen reader. A switch or a choice that is saved as it is made has none.

### Picked up

Every list that is put in order by hand (`useSortable` in `components/ui/sortable`), every page or folder that is moved by dragging (`components/files/dnd`) and the cards of a board go through one gesture, `lib/pickUp`. It goes by the pointer, never by the platform.

| | Picks up | Without that |
| --- | --- | --- |
| A mouse, a pen | 4 px with the button down, anywhere on the row | a click |
| A finger | 300 ms at rest | the page scrolls; let go where it rested, the row's menu opens |
| A handle | at once | |

- **In a list** the row itself is raised (`data-lifted`: its own look, a solid ground, a shadow) and follows the pointer along the list, without delay. The others make way in 200 ms, `ease-move`. Let go, it settles in the same way; Escape, a second finger or a window that is left puts it back.
- **To a folder** a copy of the row stands beside the pointer, or above the finger, so that the folder can be read; several are a stack with their number. The folder has the ground `DROP_GROUND` and no ring, and opens after 700 ms. Taken, the copy fades in 150 ms; otherwise it goes back in 200 ms.
- **On a board** the copy is held where it was taken, the card stands dimmed where it would go, and the column under it makes room.
- **Only transforms** change while something is held. The list is measured once, when it is picked up, and a row is never made anew to be moved. A board's column that is entered or left changes its height once.
- **What scrolls** does so within 56 px of its edge, faster the nearer it is, and only as far as the list has more to show.
- **The new order** is there at once and stays while it is saved. When that fails the row goes back, with the message.
- **A handle** is only for rows full of fields or whose press does something else (the fields of a type, the columns of a table, the sources of the daily text): `SortHandle`, at the start of the row.
- **By the keyboard** Alt with an arrow moves the row that has the focus. A row with a menu has "Move up" and "Move down" there; one without has them as words that show while the focus is on them (`SortKeys`). A moved row is announced (`SortLive`). There are no arrow buttons.

The system's own drag is left for files that come from outside and for a block of the text.

### What is laid over the page

| What | Comes | Goes |
| --- | --- | --- |
| Dialog in the middle, its ground | 200 ms, `ease-enter` | 150 ms |
| Menu, popover, tooltip | 150 ms, `ease-enter`, from 95 % | 150 ms |
| Panel at a link, a selection or a picture; suggestions of a field | as a popover | as a popover |
| Menu and popover, and the menu of a folder or tag row, narrower than 768 px | 320 ms, `ease-move`, out of its button, from 60 % | 200 ms |
| [Sheet](#sheets): whatever comes from the bottom of the window, its ground | 450 ms, `ease-move` | 300 ms, `ease-move` |
| Drawer, panel at a side | 250 ms, `ease-move` | 200 ms, `ease-leave` |
| What says where a dragged file can be dropped | 150 ms, a fade | 150 ms |
| Floating bar | 200 ms, `ease-enter`; narrower than 768 px as a sheet | 150 ms; as a sheet |
| A phone's editing bar with no keyboard on the screen | as a sheet | as a sheet |
| Tools of the editing bar, as it widens or narrows (`Rows`) | 200 ms | 150 ms |
| The text and the bar above a phone's keyboard ([one movement](editor-and-frontend.md#86-phone)) | with the keyboard, in its time and curve | with the keyboard, on its edge; the bar goes on for 0.12 s |
| Top bar and format bar, while a phone held sideways is typed on | with the keyboard, in its time and curve | with the keyboard, in its time and curve |
| Fade of the page under a bar (touch screens) | 200 ms | 200 ms |
| The settings, a page of them over their list, and a page below that one (narrower than 768 px) | as [a page](#from-page-to-page) | as a page |

A choice of one in a menu (`DropdownMenuRadioItem`) closes the menu. The sidebar's list of spaces says `closeOnClick={false}` and stays.

What a menu offers does not change while it is open: an entry that is learned of meanwhile waits for the next opening (`useWhileClosed`, the account menu and the links' "…" menu), so nothing moves under the pointer.

A drawer or a panel at a side (the sidebar, the administration's and its records' drawers, the history's list, backlinks, a peek) goes its whole width on a window narrower than 768 px, in one piece and never see-through; only the ground fades. On a wider window it slides a little and fades. A peek closed beside its listing goes on as a copy; nothing waits for it.

What dims the page is 10 % black everywhere, and comes and goes in the time and the curve of the surface it belongs to.

What is large, and new on the screen, is drawn before it begins to move (`beginsDrawn`, `lib/drawn`): the first frame of a menu took a phone so long that a third of 150 ms was all that was seen.

The bar at the bottom of a phone holds still while the search is opened and closed beside it. So the search is not a page that slides, though it fills the window: it is an entry of the bar like the others, as deep as they are, and fades in 200 ms like them. A slide would take the bar along.

Under the settings on a phone only the shade of the slide is dark (10 %, in its time and curve); the ground of a dialog is not drawn there.

A dialog whose code is read when it is asked for opens when it is there, with its own motion.

The suggestions of a field, and the entries of a menu that is typed in, change at once as they are filtered: nothing moves under the hand that types.

A dialog that goes from one state to another (a plan, then its job) does it as [Steps](#steps). What the answer has said already is shown with the new state, so that nothing stands empty between the two.

The list of the settings stays under the page that covers it, so it is where it was when the page goes; the row of that page has the focus and is marked for a second. A step back or forward that the browser has drawn itself (a swipe, `lib/swiped`) has no motion of the app's, and neither has one of a browser that does not say whether it did. A page below a section (`/settings/security/add`) lies over that section in the same way, and the button that opened it has the focus again. In a wide window it takes the section's place as another section does, with a fade.

### Sheets

Everything that comes from the bottom of the window moves in one way: a dialog that is a sheet on a phone (`sheet`, `scroll`, `ResponsiveDialog`), `SheetContent side="bottom"`, a menu or popover of the top bar that is short of room (`data-bar-sheet`), the sheets of the editing bar. What stands at the bottom of a phone's window, its bar and a floating bar, comes and goes there with the same times, whole and never see-through. The values and rules are in `web/src/sheets.css`; a new sheet takes the class `pb-rise`, and its ground `pb-rise-ground`.

- **The foot** of a dialog that is a sheet has a ground of its own under a line, the tint of `bg-muted/50`, which sets the actions apart. It is opaque, since in the sharing dialogs content scrolls under it, and it goes on to the window's edge under the home indicator (`edges.css`). In a window that shares its edge with a column of the shell (`data-edges`) it has the ground of the dialog instead.
- **A form is a sheet.** On a phone a dialog with something to fill in comes from the bottom (`sheet`, `scroll`, `ResponsiveDialog`); a question, something to read and a list of things to press stay in the middle. A test lists those (`surfaces.test.ts`).
- **In one piece.** The whole sheet comes up from under the window's lower edge and goes back under it. It is never see-through, and nothing in it fades or moves by itself because the sheet does: what is in it from the start is there in its first frame (`comesUp`, `lib/rise`). Only what comes later fades in, and a placeholder that has waited. Only its ground fades, in the same time. The ground has no blur: it would be worked out anew in every frame.
- **It begins once it was drawn.** The curve goes most of its way at the start, which is when a phone lays the new sheet out and draws it for the first time. So the sheet waits under the window's edge until frames follow each other, 200 ms at most (`holdsDown`, `lib/rise`). The ground does not wait: it answers the press.
- **It turns round.** It is a transition of `translate`, so closing it on its way in goes back from where it is. A sheet that its owner takes off the page leaves a copy that goes on from there (`midway` and `movesOf`, `lib/rise`), also in the middle of a change of its height. No fade in the copy starts over. One that is drawn open from the start comes up too (`@starting-style`; a browser without it shows the sheet at once).
- **Its height** changes at the bottom of the window, so its top would jump: when content comes late, a list gets shorter, or the keyboard comes or goes. `ui/sheetHeight` lays the sheet out once, at its new height, puts it back where it was by `transform`, and lets it go to its place in 320 ms. The foot stands at the bottom meanwhile, with its own ground down to the window's edge. A sheet that gets lower is above the window's edge for that time, and what would show under it is filled with the ground that is at its lower edge.
- **While somebody types** the sheet is at its new height at once: what follows the words does not trail behind them. Only a change of the keyboard's room still moves it.
- **One motion on the way out.** A sheet that is closing keeps what it shows, and its height is not followed any more.
- **The keyboard.** The sheet reaches down behind it, and goes up and down with it, at its time and in its curve (`withKeyboard`, `lib/keyboardMove`). Closing a sheet often sends the keyboard away in the same moment: the copy keeps the room it was laid out in (`roomOf`), and goes down from where it stood.
- **Less motion:** it fades in and out in 150 ms, in its place.
- **Dragging it down by its top** closes nothing: that does not exist yet.
- **What is not a sheet** keeps its motion: a dialog in the middle (a question, too, on a phone), a menu at its button, a panel from a side, a dialog that fills a phone's window. Toasts have the motion of their library.

What can be pressed keeps this far from the edges (the variables `--press-*` of `sheets.css`):

| | Distance |
| --- | --- |
| From the sides of a sheet, a dialog, or a card on a narrow screen | 16 px |
| From the lower edge of a dialog in the middle or a card, and of the window where nothing is there | 16 px |
| Above the home indicator or the keyboard | 12 px |
| Between two buttons | 12 px |
| In the foot, where the screen has round corners and nothing is at its lower edge | 20 px from the edge and the sides |

A button without a ground, and a row, counts by what is seen of it: its tap area and its highlight may reach further.

### From page to page

| How | Narrower than 768 px | From 768 px |
| --- | --- | --- |
| A page that is opened (a link, a row, a search result), and Forward to it | slides in from the right, over the page before | fades in |
| Back: the button at the top left, the system's, an app's; also where Back takes the page's place because none was before it | slides out to the right, from over the page that comes | fades in |
| Between the places of the bar at the bottom, from the sidebar's drawer, between the sections and tabs of the administration, and back from there | fades in | fades in |
| [From one space to another](#from-one-space-to-another), at the same depth | a copy of the page before fades off, 400 ms | the same, 200 ms |
| Drawn by the browser (`hasUAVisualTransition`), or moved by an app with the finger (`lib/pageBack`) | nothing | nothing |
| Into the administration, and out of it (Back, or the way back in its drawer) | as any page: opens, and goes back | the crossing below |
| Inside the administration: a section from the home page, a person, an organization, its console, and Back from each | as any page | fades in |
| What takes the place of a page without an address: the version history of a document, a plan of the administration (`PageWithin`) | as any page | the history fades in, a plan is there at once |

- **As the system's swipe does it** (`components/ui/slide`). The page on top goes the full width of the screen, the page below a third of it the same way, darkened by 10 % while it stands aside. Opening and Back are the same motion in opposite directions, `duration-page`, `ease-page`, no fade. The whole page moves with everything on it, the bar at the top and the one at the bottom included, as in a swipe. A banner over the window stays.
- **iOS draws its own swipe back**, in every browser as in the app, over a picture that it took of the page before. A page cannot draw there; it can only keep that picture usable, which `lib/ownPicture` does for each new entry of the history.
- **The page that comes is the live one** from the first frame. It moves as one box, by `transform` alone: it takes every press at once, scrolls, keeps its focus, and what arrives in it meanwhile moves with it. Nothing starts the motion again or makes it jump.
- **The page that goes is a copy** of what was on the screen, for the eye alone. Of what stands one under the other only what is in the window is copied, so a long document costs what a short one does; where that is still more than 2,500 elements the new page fades in. It is inert and hidden from a screen reader, takes no press, has no ids, names or hooks of the app, shows no secret (it is made by the same `makeGhost` as every copy), and loads and plays nothing again (a frame is an empty box, a video the picture it was at). It is gone with its motion, and also when the tab is hidden, the window gets another width, the next page fails, or after 800 ms at the latest.
- **Nothing fades while a page slides.** What is on the page from the start, and what arrives while it moves, stands at once, a list, a message that opens and a changed word included (`arrive`, `Reveal`, `Rows`, `Swap`; `data-sliding` for `pb-fade`). What arrives after it fades in as anywhere, and what stood at once does not begin to fade then.
- **Nothing heavy runs while a page slides.** The editor of a document is made once the page stands (`useSliding`). Where the document has been read before that, its fields and first lines stand in its placeholder as the editor will have them (`editor/stillPage`), and stay as the editor takes their place. A document that was open a moment ago (5 minutes) has them there from the first frame, on every width, also while it is read again: the copy is for the eye alone, the editor starts from the new read, and text that has changed meanwhile fades in. No copy is kept of a text that was left before the server's file had it all, or of a deleted page. They are left out, and the bars stay, where the page may come to look otherwise: come back to, opened at a heading, with a draft, or where the text begins with more than words. The properties of a page with a type stand there too; until their code and the types have been read, the bars stay, so that nothing moves the text later. A component of the app that takes long to draw waits in the same way.
- **The buttons of a document are there from the first frame.** Its placeholder on a phone has the buttons of the top bar and the row above the title from the same components as the page (`editor/PageActions`, `TitleRow`, `CoverBanner`; `editor/StillBar`), in the same place and size, so nothing appears, moves or fades as the editor takes over. Only what is known to be right is shown: whether a page may be edited is known from its space, and where only the page itself can tell (a space that is over its quota), neither the note that it is read-only nor the save state is there before it has been read. A page with a draft has its bar and its head too; the text keeps the bars. A page that has just been made has the words of an empty one. The star works at once. A press on another button is kept (`StillTap.keep`), and the editor's own is pressed when it is there; the last press counts, and leaving the page forgets it. Before the code of the editor has arrived, a press on one of these does nothing.
- **A finger's hover changes nothing.** The browser leaves the hover of a tap on whatever comes under it. The quiet buttons of a page's head show in full only for the hover of a mouse (`pointer-fine:`).
- **A tap into the text meanwhile** is kept (`editor/stillTap`), on its first lines and also on the bars of a full page that is still being read, where it is known that the person may write: the editor opens with the cursor there, or at the nearest place of its text. (A tap on bars is taken at the same place of the screen when the page has been scrolled since; before the code of the editor has arrived it does nothing.) A phone shows its keyboard only in the moment of a press, so a field that is not seen takes the focus with the tap, and what is typed until the editor is there goes into the text.
- The copy and the page that comes are laid out once, together. What lies over the page is put in a box that is always there: a new child of `body` makes WebKit work out the style of the whole page again, for the rules with `:has()`.
- The browser's view transitions are not used: they hold back every press until they have ended.
- **It starts with the press**, whether or not the content is there. A placeholder on a page that slides shows from the first frame and not after 150 ms. A document's has its title, icon and cover where a list, the tree or a search has said them (`editor/PageHead`), in the place where the page will have them.
- **Pressed again meanwhile**, each page goes on from where it is: a second Back sends out the page that was coming in, and Back while a page is being opened turns it round. A redirect goes on with the move that led to it.
- **A page without an address** (`components/ui/PageWithin`) begins at its top and leaves the page under it as far down as it was. A step back that the browser has drawn closes it with no motion; where the browser does not say, the page under it fades in.
- `lib/pageMotion` tells the way. A press that leads to a place as deep says so (`goLevel`), and so does one that leads out by a new entry (`goUp`: the way back in the administration's drawer). A step in the history goes by its place in it: lower is back, higher is as that entry was first come to. A browser that does not say whether it drew a step gets the fade alone, unless the app asked for the step itself.
- Back and the name in the bar have no motion of their own while the page slides.
- With less motion nothing moves: the page fades in.
- **Scroll.** Nothing here waits for it or shifts it. A page that is come back to is put where it was, and again as it grows, until a second after its content is there (no placeholder on the screen, or none at all where the page is still too short). Meanwhile nothing is noted as the place it was left at. A page that was never scrolled was left at its top. It ends when somebody scrolls the page or writes. Who scrolled is not guessed from keys, presses or time: meanwhile the browser anchors nothing and the page gets no shorter before it was looked at, so a page that is not where it was put was scrolled, whether by a wheel, by find in page or by a selection that is dragged to the edge. A tap, a key or a finger that scrolls nothing ends nothing (`restoreScroll`). An address of a heading that is typed or followed is a new entry, and is gone to each time.

### From one space to another

Spaces are as deep as each other, and their homes look much alike, so a page that only faded in was hardly seen to change: the page before went in one frame, bars and all, and the new one came up from bare ground. One motion on every width (`BetweenSpaces`, around the organizations too, by `layout/SpaceCrossing`):

- A copy of the whole page that was left, with the sidebar beside it, lies over the finished new one and fades off it (`components/ui/cover.ts`), and what is under the bar of the new page comes from 8 px below in the same time. The bars stand still; the icon and the name of the space change where they stand, in the capsule as in the sidebar. The bar at the bottom of a phone is not in the copy.
- It takes the time of a page: narrower than 768 px `duration-page` with `ease-page`, so that most of it comes once the menu is out of the way; on a wider window `duration-base`. It begins with the new page, not after the menu.
- The new page can be used from the first frame. The copy stays in full for 250 ms at most while the new page reads what it shows, and for 500 ms on the way to another organization, where the whole app is read anew. So a space that was not opened before comes finished where the answer is quick.
- A space that is reached by a move that has its motion (a link that slides on a phone, a swipe that the browser drew) has that one alone. A page of more than 2,500 elements fades in. Another choice meanwhile starts from the finished page.
- **A menu that is closing** as the page of its button goes leaves a copy that goes on from there (`useClosingCopy`, every `DropdownMenuContent`).
- To the pages of this device and back is another place of the app, which draws its own start: this has no part in it.

### Back that follows the finger

In an app that sends its back gesture (`nav.backing`, [apps.md §7.6](apps.md#76-the-bar-at-the-bottom-of-a-phone)), the layer that back would close goes with it (`lib/backing`).

| What | Under the finger | When it lets go |
| --- | --- | --- |
| Sheet and dialog at the bottom, the sheet of a block over the keyboard | down, at most half of its height | down and out |
| Drawer and panel at a side | to its own side, as far as the finger has gone; a left drawer goes left also when the finger goes right | out at that side |
| Dialog and search that fill a phone's window | with the finger, to either side | out at that side |
| Dialog in the middle, menu, popover | shrinks to 90 %, fades to 85 % | on to 85 %, and gone |
| The ground under any of them | fades along | gone |
| A layer that would ask first or refuse, and one that is sending | 16 px, or to 98 %; its ground stays | back to its place in 150 ms, then the question |
| Version history | nothing | narrower than 768 px it slides out [as a page](#from-page-to-page), else the editor fades in; as with its own button |

- Letting go starts at once from where the layer is and takes 200 ms, `ease-enter`; a sheet takes 300 ms, `ease-move`, down as well as back. A sheet that is taken hold of on its way in is held where it is. Giving up, or a layer that is still open afterwards, goes back the same way. A finger that takes hold of it again on its way back does so where it is, also from the other edge.
- What moves is a held animation of `transform` and `opacity` (of a sheet: `translate`, the property it comes and goes by) that lies over the element's own transitions, so nothing trails behind the finger and nothing is left in the element. The copy of a layer that is unmounted at once goes on from the same place, scrolled as it was (`exits`, `exitGhost.ts`).
- With less motion nothing follows the finger, and the layer goes at once when it lets go.
- A layer from `components/ui` takes part by itself. One drawn by hand gives `useLayer`'s parts its element (`take`) and says which way it goes (`data-back-way`). A dialog whose `asks` is a function follows the finger while there is nothing to lose; `busy` says that it is sending. The question about a space's general access (`components/sharing/MembersAccess.tsx`) does not say so yet: while it is sending it follows the finger all the way, and comes back.

### The button of the sidebar

It stands in the head of the open sidebar, or in the top bar while the sidebar is shut. On a touch screen the two look different: on, in the color of the theme, and off, floating like the bell. The one that comes takes over from the one that goes: it starts with its colors, its shadow and from its place, and both go over to its own along with the sidebar. With a mouse the two look alike, and only the sidebar moves.

The sidebar takes a page's time and curve (400 ms, `ease-page`; `SIDE` in `lib/motion.ts`), and so does all that goes with it: its button, Back and the name, and the buttons of the top bar. All of it is started from script in the same turn; a transition of the stylesheet beside it is a frame behind. The top bar takes the step it will have at its new width at once (`layout/topBarRefold.ts`): the ground of its buttons goes from one width to the other, what stays goes along, and what comes fades in. It is not fitted on the way, where a button would leave or come at some width in between and its neighbors would jump.

Where the window's width shuts or opens the sidebar (from one width class to another, `layout/AppShell`), the page takes its new width at once and the sidebar alone slides, over the page and under its bar; the button and the bar are in their places at once. A room that shrank in a window that is narrow by then would make the page, for a moment, narrower than before and after, and what goes by its width would change and change back.

### Back and the name in the bar

On a phone, and on a wider screen that is mainly touched, Back and the page's name go from where they stood to where they stand in 200 ms, `ease-move`: from a page without Back to one that has it, and back again, and within one bar when Back comes or goes (when the sidebar's button does, in the sidebar's time). Back that was not there comes from 8 px to the left; a name that was not there fades in. Each page draws a bar of its own, so the bar that leaves says where the two were and the next one starts them there; a motion that is under way goes on. A mouse on a wide screen, and less motion, see them in place at once.

A folder's or a list's name in the bar comes when its big title has scrolled out of view and goes when it is back, in 200 ms, fading and rising 4 px; with less motion it is there or not. A document's name opens out of the capsule of its save state, sideways, in the same time; with less motion at once.

The pill under a chosen one of several in a capsule slides to the next in 200 ms (the move curve, transform only); where it was nowhere, or the buttons moved, it is there at once, and so it is with less motion.

The star of a page fills with its color, and empties, in 200 ms; with less motion at once.

### In a document

- A block or a row of a table that is moved, added or removed by a command goes to its place in 200 ms, and the others make room. Typing, Undo and what is dropped by hand move nothing: there the eye is at the place already.
- The handles of a block and of a table fade in and out where they are. From one block to the next they only change their place, and they go along with a block that moves.
- A picture that had to be waited for fades in once. One that is there already, and one that is drawn anew, stand at once.
- When the top row gets another height, its edge and what is under it move together.

### Steps

- What is on both steps stays and moves to its new place. Two different elements with one `data-carry` name count as one that moved.
- What is gone leaves in 150 ms; what is new fades in, from 75 ms on, so the two are hardly read over each other. The height follows in 200 ms.
- A page's card (`pages`) whose height changes by more than 128 px (to the wait for the system's browser, and back) takes the time and curve of [a page](#from-page-to-page) for its height and what moves with it, and 250 ms for what goes and comes: centred, all that stays travels half the change, and on the curve of a small one most of that was over in 50 ms.
- The surface is a flex column and is never held to a fixed height: an empty last item makes up the difference and goes to nothing. A message or a captcha that opens meanwhile has its room.
- On a scrolled page the motion starts from where the surface was on the screen, not from where the browser put it for the new step.
- `depth` gives the way: deeper comes from the right, back comes from the left, the same depth only fades.
- Steps that are pages of their own, alike in shape (the tour), say how far they travel (`shift`): 64 px in 250 ms, the one before out in 200 ms.
- On a phone the card of the pages without a session is the page (`pages`): the mark stands, and all the rest of the step goes the whole width of the screen, what both steps have as well, in the time and curve of [a page](#from-page-to-page) and without a fade.
- **An answer that comes while a page is still on its way** joins it: what it brings is as far as the rest of the page, in the same motion, and the page before goes on.
- Words in the middle of their box stay in the middle, however wide the box is on each step.
- **A step's clock starts once it was drawn** (`Steps`, `whenDrawn` in `lib/drawn`): a new step costs a phone a long first frame, and by the next one a good part of the way was gone. Until two frames follow each other, 200 ms at most, everything stands where the motion begins, which looks as it did before the press.
- **With a keyboard on the screen** a step slides first, and the keyboard changes afterwards (`lib/keepKeyboard`): a phone that changes its keyboard draws nothing for a moment, and the slide was seen to stick. Until the slide is over a copy of the old field, which nobody sees, keeps the focus; then the new field gets it. What is typed meanwhile goes into the new field, which gets the focus at once.
- **The page stands above the keyboard** (`useAuthPlace` in `lib/stillPage`, edges.css). As the keyboard comes, the mark, the title and the card go to the middle of what it leaves, in its own time and curve, so the system has no need to move the page. **Then they stand.** Another step, another kind of keyboard, one with or without its row of suggestions, a message: what is longer grows downwards, and nothing goes up or down for it. The room is that of the tallest the keyboard has been; a lower one gives nothing back. Only where the first button would be hidden does the page go up, by as much as that takes, and where that is not enough the mark and the line under it fade and close. All of it moves again when the keyboard goes, or the window gets another width. That is measured, with the text as large as it is and whatever covers the window's edges: no size of a device is written anywhere.
- **More ways to sign in** (`components/auth/WaysReveal`, every place that has it) opens under its button, and the button and everything above it stay where they are: the room above the card is held while the rows are open (`holdAuthPlace`). Where the room below is not enough, the page scrolls by what is missing, in step with the opening, and never so far that the button leaves the window. Closing is the same backwards. Another step, a window of another size and a keyboard put the card in the middle again.
- Between two addresses (sign-in and sign-up) there is no way: a fade, and the card goes on from the height of the one before (`join`).

## The pages without a session

| Depth | Steps |
| --- | --- |
| 0 | address, returning account, ways to sign in |
| 1 | password, code, single sign-on |
| 2 | sign-up, on the way to a provider |
| 3 | request sent |

- **To another site.** The pressed button shows a spinner. The link goes at once; if the page is still there after 400 ms, the card says where it is going and offers to cancel. Coming back with the Back button shows the page as it was.
- **Into the app.** A copy of the sign-in lies over the app, on a solid ground, while it is put in place, takes no tap, and fades in 200 ms when the app is there, or after 500 ms at the latest.
- **Signing out** goes to the sign-in at once, unless it asks about texts that were not sent. What changes in that question (the progress, the reasons) fades in 150 ms and opens in 200 ms.

## Into the administration

The app and the administration have one frame (`layout/AppShell`). The sidebar's surface, the header's height and line, the phone's header button, the bottom bar and the notice at the top keep their places; only the contents cross over. Narrower than 768 px there is no crossing: the administration comes and goes [as every page does](#from-page-to-page), and so do the pages in it. The table and the cover are for wider windows.

| Change | The page left (a copy) | The new page |
| --- | --- | --- |
| App to administration | fades in 200 ms | its column comes 8 px from the right |
| Administration to app | fades in 200 ms; its column goes 8 px to the right | stands where it was left |
| Site and organization | fades in 200 ms | nothing travels: they are as deep |
| Section to section, tab to tab, a person or an organization | no copy | the content fades in, 200 ms; the title and the tabs with it where they are another section's |

- **The cover** (`components/ui/cover.ts`, shared with the sign-in). A copy of the whole page as it is on the screen, scrolled as it is, lies over the finished new one, takes no tap and fades. It stays in full for 250 ms at most while something waits under it (`useHoldCover`: every placeholder does, and a redirect). A page of more than 2,500 elements is not copied: the new one fades in.
- **A drawer** that is open on a phone slides out over the page that comes, as it does when a section is chosen: a sheet whose page goes while it closes leaves a copy that goes on from there (`useExitOwner`).
- **Code is read ahead** (`chunk(…).ahead`, `lib/preload`) when a way in is reached: the menu that holds the entry opens, or a pointer, a finger or the keyboard touches the entry, a section or a tab. The usual pages are read once the app is idle ([connection.md](connection.md)). Only code: data is never read for a pointer. A page whose code is read is drawn at once, with no placeholder. A read ahead that fails says and does nothing (`readAhead`); only code that was asked for may reload the page after an update.
- **The way back** leads to the page the administration was entered from, as far down as the person was. It is kept for the tab, the person and the organization. With nothing to return to it leads to the space's home.
- **Scroll** (`lib/navPlaces`), on every width: a new page opens at the top; Back and Forward put it where it was ([From page to page](#from-page-to-page)). A strip of tabs that brings its current tab into view scrolls itself, never the page. The app's sidebar comes back scrolled as it was left.
- **While an answer is read** the frame is drawn with what is known (sections, scope, title, tabs) and only the content waits. An answer that cannot be read is said in the content's place, with a way to try again.
- **An address that is not the person's** (no administration, no such organization) is an ordinary page beside the app's own sidebar (`useAdminAbsent`).
- **Focus** that is lost in a crossing goes to the page (`main`) in the first frame; after a change of scope, to the scope control.
- **Inside** it has the patterns above, like the app: messages are `FormNotice`, sections that open are `Reveal`, lists are `Rows`. The trail and the header stand (`data-stands="frame"`), and a name in them that becomes another one fades in (`useChanging`).
- The sidebar is open or folded by one choice for the app and the administration (`lib/sidebarMemory`); folded, the administration keeps a rail of icons. Its width is not animated through a crossing.

## Tests

Unit tests run with motion off (`exitGhostSwitch.off`), so they find the page only once. A test of motion switches it on with a recorded `animate` and checks what moves and which way, that the page is usable in the first frame, that a change cut short leaves nothing, and that less motion records nothing. No test waits for real time or asserts pixels.

`placeholders.test.ts` reads the sources: words, a spinner or nothing in place of content, `Suspense`, a bar drawn by hand, a `Reveal` directly in `space-y-*` and a duration that is not a token fail it, unless the file is on its short list with a reason. `sheets.test.ts` finds a sheet with a motion of its own, and a foot with a room of its own.
