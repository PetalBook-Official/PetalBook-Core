// Which way a page that is opened comes in (docs/design/motion.md, "From page to page"): deeper, over the page before;
// back, from under it; level, a fade alone. Told from the step in the history, and for a press between places, by who
// navigates. The two ways are seen below 768 px only (ui/slide): on a wide screen every page that is opened fades.

import { drawnStep } from './swiped'

export type Way = 'deeper' | 'back' | 'level' | 'none'

// How each entry of the history was come to for the first time, by its place in it: the way back from it is the opposite.
const entered = new Map<number, 'deeper' | 'level'>()
let at: number | undefined
let last: Way = 'level'
let pressed = -Infinity
// A press that has led nowhere by then does not count.
const SOON_MS = 1000

/** The move that follows is between places that are as deep: the bar at the bottom, the sidebar. */
export const goLevel = () => void (pressed = performance.now())
// A press in the sidebar may lead nowhere: what is pressed next is another matter.
if (typeof window !== 'undefined')
  for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => void (pressed = -Infinity), true)

/** Said once for each step of the router's: `top` is for a replacement that stands for Back (BackButton). */
export function stepTo(type: 'PUSH' | 'POP' | 'REPLACE', top: boolean, idx: number | undefined): Way {
  const level = performance.now() - pressed < SOON_MS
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
      let still = high > low
      for (let n = low + 1; n <= high; n++) still &&= entered.get(n) === 'level'
      way = still ? 'level' : idx < from ? 'back' : idx > from ? 'deeper' : last
    }
  } else {
    pressed = -Infinity
    if (type === 'REPLACE') way = top ? 'back' : 'level'
    else {
      way = level ? 'level' : 'deeper'
      if (idx !== undefined) {
        entered.set(idx, way)
        for (const n of entered.keys()) if (n > idx) entered.delete(n)
      }
    }
  }
  last = way
  return way
}
