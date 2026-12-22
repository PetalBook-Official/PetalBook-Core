import { useLayoutEffect, useState } from 'react'

// When the wait that is on now began. One wait goes on through several placeholders (the code of a page, then what it
// reads; or one that is drawn anew), and what shows only after a moment does not start that moment over each time.
let began = 0
let last = 0
let live = 0
const DELAY_MS = 150
// A placeholder this soon after another is the same wait.
const GAP_MS = 200

export function resetWaitForTests() {
  began = last = live = 0
}

// How long, in ms, until this placeholder shows (`--pb-late`): 150 less what has been waited; below 0 it is there at
// once.
export function useWait(): number {
  const [late] = useState(() => {
    const now = performance.now()
    if (live === 0 && (last === 0 || now - last > GAP_MS)) began = now
    return Math.round(began + DELAY_MS - now)
  })
  useLayoutEffect(() => {
    live++
    return () => {
      live--
      last = performance.now()
    }
  }, [])
  return late
}
