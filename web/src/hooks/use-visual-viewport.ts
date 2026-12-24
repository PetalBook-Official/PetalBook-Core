import { useSyncExternalStore } from 'react'
import { KEYBOARD_REST_MS, keyboardMove, keyboardTold, onKeyboardMove } from '@/lib/keyboardMove'

// Whether the on-screen keyboard is up, told by the part of the page that is in view: a phone's keyboard shrinks the
// visual viewport and leaves the layout viewport as it was, so the difference is the keyboard. A shell that says when the
// keyboard begins to move (lib/keyboardMove) is believed before that.
//
// It is one state that changes once, not a reading of the viewport at each of its events:
// - it is on with the first event that shows a keyboard (what needs it, the bar above it, waits for nothing);
// - it is off when no keyboard has been seen for a while. While a phone is turned its keyboard is away for a moment
//   and comes back with another height; the page keeps the layout it is edited in through that.
// Being a state it also cannot answer itself: the page laid out for the keyboard may measure differently.
//
// What asks is drawn again only when the answer changes. Nothing is placed by the viewport: while the keyboard is up
// the page is laid out inside it (editor/keyboardShell.ts).

// A bar or a toolbar of the browser is far less than this; a keyboard is far more.
const KEYBOARD_MIN = 120
// How long no keyboard is seen before it is gone, and how long when the phone was turned meanwhile.
export const KEYBOARD_GONE_MS = 400
export const KEYBOARD_TURN_MS = 1000

// What the keyboard of a phone held sideways leaves is about 200 px; upright, and on a tablet, it is well over 300.
const LOW_MAX = 300

const viewport = () => (typeof window === 'undefined' ? null : window.visualViewport)

// The height in view, whatever the zoom.
const inView = (vv: VisualViewport) => {
  const told = keyboardTold()
  return told === null ? vv.height * vv.scale : document.documentElement.clientHeight - told
}

export function keyboardSeen(): boolean {
  const vv = viewport()
  if (!vv) return false
  // The page without a keyboard is as high as the root element. `innerHeight` does not tell it: iOS shrinks it with the
  // keyboard, and Chrome on a touch screen makes it larger while something is wider than the screen, as a page being
  // opened is for a moment. The scale takes out a zoom with two fingers, with the keyboard up or without.
  return inView(vv) < document.documentElement.clientHeight - KEYBOARD_MIN
}

const lowSeen = () => {
  const vv = viewport()
  return keyboardSeen() && inView(vv!) < LOW_MAX
}

const listeners = new Set<() => void>()
let unhear = () => {}
let open = false
let low = false
let turned = false
let width = 0
let gone: ReturnType<typeof setTimeout> | undefined

function set(next: boolean) {
  clearTimeout(gone)
  gone = undefined
  turned = false
  const nowLow = next && lowSeen()
  if (next === open && nowLow === low) return
  open = next
  low = nowLow
  listeners.forEach((f) => f())
}

function look() {
  const now = viewport()?.width ?? 0
  if (keyboardSeen()) {
    width = now
    set(true)
  } else if (open) {
    turned ||= now !== width
    clearTimeout(gone)
    // (Never before it is down: the page is laid out for it until then.)
    const { at, ms } = keyboardMove()
    const down = at + ms + KEYBOARD_REST_MS + 20 - performance.now()
    gone = setTimeout(() => set(false), Math.max(down, turned ? KEYBOARD_TURN_MS : KEYBOARD_GONE_MS))
  }
}

function subscribe(onChange: () => void) {
  if (listeners.size === 0) {
    const vv = viewport()
    unhear = onKeyboardMove(look)
    open = keyboardSeen()
    low = lowSeen()
    width = vv?.width ?? 0
    vv?.addEventListener('resize', look)
    vv?.addEventListener('scroll', look)
    window.addEventListener('resize', look)
  }
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
    if (listeners.size > 0) return
    unhear()
    const vv = viewport()
    vv?.removeEventListener('resize', look)
    vv?.removeEventListener('scroll', look)
    window.removeEventListener('resize', look)
    set(false)
  }
}

// Where there is no visual viewport (a test, an old browser) there is no keyboard to make room for.
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (listeners.size > 0 ? open : keyboardSeen()),
    () => false,
  )
}

// Whether the keyboard leaves very little height, as it does on a phone held sideways.
export function useLowView(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (listeners.size > 0 ? low : lowSeen()),
    () => false,
  )
}

function subscribeWindow(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

// Whether the window is `min` px tall or more without the keyboard: the root element's height, which a keyboard over
// the page leaves as it was. Read as it is, with nothing remembered, so a window that is split or folded is what it is.
export function useWindowTall(min: number): boolean {
  return useSyncExternalStore(
    subscribeWindow,
    () => document.documentElement.clientHeight >= min,
    () => true,
  )
}
