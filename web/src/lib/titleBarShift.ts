// The system's buttons at the left come and go with full screen, and what stands beside them is drawn somewhere else.
// It moves there: from where it stood to where it stands, with the app's own motion (docs/design/apps.md §7.5).
import { flushSync } from 'react-dom'
import { EASE, flow, MS } from './motion'

// The height of the row the controls are in.
const TOP_ROW = 55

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

// The motions of the last change, which one that comes before they are over takes the place of.
let running: Animation[] = []

// `change` draws the page without or with the room. `width`: what the buttons took when they were last there: the
// stylesheet may know that they are gone before the script does.
export function shiftRows(change: () => void, width: number) {
  const { style } = document.documentElement
  if (width > 0) style.setProperty('--wco-x', `${width}px`)
  const before = places()
  running.forEach((a) => a.cancel())
  style.removeProperty('--wco-x')
  flushSync(change)
  const back = document.documentElement.hasAttribute('data-titlebar-start')
  const started: Animation[] = []
  for (const [key, { el, x, y }] of places()) {
    const was = before.get(key)
    if (!was || (Math.abs(was.x - x) < 0.5 && Math.abs(was.y - y) < 0.5)) continue
    // What stood where the controls are now would come out from under them.
    const under = back && was.x < width && was.y < TOP_ROW
    const from = under ? { opacity: 0 } : { translate: `${was.x - x}px ${was.y - y}px` }
    const motion = flow(el, from, { ms: MS.base, ease: EASE.move })
    motion.pause()
    started.push(motion)
  }
  running = started
  // The system holds the page's clock while it takes the window to or from full screen: a motion that began now would be
  // over at the next picture. So things wait where they stood until the page is drawn again.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (running === started) started.forEach((a) => a.play())
    }),
  )
}
