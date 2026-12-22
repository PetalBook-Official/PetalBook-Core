import { useSyncExternalStore } from 'react'
import { onKeyboardFrame } from '@/lib/shell'

// Whether the on-screen keyboard is up, told by the part of the page that is in view: a phone's keyboard shrinks the
// visual viewport and leaves the layout viewport as it was, so the difference is the keyboard. In an app that makes the
// web view itself shorter there is no difference, and its shell tells (`keyboard.frame`, docs/design/apps.md §7.2).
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

const viewport = () => (typeof window === 'undefined' ? null : window.visualViewport)

// What the shell said last. Nothing where it says nothing: the viewport alone tells.
let told = 0

function keyboardSeen(): boolean {
  if (told > KEYBOARD_MIN) return true
  const vv = viewport()
  if (!vv) return false
  // The page without a keyboard is as high as the root element. `innerHeight` does not tell it: iOS shrinks it with the
  // keyboard, and Chrome on a touch screen makes it larger while something is wider than the screen, as a page being
  // opened is for a moment. The scale takes out a zoom with two fingers, with the keyboard up or without.
  return vv.height * vv.scale < document.documentElement.clientHeight - KEYBOARD_MIN
}

const listeners = new Set<() => void>()
let open = false
let turned = false
let width = 0
let gone: ReturnType<typeof setTimeout> | undefined
let stopTelling: (() => void) | null = null

function set(next: boolean) {
  clearTimeout(gone)
  gone = undefined
  turned = false
  if (next === open) return
  open = next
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
    gone = setTimeout(() => set(false), turned ? KEYBOARD_TURN_MS : KEYBOARD_GONE_MS)
  }
}

function subscribe(onChange: () => void) {
  if (listeners.size === 0) {
    const vv = viewport()
    stopTelling = onKeyboardFrame((bottom) => {
      told = bottom
      look()
    })
    open = keyboardSeen()
    width = vv?.width ?? 0
    vv?.addEventListener('resize', look)
    vv?.addEventListener('scroll', look)
    window.addEventListener('resize', look)
  }
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
    if (listeners.size > 0) return
    const vv = viewport()
    vv?.removeEventListener('resize', look)
    vv?.removeEventListener('scroll', look)
    window.removeEventListener('resize', look)
    stopTelling?.()
    stopTelling = null
    told = 0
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
