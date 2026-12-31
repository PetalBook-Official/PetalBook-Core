// Somebody pressed Try again while PetalBook cannot be reached, or had the app's engine started again. Without a network the answer is there in a few
// milliseconds, and nothing would be seen to have happened: a try that reaches nothing takes this long at least, and
// what came of it is said for a while (components/OfflineBar, and the label's region for a screen reader).
import { useSyncExternalStore } from 'react'
import { connection } from '@/api/exchange'
import { restartEngine } from './shell'

// still: tried, and it is still not there.
export type Trying = 'trying' | 'still' | null
export const tryPace = { least: 800, said: 3_000 }

// isThere: whether it has come back in the meantime.
function createTry(attempt: () => Promise<boolean>, isThere: () => boolean = () => false) {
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
  const subscribe = (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  }
  return {
    run(): Promise<boolean> {
      running ??= (async () => {
        say('trying')
        const least = new Promise((done) => setTimeout(done, tryPace.least))
        try {
          const reached = await attempt()
          if (!reached) await least
          const good = reached || isThere()
          say(good ? null : 'still')
          if (!good) timer = setTimeout(() => say(null), tryPace.said)
          return good
        } finally {
          running = null
        }
      })()
      return running
    },
    use: (): Trying => useSyncExternalStore(subscribe, () => now),
  }
}

/** Asks for the server now; whether it answered. */
export const { run: tryAgain, use: useTrying } = createTry(
  () => connection.knock(true),
  () => connection.state() === 'good',
)
/** Has the app start its engine that stays stopped (api/engine); whether it is there again. */
export const { run: tryEngine, use: useTryingEngine } = createTry(restartEngine)
