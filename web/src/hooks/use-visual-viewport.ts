import { useSyncExternalStore } from 'react'

// Whether the on-screen keyboard is up, told by the part of the page that is in view: a phone's keyboard shrinks the
// visual viewport and leaves the layout viewport as it was, so the difference is the keyboard.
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

function keyboardSeen(): boolean {
  const vv = viewport()
  if (!vv) return false
  // iOS shrinks `innerHeight` with the keyboard (to a little more than the visual viewport), and leaves the height of
  // the root element. Android's Chrome leaves both. The larger is the page without a keyboard.
  const full = Math.max(window.innerHeight, document.documentElement.clientHeight)
  // Zooming in with two fingers shrinks the visual viewport too, and is not a keyboard.
  return vv.scale <= 1.01 && vv.height < full - KEYBOARD_MIN
}

const listeners = new Set<() => void>()
let open = false
let turned = false
let width = 0
let gone: ReturnType<typeof setTimeout> | undefined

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
