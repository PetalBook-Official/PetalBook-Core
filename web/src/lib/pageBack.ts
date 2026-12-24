import { has, saysPictureGone, setNavBackDone, shellGoesBackPages, type NavBackResult } from './shell'

// What became of each `nav.back`, for a shell that lists `nav.back.done` (docs/design/apps.md §7.6).
//
// - One with a number (`n`) has an answer of its own, whatever it was for. The answers come in the order of the backs.
// - One without is answered only where it was for a page, and those that wait together share one answer: `asking` if one
//   came to a question, else `arrived` if one led to a page, else `stayed`.
//
// A finger has moved the page already where back was for one: the shell's picture then lies over the web view until the
// answer, or until the shell says that it is gone (`nav.back.gone`). Under it nothing is drawn a second time, and a touch
// is not the person's scrolling.

// The longest the shell's picture stays, from its `nav.back`.
export const PICTURE_MS = 4000
// How long the browser may take for a step before it is taken for one that it dropped.
export const STEP_MS = 4000

export interface Back {
  n?: number
  // The step in the history was asked for, and then: the browser has taken it. The page that comes is the answer.
  step?: 'asked' | 'taken'
  lost?: ReturnType<typeof setTimeout>
  result?: NavBackResult
}
// Those that the shell has not been told of yet, in their order.
let backs: Back[] = []
// The one that the browser's last step was for.
let latest: Back | undefined
let picture: Back | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let onLost: (() => void) | null = null

/** One has come. `page`: it is for a page. `swiped`: and the shell has moved that with the finger. */
export function backAsked({ n, page, swiped }: { n?: number; page: boolean; swiped: boolean }): Back | null {
  if (!shellGoesBackPages() || !has('nav.back.done') || (n === undefined && !page)) return null
  const back: Back = { n }
  backs.push(back)
  if (swiped) {
    picture = back
    clearTimeout(timer)
    timer = setTimeout(pictureOff, PICTURE_MS)
  }
  return back
}

/** The step it leads to is asked for. One that the browser never takes has left the page where it was. */
export function backLeft(back: Back | null) {
  if (!back || back.result) return
  back.step = 'asked'
  back.lost = setTimeout(() => {
    backDone(back, 'stayed')
    // One before it may have waited for this one.
    if (backAwaited()) onLost?.()
  }, STEP_MS)
}
/** The browser has taken a step, back or not. */
export function backTaken(isBack = true) {
  latest = isBack ? backs.find((b) => b.step === 'asked') : undefined
  if (!latest) return
  latest.step = 'taken'
  clearTimeout(latest.lost)
}

/** What became of one. Said once. */
export function backDone(back: Back | null, result: NavBackResult) {
  if (!back || back.result) return
  back.result = result
  clearTimeout(back.lost)
  tell()
}
/** The page that they lead to is there. */
export function backArrived() {
  for (const back of [...backs]) if (back.step === 'taken') backDone(back, 'arrived')
}
/**
 * A question comes before the page on the screen is left: what was not answered yet has come to nothing but that. (One
 * that had led to this page has arrived, whatever of the page is still to come.)
 */
export function backAsks() {
  for (const back of backs) {
    back.result ??= back.step === 'taken' && back !== latest ? 'arrived' : 'asking'
    clearTimeout(back.lost)
  }
  tell()
}

const RANK: NavBackResult[] = ['stayed', 'arrived', 'asking']
function tell() {
  while (backs[0]?.result) {
    const { n } = backs[0]
    if (n !== undefined) {
      say([backs.shift()!], backs, n)
      continue
    }
    // Without a number: one answer for all that wait.
    const until = backs.findIndex((b) => b.n !== undefined)
    const group = until < 0 ? backs : backs.slice(0, until)
    if (group.some((b) => !b.result)) return
    say(group, backs.slice(group.length))
  }
}
function say(group: Back[], rest: Back[], n?: number) {
  backs = rest
  const result = group.map((b) => b.result!).reduce((a, b) => (RANK.indexOf(b) > RANK.indexOf(a) ? b : a))
  // The page that stayed is moved back by the shell, and what follows a question is the web's.
  if (picture && group.includes(picture) && (result !== 'arrived' || !saysPictureGone())) pictureOff()
  setNavBackDone(result, n)
}

function pictureOff() {
  clearTimeout(timer)
  picture = null
}
/** The shell says that the picture of that back is off the page. The answer may still be to come. */
export function pictureGone(n?: number) {
  if (picture && picture.n === n) pictureOff()
}

/** Whether a page that comes now is the answer to one. */
export const backAwaited = () => backs.some((b) => b.step === 'taken' && !b.result)
/** Whether a picture of the shell's lies over the page. */
export const underPicture = () => picture !== null
/** Told where a page is still waited for, and the step after it was one that the browser dropped. */
export function onBackLost(look: () => void): () => void {
  onLost = look
  return () => {
    if (onLost === look) onLost = null
  }
}
/** As in a new document. */
export function forgetBack() {
  for (const back of backs) clearTimeout(back.lost)
  backs = []
  latest = undefined
  pictureOff()
}
