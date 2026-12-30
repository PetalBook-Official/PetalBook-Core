// Whether the server no longer talks to this version of the app, or of the interface it carries (docs/api.md, "An app that
// is too old"): any 426. Everything stays on the device and is sent after the update; the bar at the top of the window
// says so (components/OfflineBar).
import { useSyncExternalStore } from 'react'

// app, interface: what has to be updated. unknown: the server gave a reason this version does not know.
export type TooOld = 'app' | 'interface' | 'unknown'
let old: TooOld | false = false
// When it was said. An answer to what went out before says nothing: the app's version may not have been known yet.
let since = 0
const listeners = new Set<() => void>()
function say(next: TooOld | false) {
  if (next === old) return
  old = next
  since = performance.now()
  listeners.forEach((fn) => fn())
}

const WHAT: Record<string, TooOld | undefined> = { client_too_old: 'app', interface_too_old: 'interface' }
// These are answered to an app of any version, and prove nothing.
const ANSWERED = /^\/(meta|session|ping|logout|links\/|shared\/)/

/** What the answer to a request for `path`, sent at `sent` (performance.now), says of it. `refused`: the code of a 426. */
export function noteAnswer(path: string, sent: number, refused?: string) {
  if (refused !== undefined) say(WHAT[refused] ?? 'unknown')
  else if (old && sent > since && !ANSWERED.test(path)) say(false)
}
export const appTooOld = {
  get: () => old,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
}
export const useAppTooOld = () => useSyncExternalStore(appTooOld.subscribe, appTooOld.get)
