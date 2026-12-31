// The first row of the page moves to its new place as the system's window buttons come into it or go (windowEdges;
// apps.md §7.8): the whole of it is laid out anew at once, and what was on the screen runs there from where it stood. So a
// window that is being resized meanwhile is followed without a delay.
import { EASE, flow, MS, motionOk } from './motion'

// The rows, whose parts move each by itself (their grounds reach the window's edge before and after).
const ROWS =
  '.bar-strip, .window-banner, [data-slot="sidebar-head"], [data-slot="admin-brand"], [data-slot="reader"] > header, [data-layer-head]'
const FROM =
  '[data-slot="sidebar-inset"], [data-slot="sidebar-container"], [data-slot="reader"], .window-banner, [data-layer]'

// What moves in one piece: the parts of a row, and what has no row in it.
function pieces(el: Element): Element[] {
  if (getComputedStyle(el).display === 'contents' || el.matches(ROWS) || el.querySelector(ROWS))
    return [...el.children].flatMap((child) => (el.matches(ROWS) ? whole(child) : pieces(child)))
  return [el]
}
const whole = (el: Element): Element[] =>
  getComputedStyle(el).display === 'contents' ? [...el.children].flatMap(whole) : [el]

function places(): Map<Element, DOMRect> {
  const at = new Map<Element, DOMRect>()
  for (const from of document.querySelectorAll(FROM))
    for (const el of [...from.children].flatMap(from.matches(ROWS) ? whole : pieces)) {
      const rect = el.getBoundingClientRect()
      if (rect.width && rect.height) at.set(el, rect)
    }
  return at
}

// Called before the change; what it returns, after it.
export function moveRows(): () => void {
  if (!motionOk()) return () => {}
  const before = places()
  // Once the parts that change with it are drawn, and before anything is painted.
  return () =>
    void requestAnimationFrame(() => {
      const after = places()
      for (const [el, to] of after) {
        const from = before.get(el)
        if (![from, to].some((r) => r && r.bottom > 0 && r.top < window.innerHeight)) continue
        const [x, y] = from ? [from.left - to.left, from.top - to.top] : [0, 0]
        // (`add`: over a place of its own that it may have by a transform.)
        if (x || y)
          el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'translate(0, 0)' }], {
            duration: MS.base,
            easing: EASE.move,
            composite: 'add',
          })
        else if (!from) flow(el, { opacity: 0 }, { ease: 'ease-out' })
      }
    })
}
