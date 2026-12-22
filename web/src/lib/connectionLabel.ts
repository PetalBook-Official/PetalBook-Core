// What the person is told about the connection, which follows the state (lib/connection) more slowly: a label that comes
// and goes with every hiccup is worse than none.
//
//   - it appears after 2 seconds away, and goes after 3 seconds good
//   - away again within 2 minutes: it stays until 30 seconds passed without a failure, and says meanwhile, while
//     requests work, that the connection is unstable
//
// So a connection that comes and goes every 10 seconds shows: on, off, on, and then it stays.

import { clock } from './clock'
import type { Connection } from './connection'

export type Label = 'away' | 'unstable' | 'slow' | null

export const labelPace = { show: 2_000, hide: 3_000, relapse: 120_000, settled: 30_000 }

export function createLabel(c: Connection, now: () => number = clock.now) {
  const listeners = new Set<() => void>()
  let shown: 'away' | 'unstable' | null = null
  let label: Label = null
  // When it was last taken away, and whether the connection has gone again since.
  let gone = -Infinity
  let relapse = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = c.state()

  const tell = () => {
    const next: Label = shown ?? (c.slow() ? 'slow' : null)
    if (next === label) return
    label = next
    listeners.forEach((fn) => fn())
  }
  const later = (ms: number, fn: () => void) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      fn()
      tell()
    }, ms)
  }
  const hide = () => {
    shown = null
    relapse = false
    gone = now()
  }
  const goodNow = () => {
    if (!shown) return clearTimeout(timer)
    if (!relapse) return later(labelPace.hide, hide)
    later(labelPace.hide, () => {
      shown = 'unstable'
      later(labelPace.settled - labelPace.hide, hide)
    })
  }

  c.subscribe(() => {
    const state = c.state()
    if (state !== last) {
      last = state
      if (state === 'away') {
        if (now() - gone < labelPace.relapse) relapse = true
        if (shown === 'unstable') relapse = true
        if (shown) {
          clearTimeout(timer)
          shown = 'away'
        } else later(labelPace.show, () => (shown = 'away'))
      } else if (state === 'good') goodNow()
      // In doubt nothing is decided: what is shown stays.
      else clearTimeout(timer)
    }
    tell()
  })
  // A failure starts the 30 seconds again.
  c.onTrouble(() => {
    if (shown === 'unstable' && c.state() === 'good') later(labelPace.settled, hide)
  })

  return {
    get: () => label,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}
