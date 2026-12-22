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
3. **Copies are for the eye alone.** What leaves is a copy: inert, out of the accessibility tree, without ids, names, roles or anything typed, except fields marked `data-ghost-text`.
4. **Less motion means none.** With `prefers-reduced-motion`, nothing moves, no copy is made, and the page is the same. What waits before it shows (a spinner, a placeholder) still waits.
5. **Only `transform`, `opacity` and colors move freely.** Height moves where the room itself changes (a message, a step), on small surfaces.
6. **Few things at a time.** One surface changes; rows do not come in one after another.
7. **What is used all day is quicker than what is seen once.** Typing, moving through a list and switching pages by keyboard have no motion.

## Tokens

| Token | Value | For |
| --- | --- | --- |
| `duration-press` | 100 ms | the release of a press; pressing down takes no time |
| `duration-fast` | 150 ms | color, fades, everything that leaves |
| `duration-base` | 200 ms | arriving, moving, height, steps |
| `duration-slow` | 250 ms | sheets and large surfaces only |
| `ease-enter` | `cubic-bezier(.22, 1, .36, 1)` | what arrives |
| `ease-leave` | `cubic-bezier(.4, 0, 1, 1)` | what leaves the screen for good (a sheet) |
| `ease-move` | `cubic-bezier(.32, .72, 0, 1)` | what goes from one place to another, height |

Fades use `ease-out`. Arriving content travels 8 px, no more. Another duration or curve is added here first; a test keeps the stylesheet, the script and the 150–250 ms range together.

## Patterns

| Pattern | Use | What it does |
| --- | --- | --- |
| Press | `pb-press` with an `active:` look; built into `Button` | darker in the same frame, lets go in 100 ms |
| Busy | `<Button busy>` | keeps its full color and its place, takes no second press; the spinner comes after 300 ms. A button as wide as its words takes `busy={waiting && 'Saving…'}`: it keeps its words and its width, the spinner takes their place, and the text is for screen readers |
| Appear | the first card of `Steps join` | a surface whose room is already there: its content fades in from 8 px below |
| Fade | `pb-fade`, `<Swap on>` | content that takes the place of other content |
| Reveal | `<Reveal open>` | something that needs room of its own (a message, a captcha): the room opens and closes, and the gap of a flex column with it |
| Steps | `<Steps step depth>` | one surface with several stages (below) |
| Placeholder | `pb-late` | shows only after 150 ms, so a quick answer never shows it |

A message about a failed try stays while the next try runs, at 60%, and fades in again even when its words are the same (`useNotice`, `FormNotice`).

### Steps

- What is on both steps stays and moves to its new place. Two different elements with one `data-carry` name count as one that moved.
- What is gone leaves in 150 ms; what is new fades in, from 75 ms on, so the two are hardly read over each other. The height follows in 200 ms.
- The surface is a flex column and is never held to a fixed height: an empty last item makes up the difference and goes to nothing. A message or a captcha that opens meanwhile has its room.
- On a scrolled page the motion starts from where the surface was on the screen, not from where the browser put it for the new step.
- `depth` gives the way: deeper comes from the right, back comes from the left, the same depth only fades.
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
- **Signing out** goes to the sign-in at once.

## Tests

Unit tests run with motion off (`exitGhostSwitch.off`), so they find the page only once. A test of motion switches it on with a recorded `animate` and checks what moves and which way, that the page is usable in the first frame, that a change cut short leaves nothing, and that less motion records nothing. No test waits for real time or asserts pixels.
