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

// How far the ground reaches out from what is marked (motion.css): the same on every side, less where the window's or
// the sheet's edge, a frame or a neighbor stands closer, and never up to it. A row between lines reaches sideways only,
// so what is above and below it does not count.
const REACH = 12
const REACH_NARROW = 8
const CLEAR = 2

export function reachOf(el: HTMLElement): number {
  const at = el.getBoundingClientRect()
  const lined = !!el.parentElement?.classList.contains('divide-y')
  let reach = window.innerWidth < 768 ? REACH_NARROW : REACH
  const within = (room: number) => (reach = Math.max(0, Math.min(reach, room - CLEAR)))
  within(at.left)
  within((document.documentElement.clientWidth || window.innerWidth) - at.right)
  for (let node: HTMLElement = el; node.parentElement; node = node.parentElement) {
    for (const other of node.parentElement.children) {
      if (other === node) continue
      const r = other.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const beside = Math.max(r.left - at.right, at.left - r.right)
      const apart = Math.max(beside, r.top - at.bottom, at.top - r.bottom)
      // (What lies over it, a bar held above the page, is no neighbor.)
      if (apart >= 0 && (!lined || beside >= 0)) within(apart)
    }
    const box = node.parentElement
    const style = getComputedStyle(box)
    const framed = parseFloat(style.borderLeftWidth) > 0
    if (framed || /auto|scroll|hidden|clip/.test(style.overflowX)) {
      const edge = box.getBoundingClientRect()
      if (edge.width) {
        within(at.left - edge.left - (parseFloat(style.borderLeftWidth) || 0))
        within(edge.right - at.right - (parseFloat(style.borderRightWidth) || 0))
      }
    }
    if (box === document.body) break
  }
  return reach
}

// A setting's line that is found is opened: its control and its explanation are under it.
function unfold(el: HTMLElement) {
  el.closest('[data-slot="setting-row"]')
    ?.querySelector<HTMLElement>(':scope > [data-slot="setting-line"] [data-slot="open-row"][aria-expanded="false"]')
    ?.click()
  // A row that keeps its control behind a press.
  el.querySelector<HTMLElement>('[data-spot-opens][aria-expanded="false"]')?.click()
}

// Marks it: the ground comes in from nothing.
export function mark(el: HTMLElement) {
  // (The ground is measured from inside the element's own border.)
  const border = parseFloat(getComputedStyle(el).borderLeftWidth) || 0
  el.style.setProperty('--spot-reach', `${reachOf(el) + border}px`)
  el.dataset.spot = 'off'
  void el.offsetWidth
  el.dataset.spot = 'on'
}

function unmark(el: HTMLElement) {
  delete el.dataset.spot
  el.style.removeProperty('--spot-reach')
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
    unfold(found)
    show()
    mark(found)
    if (found.parentElement) grown?.observe(found.parentElement)
    const root = found.closest(ROOTS)
    for (const c of root ? [root, ...root.children] : []) grown?.observe(c)
    timers.push(
      window.setTimeout(() => {
        found.dataset.spot = 'off'
        settle()
        timers.push(window.setTimeout(() => unmark(found), GONE_MS))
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
    if (marked) unmark(marked)
    stop = null
  }
  watch.observe(document.body, { childList: true, subtree: true })
  // (Not in the same turn: the page that is left is still there.)
  timers.push(window.setTimeout(look))
}
