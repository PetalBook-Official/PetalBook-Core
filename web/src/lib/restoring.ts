import { useSyncExternalStore } from 'react'

// Where the restore of a space stands, as its last 503 `restoring` said (docs/api.md, "Archive"): the phase, the seconds
// it was estimated to need, when that was said, and how soon to ask again (Retry-After). The request layer notes it for
// the space the request was in; the space's gate shows the restoring screen while there is one, and the screen clears it
// when the space answers.
export interface RestoreWait {
  phase: string
  // Seconds, as the server estimated them at `at`.
  eta: number
  at: number
  // Seconds to wait before asking again.
  retryAfter: number
}

const waits = new Map<string, RestoreWait>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

// What a restoring answer says. Only an answer with an `eta` is one the screen can show (every one the server
// sends has it); anything else keeps the plain message of the place that asked.
export function noteRestoring(space: string, body: unknown, retryAfter: number | undefined, at = Date.now()): void {
  const b = (body ?? {}) as { phase?: unknown; eta?: unknown }
  if (typeof b.eta !== 'number' || !Number.isFinite(b.eta)) return
  waits.set(space, {
    phase: typeof b.phase === 'string' ? b.phase : '',
    eta: Math.max(1, Math.round(b.eta)),
    at,
    retryAfter: retryAfter && retryAfter > 0 ? retryAfter : 5,
  })
  emit()
}

export function clearRestoring(space: string): void {
  if (waits.delete(space)) emit()
}

// The seconds left of a restore now, at least one.
export const secondsLeft = (w: RestoreWait, now = Date.now()): number =>
  Math.max(1, w.eta - Math.floor((now - w.at) / 1000))

export function useRestoreWait(space: string): RestoreWait | undefined {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => waits.get(space),
  )
}
