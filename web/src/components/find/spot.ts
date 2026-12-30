// Brings the place a hit names into view once its page is there, however late, and marks it for a moment
// (motion.css, `data-spot`). Where the page is not left (the question about what is unsaved), nothing is found.

import type { Spot } from './types'

// How long the page may take to be there, how long the place is marked, and how long the mark takes to go.
const WAIT_MS = 15_000
export const SPOT_MS = 1600
const GONE_MS = 300

// The pages the places are looked for on: not the copy of one that leaves, nor one under another.
const ROOTS = '[data-slot="settings-page"]:not([inert]) [data-slot="settings-scroll"], [data-slot="admin-page-content"]'
// Where a text names a part of a page, the likeliest first.
const NAMES = [
  'h3',
  'h4',
  'h2',
  '[data-slot="settings-title"] > :first-child',
  'section[aria-label]',
  'legend',
  'dt',
  'label',
  '[data-slot="segmented"] [role="radio"]',
  'button',
  'span',
  'p',
]

const said = (el: Element) =>
  (el.matches('section') ? (el.getAttribute('aria-label') ?? '') : (el.textContent ?? '')).replace(/\*$/, '').trim()

export function locate(spot: Spot): HTMLElement | null {
  const roots = [...document.querySelectorAll<HTMLElement>(ROOTS)].filter((r) => !r.closest('[data-motion-ghost]'))
  if (spot.selector) {
    for (const root of roots) {
      const found = root.querySelector<HTMLElement>(spot.selector)
      if (found) return found
    }
    return null
  }
  for (const names of NAMES)
    for (const root of roots)
      for (const el of root.querySelectorAll<HTMLElement>(names)) if (said(el) === spot.text) return whole(el)
  return null
}

// What is marked for the element that names it: its row, its section, or itself.
function whole(el: HTMLElement): HTMLElement {
  if (el.matches('section, button, [role="radio"]')) return el
  const row = el.closest<HTMLElement>('[data-slot="settings-row"], [data-slot="setting-row"]')
  if (row) return row
  if (el.matches('h2, h3, h4, legend')) return el.closest<HTMLElement>('section, fieldset') ?? el
  return el
}

let stop: (() => void) | null = null

export function showSpot(spot: Spot, path: string) {
  stop?.()
  const pathname = path.split('?')[0]!
  let marked: HTMLElement | null = null
  const timers: number[] = []
  const watch = new MutationObserver(() => look())
  // Until its lists have loaded the page is short and the place moves: it is shown again as the page grows, until the
  // person does something of their own.
  const grown = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => show())
  const show = () =>
    marked?.scrollIntoView?.({ block: marked.offsetHeight > window.innerHeight / 2 ? 'start' : 'center' })
  const settle = () => {
    watch.disconnect()
    grown?.disconnect()
  }
  const look = () => {
    if (marked?.isConnected || !window.location.pathname.endsWith(pathname)) return
    const found = locate(spot)
    if (!found) return
    marked = found
    found.dataset.spot = 'on'
    show()
    if (found.parentElement) grown?.observe(found.parentElement)
    const root = found.closest(ROOTS)
    for (const c of root ? [root, ...root.children] : []) grown?.observe(c)
    timers.push(
      window.setTimeout(() => {
        found.dataset.spot = 'off'
        settle()
        timers.push(window.setTimeout(() => delete found.dataset.spot, GONE_MS))
      }, SPOT_MS),
    )
  }
  const moved = () => marked && grown?.disconnect()
  const own = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
  for (const e of own) document.addEventListener(e, moved, { capture: true, passive: true })
  timers.push(window.setTimeout(() => stop?.(), WAIT_MS))
  stop = () => {
    settle()
    timers.forEach(window.clearTimeout)
    for (const e of own) document.removeEventListener(e, moved, true)
    if (marked) delete marked.dataset.spot
    stop = null
  }
  watch.observe(document.body, { childList: true, subtree: true })
  // (Not in the same turn: the page that is left is still there.)
  timers.push(window.setTimeout(look))
}
