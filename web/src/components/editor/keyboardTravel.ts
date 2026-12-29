import { KEYBOARD_REST_MS, wayOf, type KeyboardMove } from '@/lib/keyboardMove'

// The way of the text and of the bar with the keyboard, by one clock (keyboardShell.ts says where they go).
//
// They are placed anew in each frame, and by nothing else: what was drawn last is what the next step begins from. An
// animation of the browser's runs on while the page is busy, and as the keyboard begins to move a phone's page is, for 70 ms
// and more: the first frame after that was half of the way further. Here the clock counts such a pause as one frame, and
// what it lies behind the keyboard by then is as good as gone by the end (a spring is nearly there long before). Where it
// would not be there in time it goes that much faster.
export interface Place {
  // How far below its place in the layout the text is drawn.
  text: number
  // The upper edge of the bar in the window.
  bar: number
}

// A frame, and how long one may be to count as a whole.
const FRAME_MS = 17
const LATE_FRAME_MS = 34
// With less than this of the way to go, a new end is not reached on what is left of the curve but on one of its own.
const LITTLE = 0.1

// `began`: told once, in the first frame of a movement, since when it runs (performance.now()).
export function makeTravel(draw: (at: Place) => void, began: (since: number) => void) {
  let at: Place = { text: 0, bar: 0 }
  let to = at
  // From the end, were all of the way still to go.
  let from = at
  let move: KeyboardMove | null = null
  let way = wayOf('')
  // How far along it is, when the last frame was, and how long that took.
  let gone = 0
  let last = 0
  let took = 0
  let said = false
  let waits = false
  let frame = 0

  const left = () => (!move || gone >= move.ms ? 0 : gone <= 0 ? 1 : 1 - way(gone / move.ms))
  const due = () => (move ? move.at + move.ms + KEYBOARD_REST_MS : -Infinity)
  const clock = (next: KeyboardMove) => {
    move = next
    way = wayOf(next.ease)
    last = performance.now()
    gone = Math.min(0, last - next.at)
    took = 0
  }
  const tick = (now: number) => {
    frame = 0
    if (!move) return
    const long = Math.max(0, now - last)
    const been = Math.max(0, gone)
    const hurry = Math.max(1, (move.ms - been) / Math.max(1, due() - last))
    const counts = Math.min(long, Math.max(FRAME_MS, took), LATE_FRAME_MS)
    if (waits) move = { ...move, at: move.at + Math.max(0, long - counts) }
    gone = Math.min(now - move.at, been + counts * hurry)
    took = long
    last = Math.max(last, now)
    const rest = left()
    at = { text: to.text + from.text * rest, bar: to.bar + from.bar * rest }
    draw(at)
    if (gone > 0 && !said) {
      said = true
      began(now - gone)
    }
    if (gone < move.ms) frame = requestAnimationFrame(tick)
  }
  const stand = (place: Place) => {
    cancelAnimationFrame(frame)
    frame = 0
    move = null
    at = place
  }

  return {
    // Where they were drawn last.
    seen: () => at,
    on: () => move !== null,
    // By when it is over (performance.now()).
    due,
    // Another movement of the keyboard begins. `own`: the time is the page's, and no keyboard is there first: what a pause took
    // is put to its end.
    start(next: KeyboardMove, own = false) {
      clock(next)
      waits = own
      said = false
    },
    // The way goes to `end` from here on, beginning at `here`: with the same clock, so that it is there when the keyboard is.
    aim(here: Place, end: Place) {
      if (!move) return
      const now = performance.now()
      if (left() < LITTLE) clock({ ...move, at: now, ms: Math.max(FRAME_MS, due() - now) })
      const rest = left()
      at = here
      to = end
      from = { text: (here.text - end.text) / rest, bar: (here.bar - end.bar) / rest }
      draw(at)
      if (!frame) frame = requestAnimationFrame(tick)
    },
    // There at once. `stand`: they are there already, by the layout.
    put(place: Place) {
      stand(place)
      draw(at)
    },
    stand,
  }
}
