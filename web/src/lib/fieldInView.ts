// A field of the page itself, on an iPhone or iPad: nothing moves as the keyboard comes where the field is in view above it,
// and where it would be hidden the page moves by what that takes and no more, together with the keyboard. WebKit's own way is
// to put the field in the middle of what is left, also one that nothing hides. (docs/design/apps.md §7.8.)
//
// It is kept from that by the focus with `preventScroll` (lib/stillBehind gives it), which has to be decided at the focus,
// when nobody knows how high the keyboard will be. So the only question there is whether the page can bring the field into
// view itself, wherever it is (`showsItself`): if there is any doubt, the system does it as ever. The rest waits for the first
// news of the keyboard: in an app the shell's word, before anything moves; in a browser the size of the visual viewport.
//
// In view is the field with what belongs to it: the button that sends it, or the list it opens. Where that is too much for
// the room it is the line with the cursor and the button; where these are too far apart the field alone, and in a text taller
// than the room the line with the cursor.
//
// At its end a page cannot be scrolled as far as a field may need, so it is given room below (`--field-room`, index.css) for
// as long as the keyboard is there. Afterwards the page stays where it is, unless that was in this room: it goes back with
// the keyboard then.
import { clientOs } from './clientInfo'
import { scrollerOf, viewOf, viewTop } from './keepPlace'
import { keyboardMove, keyboardTold, onKeyboardMove } from './keyboardMove'
import { goesTo, listRoomOf, onPageField } from './listRoom'
import { EASE, MS, motionOk } from './motion'
import { typedIn } from './typedIn'
import { FIELD_GAP } from './windowEdges'

const root = () => document.documentElement
const keyboard = () => root().hasAttribute('data-keyboard')
const px = (value: string) => parseFloat(value) || 0

// What brings its fields into view itself, or lies over the page.
const OTHERS =
  '[data-layer], [data-slot="auth-shell"], [data-slot="popover-content"], [data-own-scroll], [data-keyboard-shell]'

/** Whether this is a field that the page brings into view itself. */
export function showsItself(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !typedIn(el)) return false
  const vv = window.visualViewport
  if (!vv || vv.scale > 1.01 || clientOs() !== 'ios' || el.closest(OTHERS)) return false
  // What stands still in the window is not moved by a scroll.
  for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
    const { position, bottom } = getComputedStyle(p)
    if (position === 'fixed' || (position === 'sticky' && bottom !== '' && bottom !== 'auto')) return false
  }
  return true
}

// ---- where things are ----

interface Span {
  top: number
  bottom: number
}

// What is in view of the page, or will be once the keyboard is there.
function inView(): Span {
  const { top, bottom } = viewOf(null)
  const told = keyboardTold()
  return {
    top: Math.max(top, viewTop()),
    bottom: told === null ? bottom : Math.min(bottom, root().clientHeight - told),
  }
}

// The button that sends this field: below it in its form, with no other field between.
function buttonOf(field: HTMLElement): Element | null {
  const form = field.closest('form')
  if (!form) return null
  const all = [...form.querySelectorAll('input, textarea, select, [contenteditable="true"], [type="submit"]')]
  const next = all.slice(all.indexOf(field) + 1).find((el) => typedIn(el) || el.matches('select, [type="submit"]'))
  return next?.matches('[type="submit"]') ? next : null
}

const COPIED = [
  ...['box-sizing', 'width', 'border-width', 'border-style', 'padding', 'font', 'letter-spacing', 'word-spacing'],
  ...['line-height', 'text-indent', 'text-transform', 'tab-size', 'word-break', 'direction'],
]
// The line with the cursor of a text of many lines: the browser does not say where it is, so the text up to it is laid out
// once more beside the page. From the top of the text.
function lineOf(field: HTMLTextAreaElement): Span {
  const style = getComputedStyle(field)
  const copy = document.createElement('div')
  for (const name of COPIED) copy.style.setProperty(name, style.getPropertyValue(name))
  Object.assign(copy.style, {
    position: 'fixed',
    left: '-9999px',
    top: '0',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  })
  const at = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd
  copy.textContent = field.value.slice(0, at)
  const mark = copy.appendChild(document.createElement('span'))
  mark.textContent = '\u200b'
  document.body.append(copy)
  const line = mark.getBoundingClientRect()
  const from = copy.getBoundingClientRect().top
  copy.remove()
  return { top: line.top - from, bottom: line.top - from + line.height }
}
// Where that line is, or the edge of the field that it is behind.
function cursorOf(field: HTMLTextAreaElement): Span {
  const line = lineOf(field)
  const r = field.getBoundingClientRect()
  const top = Math.min(Math.max(r.top + line.top - field.scrollTop, r.top), r.bottom)
  return { top, bottom: Math.min(top + line.bottom - line.top, r.bottom) }
}
// In a field that is as high as it gets the text goes along with the cursor. WebKit does that for a letter, not for a line
// break.
function followCursor(field: HTMLInputElement | HTMLTextAreaElement) {
  if (!(field instanceof HTMLTextAreaElement) || field.scrollHeight <= field.clientHeight) return
  const { paddingTop, paddingBottom } = getComputedStyle(field)
  const line = lineOf(field)
  const top = line.top - px(paddingTop)
  const bottom = line.bottom + px(paddingBottom) - field.clientHeight
  if (field.scrollTop > top) field.scrollTop = top
  else if (field.scrollTop < bottom) field.scrollTop = bottom
}

// What is to be in view, in a room of this height.
function wanted(field: HTMLInputElement | HTMLTextAreaElement, height: number): Span {
  const { top, bottom } = field.getBoundingClientRect()
  const list = field.getAttribute('aria-expanded') === 'true' ? listRoomOf(field) : 0
  if (list && bottom - top <= height) return { top, bottom: Math.min(bottom + list, top + height) }
  const button = buttonOf(field)?.getBoundingClientRect()
  const both =
    button && button.height > 0 ? { top: Math.min(top, button.top), bottom: Math.max(bottom, button.bottom) } : null
  if (both && both.bottom - both.top <= height) return both
  const line = field instanceof HTMLTextAreaElement ? cursorOf(field) : null
  // Not both: what is being written and the button, while the first lines go up out of view.
  if (both && line && both.bottom > line.bottom && both.bottom - line.top <= height)
    return { top: line.top, bottom: both.bottom }
  return bottom - top <= height || !line ? { top, bottom } : line
}

// By how much it has to go up (or down: less than 0) to be in view.
function missing({ top, bottom }: Span, view: Span): number {
  if (bottom > view.bottom) return Math.min(bottom + FIELD_GAP - view.bottom, top - FIELD_GAP - view.top)
  return top < view.top ? top - FIELD_GAP - view.top : 0
}

// ---- the room below the page ----

let room = 0
// What the page keeps clear at its end while there is no keyboard: it goes with the keyboard, and comes back.
let clear = 0
const clearNow = () => px(getComputedStyle(root()).scrollPaddingBottom)

function setRoom(to: number) {
  room = to
  if (to > 0) root().style.setProperty('--field-room', `${Math.ceil(to)}px`)
  else root().style.removeProperty('--field-room')
}
// How far the page can be scrolled.
const most = () => root().scrollHeight - Math.max(root().clientHeight, window.innerHeight)
function makeRoom(top: number) {
  const more = top - (most() - clearNow())
  if (more > 0) setRoom(room + more)
}

// ---- the movement ----

interface Way {
  box: Element | null
  from: number
  to: number
}
function put(box: Element | null, top: number) {
  if (box) box.scrollTop = top
  else window.scrollTo({ left: window.scrollX, top, behavior: 'instant' })
}

let ways: Way[] = []
let frame = 0
function stop() {
  cancelAnimationFrame(frame)
  frame = 0
  ways = []
}

// With the keyboard, by its own clock, where it is only beginning; else in the time that is left, or as anything moves.
function timing() {
  const now = performance.now()
  const move = keyboardMove()
  const left = move.at + move.ms - now
  if (now - move.at < 50) return { at: move.at, ms: move.ms, ease: move.ease }
  return { at: now, ms: left > MS.fast ? left : MS.base, ease: EASE.move }
}
function clockOf(ms: number, ease: string): ((at: number) => number) | null {
  if (ms <= 0 || !motionOk() || typeof KeyframeEffect === 'undefined') return null
  const effect = new KeyframeEffect(null, null, { duration: ms, easing: ease, fill: 'both' })
  const clock = new Animation(effect, document.timeline)
  clock.pause()
  return (at) => {
    clock.currentTime = Math.min(Math.max(at, 0), ms)
    return effect.getComputedTiming().progress ?? 1
  }
}

function go(next: Way[], then?: () => void, still = false) {
  // It is on its way there already.
  if (
    ways.length === next.length &&
    next.every(({ box, to }, i) => ways[i].box === box && Math.abs(ways[i].to - to) < 1)
  ) {
    if (!next.length) then?.()
    return
  }
  const { at, ms, ease } = ways.length ? { at: performance.now(), ms: MS.base, ease: EASE.move } : timing()
  const page = window.location.pathname
  stop()
  if (!next.length) return then?.()
  const clock = still ? null : clockOf(ms, ease)
  const end = () => {
    next.forEach(({ box, to }) => put(box, to))
    stop()
    then?.()
  }
  if (!clock) return end()
  ways = next
  for (const { box, to } of next) goesTo(box ?? root(), to, at + ms)
  const step = () => {
    // Another page has its own place.
    if (window.location.pathname !== page) return stop()
    const passed = performance.now() - at
    if (passed >= ms) return end()
    const done = clock(passed)
    ways.forEach(({ box, from, to }) => put(box, from + (to - from) * done))
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

// ---- the field that is written in ----

let at: HTMLInputElement | HTMLTextAreaElement | null = null
// A finger has moved the page since: it is not pulled back.
let left = false
let later: ReturnType<typeof setTimeout> | undefined
let ending: ReturnType<typeof setTimeout> | undefined

// (Where it is once what moves now is there.)
function show(still = false, again = true) {
  const field = at
  if (!field?.isConnected || left || (window.visualViewport?.scale ?? 1) > 1.01) return
  const view = inView()
  const boxes: HTMLElement[] = []
  for (let box = scrollerOf(field); box; box = scrollerOf(box)) boxes.push(box)
  // Under a head that sticks to the top nothing is seen (ui/layerHead says how far it reaches), nor at an end that fades
  // (ui/scroll-fade).
  const edges = (box: HTMLElement) => {
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(box)
    return { head: px(scrollPaddingTop), foot: px(scrollPaddingBottom) }
  }
  const clear = boxes.map((box) => box.clientHeight - edges(box).head - edges(box).foot)
  const height = Math.min(view.bottom - view.top, ...clear) - 2 * FIELD_GAP
  const span = wanted(field, height)
  const next: Way[] = []
  let gone = 0
  const need = (area: Span) => missing({ top: span.top - gone, bottom: span.bottom - gone }, area)
  for (const box of boxes) {
    const { head, foot } = edges(box)
    const top = box.getBoundingClientRect().top + box.clientTop
    const from = box.scrollTop
    const by = need({ top: top + head, bottom: top + box.clientHeight - foot })
    const to = Math.max(0, Math.min(from + by, box.scrollHeight - box.clientHeight))
    if (Math.abs(to - from) < 1) continue
    next.push({ box, from, to })
    gone += to - from
  }
  const from = window.scrollY
  const to = Math.max(0, from + need(view))
  makeRoom(Math.max(from, to))
  if (Math.abs(to - from) >= 1) next.push({ box: null, from, to })
  // Once more at the end: what is around the field may have changed its height meanwhile.
  go(next, again && next.length ? () => show(false, false) : undefined, still)
}

// The room goes once the bar at the bottom is back, which waits for the keyboard to be gone for good.
const BAR_BACK_MS = 600
let finger: { x: number; y: number; inField: boolean } | null = null
function end() {
  clearTimeout(ending)
  if (!room) return stop()
  const back = Math.max(0, most() - room + Math.max(0, clear - clearNow()))
  if (window.scrollY > back + 1 && !finger) go([{ box: null, from: window.scrollY, to: back }])
  else stop()
  const { at: began, ms } = keyboardMove()
  ending = setTimeout(
    () => {
      // (A finger holds the page there.)
      if (window.scrollY > most() - room + 1) return end()
      stop()
      setRoom(0)
    },
    Math.max(BAR_BACK_MS, began + ms - performance.now()),
  )
}

function news() {
  if (keyboard()) {
    clearTimeout(ending)
    show()
  } else if (room) end()
  // (A row of keys that belongs to a keyboard on the desk covers something too.)
  else if (at) show()
}

function start(field: HTMLInputElement | HTMLTextAreaElement) {
  at = field
  left = false
  clearTimeout(ending)
  clearTimeout(later)
  if (!keyboard()) {
    clear = clearNow()
    // As the bar at the bottom goes the page gets shorter, and one at its end would be moved by that.
    makeRoom(window.scrollY)
    return
  }
  // From field to field there may be no news. (The page may be laid out anew for this one first.)
  requestAnimationFrame(() => at === field && show())
  later = setTimeout(() => at === field && show(), BAR_BACK_MS)
}

const onFocus = (e: FocusEvent) => {
  const field = e.target as Element
  if (showsItself(field)) return start(field)
  at = null
}
const onLeft = (e: FocusEvent) => {
  if (e.target !== at) return
  at = null
  clearTimeout(later)
  // The focus moves from field to field through nothing.
  setTimeout(() => !at && !keyboard() && end())
}
const onClick = (e: MouseEvent) => {
  if (at && e.target === at && document.activeElement === at) start(at)
}

// Written: a field that gets longer goes on being in view, with its cursor. It is simply there, as what is typed is.
let looks = 0
let follows = false
// (`writing`: the text goes along with the cursor too. Otherwise somebody may be looking at an earlier line of it.)
function lookSoon(writing = false) {
  follows ||= writing
  cancelAnimationFrame(looks)
  looks = requestAnimationFrame(() => {
    if (at && follows) followCursor(at)
    follows = false
    if (!ways.length) show(true)
  })
}
// A moment after a letter WebKit scrolls for the cursor alone, and takes the page back from where it was put. So a scroll
// that comes this soon after the writing is looked at, and the place once more when the writing has come to rest.
const WRITING_MS = 600
const REST_MS = 250
let written = -Infinity
let resting: ReturnType<typeof setTimeout> | undefined
function wrote() {
  written = performance.now()
  lookSoon(true)
  clearTimeout(resting)
  resting = setTimeout(() => at && !finger && lookSoon(), REST_MS)
}
const onScroll = () => {
  if (at && keyboard() && !finger && !left && !ways.length && performance.now() - written < WRITING_MS) lookSoon()
}
const onInput = (e: Event) => {
  if (!at || e.target !== at) return
  left = false
  wrote()
}
const onCursor = () => {
  if (at && document.activeElement === at && keyboard()) wrote()
}

// Further than this a finger drags.
const DRAG = 10
const onTouch = (e: TouchEvent) => {
  const touch = e.touches[0]
  finger = touch ? { x: touch.clientX, y: touch.clientY, inField: !!at?.contains(e.target as Node) } : null
}
const onDrag = (e: TouchEvent) => {
  const touch = e.touches[0]
  if (!touch || !finger || finger.inField) return
  if (Math.hypot(touch.clientX - finger.x, touch.clientY - finger.y) <= DRAG) return
  left = true
  stop()
}
const onLift = () => void (finger = null)

// Before the first render, after installWindowEdges and installStillBehind. Returns how to take it down.
export function installFieldInView(): () => void {
  const vv = window.visualViewport
  const passive = { capture: true, passive: true }
  const unhear = [
    onKeyboardMove(news),
    onPageField((field) => {
      if (field !== at) return false
      if (keyboard()) show()
      return true
    }),
  ]
  document.addEventListener('focusin', onFocus)
  document.addEventListener('focusout', onLeft)
  document.addEventListener('input', onInput, true)
  document.addEventListener('selectionchange', onCursor)
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('click', onClick, true)
  window.addEventListener('touchstart', onTouch, passive)
  window.addEventListener('touchmove', onDrag, passive)
  window.addEventListener('touchend', onLift, passive)
  window.addEventListener('touchcancel', onLift, passive)
  vv?.addEventListener('resize', news)
  return () => {
    unhear.forEach((f) => f())
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('focusout', onLeft)
    document.removeEventListener('input', onInput, true)
    document.removeEventListener('selectionchange', onCursor)
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('touchstart', onTouch, true)
    window.removeEventListener('touchmove', onDrag, true)
    window.removeEventListener('touchend', onLift, true)
    window.removeEventListener('touchcancel', onLift, true)
    vv?.removeEventListener('resize', news)
    clearTimeout(later)
    clearTimeout(ending)
    clearTimeout(resting)
    cancelAnimationFrame(looks)
    written = -Infinity
    follows = false
    stop()
    setRoom(0)
    at = finger = null
    left = false
    clear = 0
  }
}
