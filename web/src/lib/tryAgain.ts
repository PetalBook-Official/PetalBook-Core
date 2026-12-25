// Somebody pressed Try again while PetalBook cannot be reached. Without a network the answer is there in a few
// milliseconds, and nothing would be seen to have happened: a try that reaches nothing takes this long at least, and
// what came of it is said for a while (components/OfflineBar, and the label's region for a screen reader).
import { useSyncExternalStore } from 'react'
import { connection } from '@/api/exchange'

// still: tried, and there is still no connection.
export type Trying = 'trying' | 'still' | null
export const tryPace = { least: 800, said: 3_000 }

let now: Trying = null
let running: Promise<boolean> | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
function say(next: Trying) {
  clearTimeout(timer)
  if (next === now) return
  now = next
  listeners.forEach((fn) => fn())
}

/** Asks for the server now; whether it answered. */
export function tryAgain(): Promise<boolean> {
  running ??= (async () => {
    say('trying')
    const least = new Promise((done) => setTimeout(done, tryPace.least))
    try {
      const reached = await connection.knock(true)
      if (!reached) await least
      // (It may have been reached in the meantime.)
      const good = reached || connection.state() === 'good'
      say(good ? null : 'still')
      if (!good) timer = setTimeout(() => say(null), tryPace.said)
      return good
    } finally {
      running = null
    }
  })()
  return running
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const useTrying = (): Trying => useSyncExternalStore(subscribe, () => now)
