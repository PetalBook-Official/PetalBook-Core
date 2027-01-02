// The edges of the window (docs/design/apps.md §7.8), as variables of <html> that the stylesheet lays the page out by
// (edges.css): what a shell says the page must keep clear, and what a phone's keyboard leaves in view. A browser says
// the first by env() in the stylesheet, and nothing is set here for it.
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { keyboardMove, keyboardTold, onKeyboardMove } from './keyboardMove'
import { listRoomOf } from './listRoom'
import { motionOk } from './motion'
import { moveRows } from './rowMove'
import { onInsets, onKeyboardFrame, shareStatusBar, sharesStatusBar, type Insets } from './shell'
import { setShellControls, titleBarState } from './titleBar'

const root = () => document.documentElement
function set(name: string, px: number | null) {
  const { style } = root()
  const value = px === null ? '' : `${px}px`
  if (style.getPropertyValue(name) === value) return
  if (value) style.setProperty(name, value)
  else style.removeProperty(name)
}

// ---- the insets ----

// How far menus and popovers keep from the window's edges, where a shell says what is over them (none: their own way).
type Padding = { top: number; right: number; bottom: number; left: number }
const GAP = 5
let padding: Padding | undefined
const listeners = new Set<() => void>()
const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}
export const edgePadding = () => padding
export const useEdgePadding = () => useSyncExternalStore(subscribe, edgePadding, () => undefined)

function pad(next: Padding | undefined) {
  if (JSON.stringify(next) === JSON.stringify(padding)) return
  padding = next
  listeners.forEach((notify) => notify())
}

// Where a shell draws its bar.
let barPlace: Insets['bar'] = 'bottom'
export const useShellBarPlace = () => useSyncExternalStore(subscribe, () => barPlace)
function place(next: Insets['bar']) {
  if (next === barPlace) return
  barPlace = next
  listeners.forEach((notify) => notify())
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const

// Whether the shell has said its insets already: what it says first is where the page begins, and moves nothing.
let said = false

function take(insets: Insets | null, whole: boolean) {
  // The system's window buttons in the first row. (A window without a title bar knows them by its free area.)
  const controls = whole && !titleBarState().on ? (insets?.controls ?? null) : null
  const moved =
    said && insets && (controls !== null) !== root().hasAttribute('data-window-controls') ? moveRows() : undefined
  said = insets !== null
  // A page that has not the whole window is inside the safe area already: only what is at its bottom is news.
  for (const side of SIDES) set(`--shell-${side}`, insets && (whole || side === 'bottom') ? insets[side] : null)
  // While a keyboard is up nothing else is at the bottom: what was there is there again once it goes.
  if (!insets || insets.bottom > 0 || !((keyboardTold() ?? covered) > 0)) set('--shell-rest', insets && insets.bottom)
  root().toggleAttribute('data-edges', whole && insets !== null)
  const row = whole ? (insets?.row ?? null) : null
  // (Beside the buttons the stylesheet says where the row is.)
  set('--status-top', row && !controls ? row.top : null)
  set('--status-h', row && !controls ? row.height : null)
  set('--status-right', row && row.right)
  const shared = root().hasAttribute('data-status-row')
  root().toggleAttribute('data-status-row', row !== null || controls !== null)
  set('--controls-top', controls && controls.top)
  set('--controls-h', controls && controls.height)
  setShellControls(controls)
  const corner = whole ? (insets?.corner ?? 0) : 0
  set('--corner', corner || null)
  root().toggleAttribute('data-corner', corner > 0)
  // (Every scroll says so by itself. To ask here, after all that was written, has the whole page laid out for the answer: the
  // insets come with each keyboard.)
  if (shared !== root().hasAttribute('data-status-row')) scrolled()
  place(insets?.bar ?? 'bottom')
  pad(
    insets && whole
      ? { top: insets.top + GAP, right: insets.right + GAP, bottom: insets.bottom + GAP, left: insets.left + GAP }
      : undefined,
  )
  moved?.()
}

// ---- the room for a shell's bar ----

// The shell draws the bar, and says how much of the page it covers only once it was told of a page that has one again. Till
// then that page was shorter than the one that was left: put back at its end (lib/navPlaces) it stood too high, and moved
// in sight as the insets came. So the page has at once the room it had when the bar went, and what the shell says next
// counts. One that says nothing within this time leaves what it said last.
const ROOM_MS = 1000
let shares = false
// What the shell said last.
let word: Insets | null = null
let roomy = false
let had: { width: number; height: number; bottom: number } | null = null
let assumed: ReturnType<typeof setTimeout> | undefined

function hear(insets: Insets) {
  clearTimeout(assumed)
  assumed = undefined
  word = insets
  take(insets, shares)
}
const sayAgain = () => word && hear(word)

/** Whether the page on the screen keeps the height of a shell's bar free. Said before it is put where it was. */
export function keepBarRoom(on: boolean) {
  if (on === roomy) return
  roomy = on
  const { innerWidth, innerHeight } = window
  if (!on) {
    if (assumed !== undefined) sayAgain()
    else if (word && word.bar !== 'side' && word.bottom > 0)
      had = { width: innerWidth, height: innerHeight, bottom: word.bottom }
    return
  }
  if (!word || word.bar === 'side' || !had || had.bottom <= word.bottom) return
  // In a window of another shape the bar may be another one, and under a keyboard there is none.
  if (had.width !== innerWidth || had.height !== innerHeight || (keyboardTold() ?? covered) > 0) return
  take({ ...word, bottom: had.bottom }, shares)
  assumed = setTimeout(sayAgain, ROOM_MS)
}

// The top bar has its line only over a page that is scrolled, where it shares its row with the status.
// (A page that scrolls in a box of its own, editor/ownScroll, says so by a scroll of the window's.)
function scrolled() {
  const under = () =>
    window.scrollY > 0 || (document.querySelector('[data-own-scroll] [data-keyboard-scroller]')?.scrollTop ?? 0) > 0
  root().toggleAttribute('data-scrolled', root().hasAttribute('data-status-row') && under())
}

// ---- the keyboard ----

// A bar of the browser is far less than this; a keyboard is far more.
const KEYBOARD_MIN = 120
// What covers the bottom of the page by the shell's word (null: it has none).
let told: number | null = null
let covered = 0
// How many dialogs, sheets and the like lie over the page.
let layers = 0

// How the keyboard moves, for what goes with it by the stylesheet (bars.css): set before anything hears of it that would be
// laid out anew, or the movement would begin with the times of the one before.
function moves() {
  const { at, ms, ease } = keyboardMove()
  const { style } = root()
  if (!Number.isFinite(at)) return
  style.setProperty('--keyboard-ms', `${ms}ms`)
  style.setProperty('--keyboard-ease', ease)
  style.setProperty('--keyboard-delay', `${Math.round(at - performance.now())}ms`)
}

function look() {
  const vv = window.visualViewport
  // What is fixed to the window goes down with its bottom when a browser hides its own bar; <html> alone does not.
  const page = Math.max(root().clientHeight, window.innerHeight)
  // The scale takes out a zoom with two fingers.
  const hidden = told ?? keyboardTold() ?? (vv ? page - vv.height * vv.scale : 0)
  const now = hidden > KEYBOARD_MIN ? Math.round(hidden) : 0
  // (Asked before anything is written.)
  const zoomed = zoomedIn()
  const changed = now !== covered
  covered = now
  if (changed) moves()
  root().toggleAttribute('data-keyboard', now > 0)
  set('--keyboard', now || null)
  set('--view-h', now ? Math.round(page - hidden) : null)
  if (!zoomed) push()
  if (!changed) return
  if (!now) settle()
  clearTimeout(settling)
  if (owed && !now) settling = setTimeout(hold, BAR_BACK_MS)
  keepFieldInView()
}

// How far the browser has pushed the view up to show a field. What is fixed to the window goes up with the page, so what
// lies over it is put back into view. Each change is worked out for the whole page, so only while there is such a thing.
const zoomedIn = () => (window.visualViewport?.scale ?? 1) > 1.01
function pushed() {
  if (!zoomedIn()) push()
}
function push() {
  const vv = window.visualViewport
  const top = vv && covered > 0 && layers > 0 ? Math.round(vv.offsetTop) : 0
  set('--view-top', top || null)
}

// The room between the field and the edge of what scrolls it.
export const FIELD_GAP = 12

// A page around the app that was scrolled for its field goes back to its top with the keyboard, or it would be left cut off.
let lifted: Element | null = null
function settle() {
  lifted?.scrollTo?.({ top: 0, behavior: motionOk() ? 'smooth' : 'auto' })
  lifted = null
}

// Scrolls what is around the field inside its dialog, or on the pages around the app, never the document.
function showField(field: Element) {
  const layer = field.closest('[data-layer], [data-slot="auth-shell"]')
  if (!layer) return
  for (let box = field.parentElement; box && layer.contains(box); box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue
    const r = field.getBoundingClientRect()
    // With the list it opens (lib/listRoom).
    // Around the app with the button it is for, where there is room for both.
    const button = layer.matches('[data-slot="auth-shell"]') && field.closest('form')?.querySelector('[type="submit"]')
    const more = button ? button.getBoundingClientRect().bottom - r.bottom : 0
    const under = r.height + more + 2 * FIELD_GAP <= box.clientHeight ? Math.max(0, more) : 0
    const below = Math.max(under, listRoomOf(field))
    const at = { top: r.top, bottom: r.bottom + below, height: r.height + below }
    // (Under a head that sticks to the top nothing is seen: ui/layerHead says how far it reaches.)
    const head = parseFloat(getComputedStyle(box).scrollPaddingTop) || 0
    const top = box.getBoundingClientRect().top + box.clientTop + head
    // (Nor at an end that fades: ui/scroll-fade.)
    const foot = parseFloat(getComputedStyle(box).scrollPaddingBottom) || 0
    const room = box.clientHeight - head - foot
    const bottom = top + room
    const tall = at.height + 2 * FIELD_GAP > room
    // One taller than its room, and filling it, is in view.
    if (tall && at.top <= top && at.bottom >= bottom) continue
    if (tall || at.top < top + FIELD_GAP) box.scrollTop += at.top - top - FIELD_GAP
    else if (at.bottom > bottom - FIELD_GAP) box.scrollTop += at.bottom - bottom + FIELD_GAP
    if (box === layer && layer.matches('[data-slot="auth-shell"]') && box.scrollTop > 0) lifted = box
  }
}

// A sheet takes this long to make room (edges.css), and the field stays in view all the while.
const MAKES_ROOM_MS = 300
let following = 0
function keepFieldInView() {
  cancelAnimationFrame(following)
  if (!covered) return
  const until = performance.now() + MAKES_ROOM_MS
  const step = () => {
    const field = document.activeElement
    if (field && field !== document.body) showField(field)
    if (performance.now() < until) following = requestAnimationFrame(step)
  }
  step()
}
// A finger that scrolls is not pulled back.
const letGo = () => {
  cancelAnimationFrame(following)
  lifted = null
}

const focused = (e: FocusEvent) => {
  if (covered && e.target instanceof Element) showField(e.target)
}

// ---- what lies over the page ----

// The keyboard takes the bar at the bottom away, and with it the room the page keeps for it. A page scrolled to its end
// would jump behind a dialog, so the room is held as it was when the dialog came.
let width = 0
// Turned with the keyboard up there is no room to hold: it is held once the keyboard has gone, the bar is back and the
// shell has said its insets.
const BAR_BACK_MS = 600
let owed = false
let settling: ReturnType<typeof setTimeout> | undefined
function hold() {
  release()
  width = window.innerWidth
  const room = getComputedStyle(root()).getPropertyValue('--bottom-inset').trim()
  if (room) root().style.setProperty('--bottom-inset', room)
}
function release() {
  clearTimeout(settling)
  owed = false
  root().style.removeProperty('--bottom-inset')
}

function resized() {
  look()
  if (layers === 0 || window.innerWidth === width) return
  // Turned: the page is another one.
  release()
  width = window.innerWidth
  requestAnimationFrame(() => {
    if (layers === 0) return
    if (covered) owed = true
    else hold()
  })
}

// For the backdrop of everything that lies over the page.
export function useLayerEdges() {
  useLayoutEffect(() => {
    if (++layers === 1) hold()
    pushed()
    return () => {
      if (--layers === 0) release()
      pushed()
    }
  }, [])
}

// Before the first render. Returns how to take it down again.
export function installWindowEdges(): () => void {
  const vv = window.visualViewport
  const whole = (shares = sharesStatusBar())
  const undo = [
    onInsets(hear),
    onKeyboardFrame((bottom) => {
      told = bottom
      look()
    }),
    // (Before the listener below: it is up to date first.)
    onKeyboardMove(look),
  ]
  if (whole) shareStatusBar()
  // The keyboard may be up already.
  look()
  vv?.addEventListener('resize', look)
  vv?.addEventListener('scroll', pushed)
  window.addEventListener('resize', resized)
  window.addEventListener('scroll', scrolled, { passive: true })
  document.addEventListener('focusin', focused)
  window.addEventListener('touchmove', letGo, { passive: true })
  window.addEventListener('wheel', letGo, { passive: true })
  return () => {
    undo.forEach((f) => f?.())
    vv?.removeEventListener('resize', look)
    vv?.removeEventListener('scroll', pushed)
    window.removeEventListener('resize', resized)
    window.removeEventListener('scroll', scrolled)
    document.removeEventListener('focusin', focused)
    window.removeEventListener('touchmove', letGo)
    window.removeEventListener('wheel', letGo)
    letGo()
    clearTimeout(assumed)
    assumed = undefined
    word = had = null
    roomy = false
    take(null, false)
    told = null
    covered = 0
    for (const name of ['--keyboard', '--view-h', '--view-top', '--keyboard-ms', '--keyboard-ease', '--keyboard-delay'])
      set(name, null)
    root().removeAttribute('data-keyboard')
    release()
  }
}
