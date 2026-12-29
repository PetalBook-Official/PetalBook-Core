import { KEYBOARD_MS, KEYBOARD_REST_MS, wayOf, type KeyboardMove } from '@/lib/keyboardMove'

// The way of the text and of the bar with the keyboard, by one clock (keyboardShell.ts says where they go).
//
// They are placed anew in each frame, and by nothing else: what was drawn last is what the next step begins from. An
// animation of the browser's runs on while the page is busy, and as the keyboard begins to move a phone's page is, for 70 ms
// and more: the first frame after that was half of the way further. Here a pause of any length counts as one ordinary
// frame, and the way ends that much later. Nothing is made up for: a leap is seen, a bar that comes a little after the
// keyboard is not. So whoever waits for the end asks `over`, and not a clock of their own.
export interface Place {
  // How far below its place in the layout the text is drawn.
  text: number
  // The upper edge of the bar in the window.
  bar: number
}

// An ordinary frame.
const FRAME_MS = 17
// On a phone that draws fewer all the time, after so many slow ones in a row, a frame comes to count for as long as it
// takes, up to two of the others: little by little, or that would be a leap too.
const SLOW_MS = 25
const SLOW_FRAMES = 2
const LONGEST_MS = 34
const FASTER = 1.25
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
  // How far along it is, and when the last frame was.
  let gone = 0
  let last = 0
  let slow = 0
  let counts = FRAME_MS
  let said = false
  let frame = 0

  const left = () => (!move || gone >= move.ms ? 0 : gone <= 0 ? 1 : 1 - way(gone / move.ms))
  const clock = (next: KeyboardMove) => {
    move = next
    way = wayOf(next.ease)
    last = performance.now()
    gone = Math.min(0, last - next.at)
  }
  const tick = (now: number) => {
    frame = 0
    if (!move) return
    const long = Math.max(0, now - last)
    slow = long > SLOW_MS ? slow + 1 : 0
    counts = slow > SLOW_FRAMES ? Math.min(LONGEST_MS, counts * FASTER) : FRAME_MS
    gone = Math.min(now - move.at, Math.max(0, gone) + Math.min(long, counts))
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
    // How long it takes from here on if no frame is late, and the little that is waited after it.
    rest: () => (move ? Math.max(0, move.ms - gone) + KEYBOARD_REST_MS + last - performance.now() : 0),
    // When something was drawn last, or this began.
    last: () => last,
    // Whether all of it has been drawn.
    over: () => !move || gone >= move.ms,
    // Another movement of the keyboard begins.
    start(next: KeyboardMove) {
      clock(next)
      slow = 0
      counts = FRAME_MS
      said = false
    },
    // The way goes to `end` from here on, beginning at `here`, with the same clock.
    aim(here: Place, end: Place) {
      if (!move) return
      if (left() < LITTLE) clock({ ...move, at: performance.now(), ms: KEYBOARD_MS })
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
