import { useLayoutEffect, useRef, type RefObject } from 'react'

// Whether something of the page has gone under a bar at its top: the bar says so in `data-scrolled`, and on a touch
// screen what is under it fades into its ground (bars.css). Written straight to the element, and only when it changes:
// nothing is drawn again while a page scrolls.

// What scrolls under the bar besides the window: an element that does so by itself, or null where nothing goes under the
// bar at all (another bar stands there).
export type Under = (bar: HTMLElement) => { box?: Element | null; window: boolean } | null

export const underWindow: Under = () => ({ window: true })

export function useScrolledUnder(bar: RefObject<HTMLElement | null>, under: Under) {
  const latest = useRef(under)
  const look = useRef(() => {
    const el = bar.current
    if (!el) return
    const what = latest.current(el)
    el.toggleAttribute(
      'data-scrolled',
      !!what && ((what.window && window.scrollY > 0) || (what.box?.scrollTop ?? 0) > 0),
    )
  })
  // What is under it may be another thing each time the bar is drawn (the source text, the history).
  useLayoutEffect(() => {
    latest.current = under
    look.current()
  })
  useLayoutEffect(() => {
    const seen = look.current
    // A scroll does not bubble, but it can be heard on its way down.
    document.addEventListener('scroll', seen, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', seen, { capture: true })
  }, [])
}
