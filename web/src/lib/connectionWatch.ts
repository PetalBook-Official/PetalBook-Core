// What the app does about the connection (lib/connection) by itself: it hears of what the browser notices, holds the
// polls back while PetalBook is away, and asks again for what is on screen and could not be read.

import { focusManager, type Query, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/api/client'
import { connection, holding } from '@/api/exchange'
import { isBare } from './bareWait'
import { createLabel } from './connectionLabel'
import { inDevicePlace, onAppState } from './shell'

export const connectionLabel = createLabel(connection)

// In milliseconds.
export const again = {
  // A part of the screen that could not be read is asked for again after these; the last one repeats.
  steps: [15_000, 60_000, 300_000],
  // When the server was away every window comes back at once: what already shows something waits up to this at random.
  shown: 15_000,
  // An event stream that ended is opened again after 1 to 5 seconds, for the same reason.
  stream: [1_000, 5_000],
  // Loading for this long is said, and sooner where there is nothing else to see (lib/bareWait): an app takes its launch
  // screen away by itself after ten seconds, and something is to be read then.
  long: 10_000,
  bare: 5_000,
}

const hidden = () => document.visibilityState === 'hidden'

// --- reading again ---------------------------------------------------------------------

const failing = new Map<Query, { qc: QueryClient; tries: number; timer?: ReturnType<typeof setTimeout> }>()

// Only what another try can change: no answer, or a fault of the server's own. A change that was lost is not made
// again here, whatever kind of query it hides in.
function worthAsking(e: unknown): e is ApiError {
  return e instanceof ApiError && (e.lost === 'read' || e.status === 408 || e.status === 429 || e.status >= 500)
}
// The next part of a list that could not be read has its own Try again; the list itself is there.
const nextPart = (q: Query) => q.state.fetchMeta?.fetchMore?.direction !== undefined

function drop(query: Query) {
  clearTimeout(failing.get(query)?.timer)
  failing.delete(query)
}
function read(query: Query) {
  const f = failing.get(query)
  if (!f) return
  if (!query.isActive()) return drop(query)
  void f.qc.refetchQueries({ queryKey: query.queryKey, exact: true, type: 'active' })
}
function readLater(query: Query, ms: number) {
  const f = failing.get(query)
  if (!f) return
  clearTimeout(f.timer)
  f.timer = setTimeout(() => {
    // Nobody looks, or nothing can be read: when that changes.
    if (hidden()) readLater(query, ms)
    else if (connection.state() !== 'away') read(query)
  }, ms)
}
function failed(qc: QueryClient, query: Query, e: unknown) {
  if (!worthAsking(e) || nextPart(query)) return drop(query)
  const f = failing.get(query) ?? { qc, tries: 0 }
  failing.set(query, f)
  const step = again.steps[Math.min(f.tries++, again.steps.length - 1)]
  // What the server asks for, and up to a quarter more, so that not everybody comes at that second. (Not what a proxy
  // before it says: it does not know.)
  const asked = (e.answered === undefined ? (e.waits ?? 0) : 0) * 1000 * (1 + Math.random() / 4)
  readLater(query, Math.max(step, asked))
}

// --- loading for long ------------------------------------------------------------------

const loading = new Map<Query, { qc: QueryClient; timer: ReturnType<typeof setTimeout>; long: boolean }>()
const loadingListeners = new Set<() => void>()
let anyLong = false
const isLoading = (q: Query) => q.state.status === 'pending' && q.state.fetchStatus === 'fetching' && q.isActive()
function lookAtLoading() {
  const next = [...loading.values()].some((l) => l.long)
  if (next === anyLong) return
  anyLong = next
  loadingListeners.forEach((fn) => fn())
}
function doneLoading(query: Query) {
  clearTimeout(loading.get(query)?.timer)
  if (loading.delete(query)) lookAtLoading()
}
function startsLoading(qc: QueryClient, query: Query) {
  if (loading.has(query) || query.state.status !== 'pending') return
  const look = (last: boolean) => {
    const l = loading.get(query)
    if (!l) return
    if (!isLoading(query)) return doneLoading(query)
    if (!last && !isBare()) return void (l.timer = setTimeout(look, again.long - again.bare, true))
    l.long = true
    lookAtLoading()
  }
  loading.set(query, { qc, timer: setTimeout(look, again.bare, false), long: false })
}

export const longLoading = {
  get: () => anyLong,
  subscribe: (fn: () => void) => {
    loadingListeners.add(fn)
    return () => void loadingListeners.delete(fn)
  },
  // Try again: what has been on its way for so long is called off and asked for anew.
  async retry() {
    connection.check(true)
    for (const [query, { qc, long }] of [...loading]) {
      if (!long) continue
      doneLoading(query)
      await query.cancel({ silent: true })
      void qc.refetchQueries({ queryKey: query.queryKey, exact: true, type: 'active' })
    }
  },
}

// The queries of one cache; every client the app makes is given here.
export function watchQueries(qc: QueryClient): void {
  qc.getQueryCache().subscribe((ev) => {
    const { query } = ev
    if (ev.type === 'removed') {
      drop(query)
      doneLoading(query)
    } else if (ev.type === 'observerRemoved') {
      if (!query.isActive()) doneLoading(query)
    } else if (ev.type === 'updated') {
      if (ev.action.type === 'fetch') return startsLoading(qc, query)
      if (loading.has(query) && query.state.fetchStatus !== 'fetching') doneLoading(query)
      if (ev.action.type === 'success') drop(query)
      else if (ev.action.type === 'error') failed(qc, query, ev.action.error)
    }
  })
}

// --- the app ---------------------------------------------------------------------------

let installed = false
// `unsent`: whether typed text is waiting to be sent.
export function watchConnection(unsent: () => boolean): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  holding.text = unsent
  // A phone's local place has no connection that could come and go.
  if (inDevicePlace()) return
  const check = () => connection.check()
  window.addEventListener('online', check)
  // The browser's word is a reason to ask, not an answer.
  window.addEventListener('offline', () => connection.failedOne(true))
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', check)
  document.addEventListener('visibilitychange', () => {
    if (!hidden()) check()
  })
  // A window beside others is seen all the time: that somebody comes back to it is told by the focus alone.
  window.addEventListener('focus', check)

  // React Query asks its polls only while the page has the focus: it has none while PetalBook is away.
  focusManager.setEventListener((focus) => {
    let spread: ReturnType<typeof setTimeout> | undefined
    let last = true
    const look = () => {
      clearTimeout(spread)
      const now = !hidden() && connection.state() !== 'away'
      // Looked at again without having been away from it: what is old is read again all the same.
      if (now === last) return focus()
      last = now
      focus(now)
    }
    connection.subscribe(() => {
      if (connection.state() === 'away') look()
    })
    connection.onBack((serverWasAway) => {
      clearTimeout(spread)
      spread = setTimeout(look, serverWasAway ? Math.random() * again.shown : 0)
    })
    window.addEventListener('visibilitychange', look)
    // A phone's app that comes to the front says so also where its web view was never hidden.
    const offApp = onAppState((active) => {
      if (!active) return
      check()
      look()
    })
    return () => {
      window.removeEventListener('visibilitychange', look)
      offApp?.()
    }
  })

  connection.onBack((serverWasAway) => {
    for (const query of [...failing.keys()]) {
      const f = failing.get(query)!
      f.tries = 0
      // A screen with nothing on it comes first.
      if (query.state.data === undefined || !serverWasAway) read(query)
      else readLater(query, Math.random() * again.shown)
    }
  })
}
