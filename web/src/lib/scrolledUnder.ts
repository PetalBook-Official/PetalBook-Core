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
 * its list. Under it goes what a box around it scrolls, or the box right after it. Its class `pb-fade-under` (motion.css)
 * draws the rest. The page itself never goes under it: a menu that floats over a scrolled page has nothing under its
 * search field. Gives back what ends it.
 */
export function fadesUnder(head: HTMLElement): () => void {
  const look = () => {
    let under = (head.nextElementSibling?.scrollTop ?? 0) > 0
    for (let box = head.parentElement; box && box !== document.body && !under; box = box.parentElement) {
      under = box.scrollTop > 0
      if (box.hasAttribute('data-layer')) break
    }
    head.toggleAttribute('data-scrolled', under)
  }
  look()
  document.addEventListener('scroll', look, { capture: true, passive: true })
  return () => document.removeEventListener('scroll', look, { capture: true })
}

export function useFadeUnder() {
  const stop = useRef<(() => void) | undefined>(undefined)
  return useCallback((head: HTMLElement | null) => {
    stop.current?.()
    stop.current = head ? fadesUnder(head) : undefined
  }, [])
}
