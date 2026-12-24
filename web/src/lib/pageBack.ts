import { has, setNavBackDone, shellGoesBackPages } from './shell'

// A `nav.back` that is for a page, from when it comes to when the shell is told what became of it (`nav.back.done`,
// docs/design/apps.md §7.6). A shell that lists that call has moved the page with the finger, and its picture lies over
// the web view until the answer: under it nothing is drawn a second time, and a touch is not the person's scrolling.

// The longest the shell's picture stays.
export const PICTURE_MS = 4000

interface Back {
  // The step in the history was made: the page that comes gives the answer.
  left: boolean
  timer?: ReturnType<typeof setTimeout>
}
let back: Back | null = null
let picture = false

/** One has come. `swiped`: with a finger, so the shell has drawn it. One before it that has no answer yet shares this one's. */
export function backAsked(swiped: boolean) {
  if (!shellGoesBackPages() || !has('nav.back.done')) return
  clearTimeout(back?.timer)
  picture ||= swiped
  back = { left: back?.left ?? false, timer: setTimeout(() => (picture = false), PICTURE_MS) }
}
export function backLeft() {
  if (back) back.left = true
}

/** What became of it. Said once: later answers, and those to a back that no shell sent, are for nothing. */
export function backDone(result: 'arrived' | 'stayed' | 'asking') {
  if (!back) return
  clearTimeout(back.timer)
  back = null
  picture = false
  setNavBackDone(result)
}

/** Whether a page that comes now is the answer to one. */
export const backAwaited = () => back?.left === true
export const backUnmoved = () => back !== null && !back.left
/** Whether a picture of the shell's lies over the page. */
export const underPicture = () => picture
export function forgetBack() {
  clearTimeout(back?.timer)
  back = null
  picture = false
}
