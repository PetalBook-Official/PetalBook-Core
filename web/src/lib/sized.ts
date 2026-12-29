import { flushSync } from 'react-dom'

// Tells when one of `els` has another size, and draws what `run` changes in the frame that shows the new size. A state
// set in an observer is otherwise drawn one frame later: while a window is pulled smaller, everything that is fitted to
// its width would stand wrong for a frame at each step.
// (Not for what changes the size of `els` themselves: the browser would tell again and again.)
export function whenSized(els: Element | readonly Element[], run: (entries: ResizeObserverEntry[]) => void) {
  if (typeof ResizeObserver === 'undefined') return () => {}
  const watch = new ResizeObserver((entries) => flushSync(() => run(entries)))
  for (const el of Array.isArray(els) ? (els as readonly Element[]) : [els as Element]) watch.observe(el)
  return () => watch.disconnect()
}
