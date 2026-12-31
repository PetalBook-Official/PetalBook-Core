import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

// Whether something of the page has gone under a bar at its top: the bar says so in `data-scrolled`, and on a touch
// screen what is under it fades into its ground (bars.css). Written straight to the element, and only when it changes:
// nothing is drawn again while a page scrolls.

// What scrolls under the bar besides the window: an element that does so by itself, or null where nothing goes under the
// bar at all (another bar stands there).
export type Under = (bar: HTMLElement) => { box?: Element | null; window: boolean } | null

export const underWindow: Under = () => ({ window: true })

export function useScrolledUnder(bar: RefObject<HTMLElement | null>, under: Under) {
  const latest = useRef(under)
  const was = useRef<{ window: boolean; box: Element | null } | null | undefined>(undefined)
  // `anew`: the bar was drawn, and nothing scrolled.
  const look = useRef((anew?: unknown) => {
    const el = bar.current
    if (!el) return
    const what = latest.current(el)
    const [before, box] = [was.current, what?.box ?? null]
    was.current = what && { window: what.window, box }
    // (The same as before: a scroll says so by itself. To ask has the whole page laid out for the answer, and the bar is
    // drawn anew as a keyboard comes.)
    if (anew === true && before !== undefined && before?.window === what?.window && (before?.box ?? null) === box)
      return
    el.toggleAttribute(
      'data-scrolled',
      !!what && ((what.window && window.scrollY > 0) || (what.box?.scrollTop ?? 0) > 0),
    )
  })
  // What is under it may be another thing each time the bar is drawn (the source text, the history).
  useLayoutEffect(() => {
    latest.current = under
    look.current(true)
  })
  useLayoutEffect(() => {
    const seen = look.current
    // A scroll does not bubble, but it can be heard on its way down.
    document.addEventListener('scroll', seen, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', seen, { capture: true })
  }, [])
}

/**
 * The same for a head that stays at the top of what scrolls and is not a bar: the title of a dialog, a search field over
 * its list. Under it goes what a box around it scrolls, or a box further down in the same layer. What stands between the
 * two (a search field, a line of help) stays: the fade begins where that box does, which the head says in `--fade-gap`.
 * Its class `pb-fade-under` (motion.css) draws the rest. The page itself never goes under it: a menu that floats over a
 * scrolled page has nothing under its search field. Gives back what ends it.
 */
export function fadesUnder(head: HTMLElement): () => void {
  const layer = head.closest('[data-layer]') ?? head.parentElement
  // Every box that was scrolled: one may be put away, or be back at its top, while another still is scrolled.
  const boxes = new Set<Element>()
  let watched: Element[] = []
  // (The page itself is behind a layer and beside a panel, and goes under neither.)
  const around = () => {
    // (A head that does not stay goes away with what is around it.)
    if (getComputedStyle(barOf(head)).position === 'relative') return false
    for (let el = head.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.scrollTop > 0) return true
      if (el.hasAttribute('data-layer')) break
    }
    return false
  }
  const show = () => {
    const over = around()
    let below: Element | null = null
    for (const box of boxes) {
      const shown = isShown(box)
      // (One that is put away says 0, and has its place again when it is back.)
      if (!box.isConnected || (shown && box.scrollTop === 0)) boxes.delete(box)
      // There is one fade: for the uppermost.
      else if (shown && (!below || topOf(box) < topOf(below))) below = box
    }
    if (over) below = null
    const bar = barOf(head)
    for (const el of new Set([head, bar])) {
      if (below && el === bar) {
        el.style.setProperty('--fade-gap', `${(topOf(below) - bottomOf(bar)) / scaleOf(bar)}px`)
      } else if (over || el !== bar || !head.hasAttribute('data-scrolled')) el.style.removeProperty('--fade-gap')
    }
    head.toggleAttribute('data-scrolled', over || below !== null)
    // What was scrolled may be taken or put away, and what stands over it may grow: no scroll says so.
    if (boxes.size > 0 && layer) gone?.observe(layer, { childList: true, subtree: true })
    else gone?.disconnect()
    const now = boxes.size > 0 ? [...new Set([head, ...(below ? between(head, below) : []), ...boxes])] : []
    if (now.length !== watched.length || now.some((el, i) => el !== watched[i])) {
      moved?.disconnect()
      now.forEach((el) => moved?.observe(el))
      watched = now
    }
  }
  const gone = typeof MutationObserver === 'function' ? new MutationObserver(show) : null
  const moved = typeof ResizeObserver === 'function' ? new ResizeObserver(show) : null
  const add = (target: Element | null) => {
    const box = target && layer ? scrolledBelow(head, layer, target) : null
    if (box) boxes.add(box)
  }
  const heard = (e: Event) => {
    if (e.target instanceof Element && layer?.contains(e.target)) add(e.target)
    show()
  }
  add(head.nextElementSibling)
  show()
  document.addEventListener('scroll', heard, { capture: true, passive: true })
  return () => {
    document.removeEventListener('scroll', heard, { capture: true })
    gone?.disconnect()
    moved?.disconnect()
  }
}

// In a low window the head of a dialog is no box, and its title stays in its place (edges.css).
const barOf = (head: HTMLElement) =>
  (head.offsetHeight === 0 && head.querySelector<HTMLElement>('[data-slot$="-title"]')) || head
const topOf = (el: Element) => el.getBoundingClientRect().top
// (A window grows a little as it opens. By its width: `offsetWidth` is a whole number, and the larger one is off by less.)
const scaleOf = (el: HTMLElement) => el.getBoundingClientRect().width / el.offsetWidth || 1
const isShown = (el: Element) =>
  typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true })

// What stands over the box, back to the head.
function between(head: Element, box: Element): Element[] {
  const found: Element[] = []
  for (let el: Element | null = box; el && !el.contains(head); el = el.parentElement)
    for (let by = el.previousElementSibling; by && !by.contains(head); by = by.previousElementSibling) found.push(by)
  return found
}

const px = (v: string) => parseFloat(v) || 0
// (The fade is placed from within the head's line, where it has one.)
const bottomOf = (head: HTMLElement) =>
  head.getBoundingClientRect().bottom - px(getComputedStyle(head).borderBottomWidth)

/** The class of a box whose start fades by itself (ui/scroll-fade): no head over it draws a second fade there. */
export const FADES_BOTH = 'pb-fades-both'

// The outermost box of the layer after the head that is scrolled, around what has just scrolled. Not one with an edge of
// its own (a text field, a list in a frame or on a ground of its own), where its text may end, and not a column beside another.
function scrolledBelow(head: HTMLElement, layer: Element, target: Element): Element | null {
  let found: Element | null = null
  for (let el: Element | null = target; el && el !== layer; el = el.parentElement) {
    if (!(head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || el.contains(head)) break
    // (The frame may be around it.)
    if (hasEdge(el)) found = null
    else if (el.scrollTop > 0) found = el
  }
  if (!found) return null
  const [a, b] = [barOf(head).getBoundingClientRect(), found.getBoundingClientRect()]
  return b.left - a.left <= BESIDE && a.right - b.right <= BESIDE ? found : null
}
function hasEdge(el: Element) {
  const { borderTopWidth, backgroundColor } = getComputedStyle(el)
  return (
    el.tagName === 'TEXTAREA' ||
    el.classList.contains(FADES_BOTH) ||
    px(borderTopWidth) > 0 ||
    !CLEAR.includes(backgroundColor)
  )
}
const CLEAR = ['', 'transparent', 'rgba(0, 0, 0, 0)']
// The padding of a layer at most: a box further in than this stands beside something.
const BESIDE = 32

export function useFadeUnder() {
  const stop = useRef<(() => void) | undefined>(undefined)
  return useCallback((head: HTMLElement | null) => {
    stop.current?.()
    stop.current = head ? fadesUnder(head) : undefined
  }, [])
}

/**
 * The same at the other end, for a foot that stays at the bottom of what scrolls (its class is `pb-fade-over`): it says in
 * `data-over` that there is more under it. Gives back what ends it.
 */
export function fadesOver(foot: HTMLElement): () => void {
  // The box around it: the layer, or a part of it that scrolls by itself.
  let around = foot.parentElement
  while (around && !around.hasAttribute('data-layer') && !/auto|scroll/.test(getComputedStyle(around).overflowY))
    around = around.parentElement
  if (!around) return () => {}
  const box = around
  const show = () => foot.toggleAttribute('data-over', box.scrollHeight - box.clientHeight - box.scrollTop > 1)
  box.addEventListener('scroll', show, { passive: true })
  // (What is in the box may grow, or be another step.)
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(show) : null
  const watch = () => {
    sized?.disconnect()
    sized?.observe(box)
    for (const el of new Set([...box.children, ...(foot.parentElement?.children ?? [])])) sized?.observe(el)
  }
  watch()
  if (!sized) show()
  const rows = typeof MutationObserver === 'function' ? new MutationObserver(watch) : null
  rows?.observe(foot.parentElement!, { childList: true })
  return () => {
    box.removeEventListener('scroll', show)
    sized?.disconnect()
    rows?.disconnect()
  }
}

export function useFadeOver() {
  const stop = useRef<(() => void) | undefined>(undefined)
  return useCallback((foot: HTMLElement | null) => {
    stop.current?.()
    stop.current = foot ? fadesOver(foot) : undefined
  }, [])
}
