import { createContext, useCallback, useContext, useRef } from 'react'
import { flow, motionOk, MS, typing } from '@/lib/motion'

// From the placeholder to what was waited for (docs/design/motion.md, "What was waited for"). A placeholder says that it
// is one (`usePlaceholder`; every shape of components/skeletons, every bar of ui/skeleton and `<Arrive>` do), and when it
// leaves the page, what stands in its place fades in. The content is not wrapped, not told and not made anew: it is
// found where the placeholder was, once React has put it there. So a page that has its answer from the start, and one
// that reads it again, play nothing, and it does not matter which component drew the one and which the other.

// How long a placeholder waits before it shows (motion.css, --pb-late): a quick answer never shows it.
export const LATE_MS = 150
// More than fits a screen: what is further down is simply there.
const MOST = 80

// Inside a placeholder nothing is one of its own.
export const Waiting = createContext(false)

// When the wait began that each placeholder in the page stands for.
const since = new WeakMap<Element, number>()

// The placeholders that left in this commit, each with its way up to the page, and what stood in every element on
// those ways before.
let left: Element[][] = []
let stood = new Map<Element, Set<Element>>()

// What Suspense keeps in the page for later is not there yet.
const drawn = (el: Element) => (el as HTMLElement).style?.display !== 'none'

function leave(gone: Element) {
  if (left.length === 0) queueMicrotask(land)
  const way = [gone]
  for (let el = gone.parentElement; el; el = el.parentElement) {
    if (!stood.has(el)) stood.set(el, new Set([...el.children].filter(drawn)))
    way.push(el)
  }
  left.push(way)
}

// The commit is done, and nothing is painted yet.
function land() {
  const [ways, before] = [left, stood]
  left = []
  stood = new Map()
  const places = new Map<Element, number>()
  for (const way of ways) {
    // The first that is still in the page is where it was. (The placeholder itself: it was only looked at again.)
    const at = way.findIndex((el) => el.isConnected)
    if (at < 1) continue
    places.set(way[at], Math.min(places.get(way[at]) ?? Infinity, since.get(way[0]) ?? Infinity))
  }
  for (const [place, began] of places)
    arrive(
      [...place.children].filter((el) => drawn(el) && !before.get(place)!.has(el)),
      began,
      !typing(),
    )
}

// Fades in what has just been put in the page. What stands from one page to the next does not take part
// (`data-stands`: "all" of it, or the "frame" alone and not what is in it), and another placeholder does not start
// over: it goes on with the wait that began at `began`.
export function arrive(els: Element[], began?: number, moving = true) {
  const moves = moving && motionOk()
  const parts: Element[] = []
  const look = (el: Element) => {
    if (since.has(el)) {
      if (began === undefined || began >= since.get(el)!) return
      since.set(el, began)
      ;(el as HTMLElement).style.setProperty('--pb-late', `${Math.round(began + LATE_MS - performance.now())}ms`)
      return
    }
    const stands = el.getAttribute('data-stands')
    if (stands === 'all' || el.hasAttribute('data-motion-ghost')) return
    if (stands === 'frame' || el.querySelector('[data-placeholder], [data-stands]'))
      for (const c of el.children) look(c)
    else if (moves && getComputedStyle(el).display === 'contents') for (const c of el.children) look(c)
    else parts.push(el)
  }
  els.forEach(look)
  if (moves) for (const el of parts.slice(0, MOST)) flow(el, { opacity: 0 }, { ms: MS.base, ease: 'ease-out' })
}

// For the outermost element of a placeholder: spread on it, it shows late and hands over to what comes.
export function usePlaceholder(): { ref?: (node: HTMLElement | null) => void; 'data-placeholder'?: '' } {
  const inside = useContext(Waiting)
  const held = useRef<HTMLElement | null>(null)
  const ref = useCallback((node: HTMLElement | null) => {
    if (node) {
      held.current = node
      if (!since.has(node)) since.set(node, performance.now())
      return
    }
    const gone = held.current
    held.current = null
    if (gone) leave(gone)
  }, [])
  return inside ? {} : { ref, 'data-placeholder': '' }
}
