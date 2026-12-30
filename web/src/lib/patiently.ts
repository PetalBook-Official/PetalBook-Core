// Asking again after a server that said to wait (429 with Retry-After), for what sends many requests one after the
// other: an import, the files of a page, folders being moved. A refusal like that comes before anything was done, so
// asking again does nothing twice. Every other failure is told at once.

import { ApiError, onNextPerson } from '@/api/client'

// A refusal that asks to come back within this many seconds is waited for; a longer one is an answer (the most of an
// hour or a day is reached).
const LONGEST_WAIT = 90
const TRIES = 5

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, stop) => {
    const over = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', off)
      forget()
    }
    const off = () => {
      over()
      stop(new DOMException('The operation was aborted.', 'AbortError'))
    }
    const timer = setTimeout(() => {
      over()
      done()
    }, ms)
    // What waits is the person's who began it: with somebody else signed in it is not sent.
    const forget = onNextPerson(off)
    if (signal?.aborted) off()
    else signal?.addEventListener('abort', off, { once: true })
  })

// Whether a wait was ended rather than the request refused: there is nothing to tell the person.
export const calledOff = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

// `tries`: how often it asks at most; Infinity for what the person sees going on and can cancel. `signal` ends a wait
// at once, as an AbortError.
export async function patiently<T>(
  ask: () => Promise<T>,
  { signal, tries = TRIES, wait = pause }: { signal?: AbortSignal; tries?: number; wait?: typeof pause } = {},
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await ask()
    } catch (e) {
      const s = e instanceof ApiError && e.status === 429 ? (e.retryAfter ?? e.waits ?? 1) : null
      if (s === null || s > LONGEST_WAIT || n >= tries) throw e
      await wait(Math.max(1, s) * 1000, signal)
    }
  }
}
