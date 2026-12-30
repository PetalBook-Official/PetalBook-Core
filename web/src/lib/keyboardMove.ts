// What a phone's keyboard covers of the page, and how it is moving there: by the word of a shell (`keyboard`,
// docs/design/apps.md §7.8), which comes as the movement begins, else by the visual viewport, which tells the end of the
// movement in one step at some moment of it.
//
// The last news counts. For as long as a movement that a shell told of lasts, and a little longer, the visual viewport is
// not asked: what it says then may still be about the movement before. After that it is right where it has said anything
// since the message, and where it has not (a message without a resize) the message is.
//
// While the app is in the background, or the phone is locked, nothing moves, and nothing of what the keyboard is said to do
// is believed: the system takes it away and brings it back as it likes, and the page would be seen to do the same on the
// return. Where something is being written in, the keyboard counts as it was, until it is there again, or has had its
// time to come. What it does in that time the page takes over in one step.
//
// The keyboard draws over the page, so the bar may be late on the way up and early on the way down, where nobody sees it,
// and never the other way round: what it leaves free is a hole. The system announces the keyboard some 20 to 60 ms before
// it comes up, so a movement up begins that much after the message. A movement down begins when the system announced it.
//
// Where what is written in loses the focus and nothing else that is typed in has it, the keyboard goes, and the page knows that before the
// system says so. Under a shell that has told of a movement it is taken to go at once, as it moved last. The message then
// corrects that; where neither it nor the visual viewport says anything of the kind, the keyboard is where it was.
//
// A tap on a button takes the focus away with its mousedown, and its mouseup and click are aimed at what lies under the
// finger by then. So nothing goes down with the keyboard between the two: the button would be gone from under the tap.
import { onKeyboard, type KeyboardCurve, type KeyboardMessage } from './shell'
import { typedIn } from './typedIn'

export interface KeyboardMove {
  // When it began, or will (performance.now()), how long it takes, and its curve.
  at: number
  ms: number
  ease: string
  // The shell said when: `at` is the keyboard's own time. Else it is the page's, and may begin with the next frame.
  told?: boolean
  // The page takes the keyboard to go, and the shell has not said so yet.
  early?: boolean
}

// The system's curve on iOS, which has no name in CSS.
const SYSTEM = 'cubic-bezier(0.38, 0.7, 0.125, 1)'
// The keyboard of iOS moves as a critically damped spring does, and the app sends the four numbers that come nearest to it
// (2.6 % off at most, some 9 px). Where they come, the spring itself is drawn, by points close enough together.
const NEAR_SPRING = '0.3, 0.54, 0.09, 0.99'
const POINTS = 60
const springAt = (s: number) => 1 - (1 + 9.03 * s) * Math.exp(-9.03 * s)
const SPRING = `linear(${Array.from({ length: POINTS }, (_, i) => +springAt(i / POINTS).toFixed(4)).join(', ')}, 1)`
let linear: boolean | undefined
const knowsLinear = () =>
  (linear ??= typeof CSS !== 'undefined' && !!CSS.supports?.('transition-timing-function', 'linear(0, 0.5, 1)'))
export function easeOf(curve: KeyboardCurve): string {
  if (curve === 'system') return SYSTEM
  const four = curve.join(', ')
  return four === NEAR_SPRING && knowsLinear() ? SPRING : `cubic-bezier(${four})`
}
// The same curve for a script: how much of the way (0 to 1) is gone after how much of the time.
export function wayOf(ease: string): (time: number) => number {
  const [x1, y1, x2, y2] = ease === SPRING ? [] : (ease.match(/-?[\d.]+/g) ?? []).map(Number)
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return springAt
  const at = (a: number, b: number, u: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3
  return (time) => {
    let from = 0
    let to = 1
    // (To a 4000th of the way: less than what can be seen.)
    for (let i = 0; i < 20; i++) {
      const u = (from + to) / 2
      if (at(x1, x2, u) < time) from = u
      else to = u
    }
    return at(y1, y2, to)
  }
}
// How long the bar takes where only the visual viewport tells.
export const KEYBOARD_MS = 250
// How much longer than the movement the layout waits before it takes its final form: nobody sees it wait.
export const KEYBOARD_REST_MS = 80
// How much longer than the movement the visual viewport may still tell of what was before.
const LATE_MS = 200
// Less than this covered is no keyboard.
const KEYBOARD_MIN = 120
// How long after the message the keyboard comes up.
export const KEYBOARD_COMES_MS = 50
// How long the keyboard, taken to go, may take to be said to.
const GUESS_MS = 300
// How long after a return the keyboard may take to be there again, and moves nothing.
export const BACK_MS = 1000
// How long a tap may take from its mousedown to its click (some 15 ms), or a button of a mouse be held, before the
// keyboard goes all the same; and how long after its mouseup the click may come.
const PRESS_MS = 500
const CLICK_MS = 50

const listeners = new Set<() => void>()
let stops: (() => void)[] = []
let told: { height: number; until: number } | null = null
let sized = false
let timer: ReturnType<typeof setTimeout> | undefined
let move: KeyboardMove = { at: -Infinity, ms: 0, ease: SYSTEM }
// How the keyboard moved last by the word of the shell, and what it covered before it was taken to go.
let last: { ms: number; ease: string } | null = null
let guessed: number | null = null
// The movement began before the shell said anything of it.
let unsaid = false

const now = () => performance.now()
// The size of the page without the keyboard, for whoever hears of it: asked once, before the first of them writes anything.
// Asked after a write, the browser works out every style of the page there and then, once for each who asks. It counts
// until what is drawn for the news is drawn (React does that in the same turn).
let page: { height: number; inView: number } | null = null
export const pageHeight = () => page?.height ?? document.documentElement.clientHeight
export const widthInView = () => page?.inView ?? window.visualViewport?.width ?? 0
export const hearsOfKeyboard = () => page !== null
const forget = () => void (page = null)
const tell = () => {
  page = { height: document.documentElement.clientHeight, inView: window.visualViewport?.width ?? 0 }
  ;[...listeners].forEach((f) => f())
  queueMicrotask(forget)
}

// Away: in the background. `backUntil`: the return is not over yet. `held`: what the keyboard covered before.
let away = false
let backUntil = -Infinity
let held: { height: number; width: number } | null = null
let grace: ReturnType<typeof setTimeout> | undefined
// What was covered by the last news, and before it changed.
let seen = 0
let before = { height: 0, at: -Infinity }

const outOfView = () => {
  const vv = window.visualViewport
  return vv ? document.documentElement.clientHeight - vv.height * vv.scale : 0
}
const covered = () => (told ? told.height : outOfView())
const note = () => {
  const height = covered()
  if (Math.abs(height - seen) > 1) before = { height: seen, at: now() }
  seen = height
}
const writing = () =>
  !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
const still = () => away || now() < backUntil
// `after`: how much later than now it begins (or earlier).
const begin = (ms: number, ease = SYSTEM, after = 0) => {
  const moves = ms > 0 && !still()
  unsaid = false
  move = { at: now() + (moves ? after : 0), ms: moves ? ms : 0, ease }
}

function hold(height: number) {
  held = { height, width: document.documentElement.clientWidth }
}
function release() {
  clearTimeout(grace)
  held = null
  begin(0)
  tell()
}
const wait = () => {
  clearTimeout(grace)
  grace = setTimeout(release, BACK_MS)
}
// After each news. Returns whether what was held goes on counting, so that nobody has to be told.
function goesOnHeld(): boolean {
  const was = seen
  note()
  if (!still()) return false
  const up = seen > KEYBOARD_MIN
  if (held) {
    if (away) return true
    // (Turned meanwhile, it is another page.)
    if (!up && writing() && held.width === document.documentElement.clientWidth) return true
    clearTimeout(grace)
    held = null
  } else if (!up && was > KEYBOARD_MIN && writing()) {
    // Taken away and brought back once more.
    hold(was)
    if (!away) wait()
    return true
  }
  return false
}

function leave() {
  if (away) return
  note()
  away = true
  clearTimeout(grace)
  // (The keyboard may have been sent away a moment before the page hears that it is not seen any more.)
  const height = seen <= KEYBOARD_MIN && now() - before.at < BACK_MS ? before.height : seen
  if (!held && height > KEYBOARD_MIN && writing()) hold(height)
  // What was moving is there.
  begin(0)
  tell()
}
// The page is seen again; each of the signs of it, in whatever order they come.
function comeBack() {
  if (document.visibilityState === 'hidden' || (!away && now() >= backUntil)) return
  away = false
  backUntil = now() + BACK_MS
  if (!held) return
  note()
  if (seen > KEYBOARD_MIN || !writing() || held.width !== document.documentElement.clientWidth) release()
  else wait()
}
const onVisible = () => (document.visibilityState === 'hidden' ? leave() : comeBack())
// Somebody touches the page: from here on the keyboard is asked for by them.
const onPress = () => {
  if (!held) backUntil = -Infinity
}

// A tap under way, and what the keyboard does once it is over.
let pressed: ReturnType<typeof setTimeout> | undefined
let after: (() => void) | null = null
const over = () => {
  clearTimeout(pressed)
  pressed = undefined
  const then = after
  after = null
  then?.()
}
const overIn = (ms: number) => {
  clearTimeout(pressed)
  pressed = setTimeout(over, ms)
}
const onTap = (e: Event) => {
  if (e.type === 'mousedown') return covered() > KEYBOARD_MIN ? overIn(PRESS_MS) : undefined
  // (After whatever the click does: it may give the focus to another field.)
  if (pressed !== undefined) overIn(e.type === 'click' ? 0 : CLICK_MS)
}
const TAP = ['mousedown', 'mouseup', 'click']

// (Later in the same task another field may take the focus: the keyboard stays.)
const onLeft = (e: Event) => {
  if (!typedIn((e as FocusEvent).relatedTarget)) queueMicrotask(guess)
}
function guess() {
  // (What the shell has said meanwhile is better than a guess.)
  if (pressed !== undefined) return void (after ??= guess)
  const height = covered()
  if (typedIn() || !last || guessed !== null || held || still() || height <= KEYBOARD_MIN) return
  clearTimeout(timer)
  guessed = height
  told = { height: 0, until: now() + last.ms + LATE_MS }
  sized = false
  timer = setTimeout(checkGuess, GUESS_MS)
  note()
  begin(last.ms, last.ease)
  move.early = true
  unsaid = true
  tell()
}
function checkGuess() {
  if (guessed === null || !told) return
  if (!sized || outOfView() > KEYBOARD_MIN) return takeBack()
  guessed = null
  timer = setTimeout(rest, Math.max(0, told.until - now()))
}
function takeBack() {
  if (guessed === null) return
  clearTimeout(timer)
  told = { height: guessed, until: now() }
  guessed = null
  sized = false
  note()
  begin(KEYBOARD_MS)
  tell()
}
const onField = () => {
  if (typedIn()) takeBack()
}

const SIGNS: [EventTarget, string, (e: Event) => void][] = []
function watchReturn() {
  SIGNS.push(
    [document, 'visibilitychange', onVisible],
    [window, 'pagehide', leave],
    [window, 'pageshow', comeBack],
    [window, 'focus', comeBack],
    [window, 'pointerdown', onPress],
    [document, 'focusout', onLeft],
    [document, 'focusin', onField],
  )
  // (Not as they go down to an element: the focus of a field is no sign.)
  SIGNS.forEach(([on, name, f]) => on.addEventListener(name, f, { passive: true }))
  TAP.forEach((name) => window.addEventListener(name, onTap, { capture: true, passive: true }))
  seen = covered()
}
function stopWatching() {
  SIGNS.splice(0).forEach(([on, name, f]) => on.removeEventListener(name, f))
  TAP.forEach((name) => window.removeEventListener(name, onTap, true))
  clearTimeout(pressed)
  pressed = undefined
  after = null
  clearTimeout(grace)
  away = false
  backUntil = -Infinity
  held = null
  before = { height: 0, at: -Infinity }
}

// What is covered, in px from the bottom of the page, where a shell says it or it is held; null: ask the visual viewport.
export const keyboardTold = () => held?.height ?? told?.height ?? null
// The movement that is under way, or was the last.
export const keyboardMove = () => move
// What still moves with the keyboard may end after it, where the page was busy (editor/keyboardTravel). Whoever takes away
// what is moved waits for that as well: `whenStill` calls back in `ms`, or once nothing moves any more.
const movers = new Set<object>()
export const moves = (who: object, on: boolean) => void (on ? movers.add(who) : movers.delete(who))
const LOOK_AGAIN_MS = 16
export function whenStill(then: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout>
  const look = () => {
    if (movers.size > 0) timer = setTimeout(look, LOOK_AGAIN_MS)
    else then()
  }
  timer = setTimeout(look, ms)
  return () => clearTimeout(timer)
}
// For what goes along with it by an animation of its own that begins now: null where nothing has just begun. The curve is
// the one of four numbers, which a browser can draw apart from the page's own work; a curve of many points it may not.
export function withKeyboard(): { ms: number; ease: string; delay: number } | null {
  const delay = move.at - now()
  if (move.ms <= 0 || delay < -50) return null
  return { ms: move.ms, ease: move.ease === SPRING ? `cubic-bezier(${NEAR_SPRING})` : move.ease, delay }
}

function onResize() {
  forget()
  sized = true
  if (told && now() < told.until) return
  told = null
  const was = seen
  if (goesOnHeld()) return
  // (The page may hear of the new size before the shell's message: it is the same movement, and under way by then.)
  if (!last || Math.abs(seen - was) <= KEYBOARD_MIN) return void begin(KEYBOARD_MS)
  begin(last.ms, last.ease)
  unsaid = true
}

function rest() {
  if (!told || !sized) return
  told = null
  if (goesOnHeld()) return
  begin(KEYBOARD_MS)
  tell()
}

// Told of every message, and once more when the visual viewport is asked again. Whoever follows the resizes of the visual
// viewport as well asks here first, so that this is up to date by then. (A shell answers who begins to listen with what
// there is already: that is known when this returns, and nobody is told of it.)
export function onKeyboardMove(listener: () => void): () => void {
  if (listeners.size === 0) {
    const vv = window.visualViewport
    vv?.addEventListener('resize', onResize)
    watchReturn()
    const heard = ({ height, duration, curve, age }: KeyboardMessage) => {
      after = null
      if (pressed !== undefined && height < covered()) {
        const at = now()
        after = () => heard({ height, duration, curve, age: age + now() - at })
        return
      }
      clearTimeout(timer)
      const ease = easeOf(curve)
      if (duration > 0) last = { ms: duration, ease }
      const was = covered()
      // It is on its way already.
      const known = unsaid && Math.abs(height - was) < 2 && move.ms === duration && move.ease === ease
      unsaid = false
      guessed = null
      told = { height, until: now() + duration + LATE_MS }
      sized = false
      timer = setTimeout(rest, duration + LATE_MS)
      if (goesOnHeld()) return
      // (The page began it by itself, and a little early: it goes by the keyboard's own time from here on. Written into the
      // movement that everybody has, so that nobody has to be told, and the page laid out for each of them.)
      if (known) return void Object.assign(move, { at: Math.max(move.at, now() - age), told: true, early: false })
      begin(duration, ease, height > was ? KEYBOARD_COMES_MS : -age)
      move.told = true
      tell()
    }
    const off = onKeyboard(heard)
    stops = [() => vv?.removeEventListener('resize', onResize), () => off?.(), stopWatching]
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    stops.forEach((f) => f())
    stops = []
    clearTimeout(timer)
    told = null
    last = null
    guessed = null
    unsaid = false
    move = { ...move, at: -Infinity }
  }
}
