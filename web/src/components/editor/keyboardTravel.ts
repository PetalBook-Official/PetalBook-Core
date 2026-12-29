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
// How long the shell's word is waited for where the page took the keyboard to go before that. (Late, the bar goes down over
// the text of the page. Early, it is behind the keyboard.)
const WORD_MS = 100
// With less than this of the way to go, a new end is not reached on what is left of the curve but on one of its own.
const LITTLE = 0.1
// What goes further than the keyboard rides on its edge until this much of the keyboard's way is gone. From there it keeps
// the speed it has: the keyboard gets slower and is as good as gone, so that nothing is behind it, and nothing stops or
// starts anew. (Where the curve is as good as still by then, it takes no longer than this for the rest.)
const LEAVES_AT = 0.96
const BEYOND_MS = 400

// The way of one of the two.
interface Leg {
  at: number
  to: number
  // Where it would come from, were all of the keyboard's way still to go; and where it goes with the keyboard.
  from: number
  edge: number
  // From here on it goes by itself: since when, from where, and how fast (px in a ms).
  leaves: { gone: number; at: number; speed: number } | null
  move: KeyboardMove
  way: (time: number) => number
  // How far along it is, and when that is over.
  gone: number
  end: number
}

const restOf = ({ move, way }: Leg, gone: number) => (gone >= move.ms ? 0 : gone <= 0 ? 1 : 1 - way(gone / move.ms))
const placeOf = (leg: Leg): number => {
  const { gone, leaves, edge, from, to, end } = leg
  if (gone >= end) return to
  if (leaves && gone > leaves.gone) return leaves.at + leaves.speed * (gone - leaves.gone)
  return edge + from * restOf(leg, gone)
}

// `draw` is told how much of its time this frame counted for, and how much of the bar's is left. `began`: told once, in the
// first frame of a movement, since when it runs (performance.now()).
export function makeTravel(draw: (at: Place, counted: number, left: number) => void, began: (since: number) => void) {
  let at: Place = { text: 0, bar: 0 }
  let legs: { text: Leg; bar: Leg } | null = null
  let move: KeyboardMove | null = null
  let last = 0
  let slow = 0
  let counts = FRAME_MS
  let said = false
  let frame = 0

  const both = () => (legs ? [legs.text, legs.bar] : [])
  const left = () => Math.max(0, ...both().map((leg) => leg.end - leg.gone))
  const tick = (now: number) => {
    frame = 0
    if (!legs || !move) return
    const long = Math.max(0, now - last)
    slow = long > SLOW_MS ? slow + 1 : 0
    counts = slow > SLOW_FRAMES ? Math.min(LONGEST_MS, counts * FASTER) : FRAME_MS
    const step = Math.min(long, counts)
    for (const leg of both()) {
      const due = now - leg.move.at - (leg.move.early ? WORD_MS : 0)
      if (leg.gone <= 0) leg.gone = Math.min(due, step)
      // (Ahead of the keyboard, which the page took to go before the shell said when: it is waited for on the way.)
      else leg.gone += due < leg.gone ? step / 2 : Math.min(step, due - leg.gone)
      leg.at = placeOf(leg)
    }
    last = Math.max(last, now)
    at = { text: legs.text.at, bar: legs.bar.at }
    const { gone, end } = legs.bar
    draw(at, gone > 0 ? step : 0, end - gone)
    if (gone > 0 && !said) {
      said = true
      began(now - gone)
    }
    if (left() > 0) frame = requestAnimationFrame(tick)
  }
  const stand = (place: Place) => {
    cancelAnimationFrame(frame)
    frame = 0
    move = legs = null
    at = place
  }
  // `beyond`: how much of the way is further than the keyboard goes.
  const legTo = (was: Leg | undefined, next: KeyboardMove, here: number, to: number, beyond = 0): Leg => {
    // It is on its way there.
    if (was?.move === next && Math.abs(was.to - to) < 0.01 && Math.abs(was.at - here) < 0.01) return was
    const now = performance.now()
    const leg: Leg = {
      at: here,
      to,
      from: 0,
      edge: to,
      leaves: null,
      move: next,
      way: wayOf(next.ease),
      gone: was?.move === next ? was.gone : Math.min(0, now - next.at),
      end: next.ms,
    }
    if (restOf(leg, leg.gone) < LITTLE) {
      leg.move = { ...next, at: now, ms: KEYBOARD_MS }
      leg.gone = 0
      leg.end = KEYBOARD_MS
    }
    // (One that is further down already goes to its end as the keyboard does.)
    if (beyond > 0 && here < to - beyond) leg.edge = to - beyond
    leg.from = (here - leg.edge) / restOf(leg, leg.gone)
    if (leg.edge === to) return leg
    let [early, late] = [0, leg.move.ms]
    for (let i = 0; i < 20; i++) {
      const half = (early + late) / 2
      if (restOf(leg, half) > 1 - LEAVES_AT) early = half
      else late = half
    }
    const gone = Math.max(late, leg.gone)
    const from = leg.edge + leg.from * restOf(leg, gone)
    const speed = Math.max((to - from) / BEYOND_MS, -leg.from * (restOf(leg, gone - 1) - restOf(leg, gone)))
    leg.leaves = { gone, at: from, speed }
    leg.end = gone + (to - from) / speed
    return leg
  }

  return {
    // Where they were drawn last.
    seen: () => at,
    on: () => move !== null,
    // How long it takes from here on if no frame is late, and the little that is waited after it.
    rest: () => (move ? left() + KEYBOARD_REST_MS + last - performance.now() : 0),
    // When something was drawn last, or this began.
    last: () => last,
    // Whether all of it has been drawn.
    over: () => !move || left() <= 0,
    // Another movement of the keyboard begins.
    start(next: KeyboardMove) {
      move = next
      last = performance.now()
      slow = 0
      counts = FRAME_MS
      said = false
    },
    // The way goes to `end` from here on, beginning at `here`, with the same clock. The last `beyond` px of the bar's are
    // further than the keyboard goes.
    aim(here: Place, end: Place, beyond = 0) {
      if (!move) return
      legs = {
        text: legTo(legs?.text, move, here.text, end.text),
        bar: legTo(legs?.bar, move, here.bar, end.bar, beyond),
      }
      at = here
      draw(at, 0, legs.bar.end - legs.bar.gone)
      if (!frame) frame = requestAnimationFrame(tick)
    },
    // There at once. `stand`: they are there already, by the layout.
    put(place: Place) {
      stand(place)
      draw(at, 0, 0)
    },
    stand,
  }
}
