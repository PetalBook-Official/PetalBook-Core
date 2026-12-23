// The notices on screen that say PetalBook cannot be reached (components/common, ErrorState): while one is in view,
// the label at the bottom of the window (components/ConnectionLabel) does not say it again.

import { connection } from '@/api/exchange'
import { connectionLabel } from './connectionWatch'

const inView = new Set<Element>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())
// The last one went as the connection came back: the label, which follows more slowly, stays silent until it has.
let after = false
// The last one has just gone while still away: the next page's may be on its way.
let between: ReturnType<typeof setTimeout> | undefined
const BETWEEN_MS = 400

connection.subscribe(() => {
  if (connection.state() === 'away') after = false
})

function set(el: Element, visible: boolean) {
  if (visible === inView.has(el)) return
  clearTimeout(between)
  between = undefined
  if (visible) inView.add(el)
  else {
    inView.delete(el)
    if (inView.size === 0) {
      after = connection.state() !== 'away'
      if (!after)
        between = setTimeout(() => {
          between = undefined
          tell()
        }, BETWEEN_MS)
    }
  }
  tell()
}

export const awayNotice = {
  // A notice that is in the page; it counts while some of it can be seen (without IntersectionObserver, while it is
  // there). Returns how to take it away again.
  watch(el: Element): () => void {
    if (typeof IntersectionObserver === 'undefined') {
      set(el, true)
      return () => set(el, false)
    }
    const seen = new IntersectionObserver((entries) => set(el, entries.at(-1)!.isIntersecting))
    seen.observe(el)
    return () => {
      seen.disconnect()
      set(el, false)
    }
  },
  // Whether the label has nothing to add about being away.
  said: () => inView.size > 0 || between !== undefined || (after && connectionLabel.get() === 'away'),
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    const off = connectionLabel.subscribe(fn)
    return () => {
      listeners.delete(fn)
      off()
    }
  },
}
