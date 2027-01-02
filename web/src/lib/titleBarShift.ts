// The system's buttons at the left come and go with full screen, and what stands beside them is drawn somewhere else.
// It moves there: from where it stood to where it stands, with the app's own motion (docs/design/apps.md §7.5).
import { flushSync } from 'react-dom'
import { EASE, flow, MS } from './motion'

// The height of the row the controls are in, as the stylesheet has it (--top-row), less its bottom line: that runs on
// under the controls.
export const rowHeight = () =>
  (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-row')) || 3.5) * 16 - 1

// What the change moves: the controls of the rows at the top, and what hangs below them in the sidebar.
const moving = (): Element[] => [
  ...document.querySelectorAll(
    '[data-titlebar-row] :is(button, a, [data-slot="bar-title"]), [data-slot="switcher"], [data-slot="switcher-logo"]',
  ),
  ...[...document.querySelectorAll('[data-slot="sidebar-header"] > *, [data-slot="sidebar-content"]')].filter(
    (el) => !el.matches('[data-titlebar-row]') && !el.querySelector('[data-slot="switcher"]'),
  ),
]

// A button may be drawn anew in another row: it is known by what it is called.
function places(): Map<string, { el: Element; x: number; y: number }> {
  const found = new Map<string, { el: Element; x: number; y: number }>()
  for (const el of moving()) {
    const { x, y, width } = el.getBoundingClientRect()
    const slot = el.getAttribute('data-slot')
    const key = slot?.startsWith('switcher') ? slot : (el.getAttribute('aria-label') ?? slot ?? el.textContent ?? '')
    if (width > 0 && !found.has(key)) found.set(key, { el, x, y })
  }
  return found
}

// The most one picture counts for. The system holds the page while it takes the window to or from full screen, for half a
// second and at any moment of it, while the clock goes on: by the clock a motion would be over at the next picture.
const STEP_MS = 34

// Counts `ms` by the pictures that are drawn: tells `step` the time at each, and `done` at the end. Returns how to stop.
export function whileDrawn(ms: number, done: () => void, step?: (time: number) => void): () => void {
  let time = 0
  let last: number | null = null
  let frame = requestAnimationFrame(function next(now) {
    if (last !== null) time += Math.min(Math.max(0, now - last), STEP_MS)
    last = now
    if (time >= ms) return done()
    step?.(time)
    frame = requestAnimationFrame(next)
  })
  return () => cancelAnimationFrame(frame)
}

// The motions of the last change, which one that comes before they are over takes the place of.
let running: Animation[] = []
let stop = () => {}

// `change` draws the page without or with the room. `width`: what the buttons took when they were last there: the
// stylesheet may know that they are gone before the script does.
export function shiftRows(change: () => void, width: number) {
  const { style } = document.documentElement
  if (width > 0) style.setProperty('--held-l', `${width}px`)
  const before = places()
  stop()
  running.forEach((a) => a.cancel())
  flushSync(change)
  const back = document.documentElement.hasAttribute('data-titlebar-start')
  const started: Animation[] = []
  const row = rowHeight()
  for (const [key, { el, x, y }] of places()) {
    const was = before.get(key)
    if (!was || (Math.abs(was.x - x) < 0.5 && Math.abs(was.y - y) < 0.5)) continue
    // What stood where the controls are now would come out from under them.
    const under = back && was.x < width && was.y < row
    const from = under ? { opacity: 0 } : { translate: `${was.x - x}px ${was.y - y}px` }
    const motion = flow(el, from, { ms: MS.base, ease: EASE.move })
    motion.pause()
    started.push(motion)
  }
  running = started
  stop = whileDrawn(
    MS.base,
    () => started.forEach((a) => a.finish()),
    (time) => started.forEach((a) => (a.currentTime = time)),
  )
}
