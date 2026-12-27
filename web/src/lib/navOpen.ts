// `nav.open` of an app's shell (docs/design/apps.md §7.2): a tapped reminder leads to a path in the page that is up. It
// is listened to from before the page says it can be shown; what comes before the screens are there waits for them.

import { onNavOpen } from './shell'

let go: ((path: string) => void) | null = null
let waiting: string | null = null

export function installNavOpen() {
  onNavOpen((path) => (go ? go(path) : void (waiting = path)))
}
export function followNavOpen(to: (path: string) => void): () => void {
  go = to
  if (waiting !== null) to(waiting)
  waiting = null
  return () => void (go = null)
}
