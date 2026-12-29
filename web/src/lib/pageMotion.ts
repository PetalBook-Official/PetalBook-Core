// Which way a page that is opened comes in (docs/design/motion.md, "From page to page"): deeper, over the page before;
// back, from under it; level, a fade alone. Told from the step in the history, and for a press between places, by who
// navigates. The two ways are seen below 768 px only (ui/slide): on a wide screen every page that is opened fades.

import { drawnStep } from './swiped'

export type Way = 'deeper' | 'back' | 'level' | 'none'

// How each entry of the history was come to for the first time, by its place in it: the way back from it is the opposite.
type Entered = 'deeper' | 'back' | 'level'
const entered = new Map<number, Entered>()
let at: number | undefined
let last: Way = 'level'
let pressed = -Infinity
let meant: Entered = 'level'
// A press that has led nowhere by then does not count.
const SOON_MS = 1000

/** The move that follows is between places that are as deep: the bar at the bottom, the sidebar. */
export const goLevel = () => means('level')
/** The move that follows leads out, though it is a new entry of the history: the way out of the administration. */
export const goUp = () => means('back')
function means(way: Entered) {
  pressed = performance.now()
  meant = way
}
// A press in the sidebar may lead nowhere: what is pressed next is another matter.
if (typeof window !== 'undefined')
  for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => void (pressed = -Infinity), true)

/** Said once for each step of the router's: `top` is for a replacement that stands for Back (BackButton). */
export function stepTo(type: 'PUSH' | 'POP' | 'REPLACE', top: boolean, idx: number | undefined): Way {
  const said = performance.now() - pressed < SOON_MS
  const from = at
  at = idx
  let way: Way
  if (type === 'POP') {
    way = 'back'
    const drawn = drawnStep()
    if (drawn) way = 'none'
    // It does not say, and may have: the fade there has always been, and nothing moves.
    else if (drawn === null) way = 'level'
    else if (from !== undefined && idx !== undefined) {
      const [low, high] = [Math.min(from, idx), Math.max(from, idx)]
      // As the last of them that was no move between places as deep was come to (an entry of before a reload: deeper).
      let was: Entered = high > low ? 'level' : 'deeper'
      for (let n = low + 1; n <= high; n++) if (entered.get(n) !== 'level') was = entered.get(n) ?? 'deeper'
      if (was === 'level') way = 'level'
      else way = idx === from ? last : idx < from === (was === 'deeper') ? 'back' : 'deeper'
    }
  } else {
    pressed = -Infinity
    if (type === 'REPLACE') way = top ? 'back' : 'level'
    else {
      way = said ? meant : 'deeper'
      if (idx !== undefined) {
        entered.set(idx, way)
        for (const n of entered.keys()) if (n > idx) entered.delete(n)
      }
    }
  }
  last = way
  return way
}

/** Whether the browser has drawn the last step itself. */
export const drawnMove = () => last === 'none'
/** Whether the page on a phone's screen came by a step that the browser has drawn: then nothing brings it in again. */
export const drawnPage = () => drawnMove() && window.matchMedia('(max-width: 767px)').matches
