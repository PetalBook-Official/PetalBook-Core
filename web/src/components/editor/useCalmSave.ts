import { useEffect, useState } from 'react'
import type { SaveSnapshot } from '@/editor/saveController'

// The state of saving as it is shown: calmer than the controller's, so that the icon keeps still while somebody types,
// and late only in the safe direction. Nothing else reads this: what can be done keeps to the real state.

export const QUIET_MS = 1000

const failed = (s: SaveSnapshot) => s.state === 'error' || s.state === 'conflict'
const kept = (s: SaveSnapshot) => s.state === 'saved' || s.state === 'drafted'

// What is to be shown after `shown`, and after how long with nothing else happening.
export function calmNext(shown: SaveSnapshot, snapshot: SaveSnapshot): { show: SaveSnapshot; wait: number } {
  if (failed(snapshot)) return { show: snapshot, wait: 0 }
  // On its way: at once, but a failure stays until a save has gone through.
  if (!kept(snapshot)) return { show: failed(shown) ? shown : snapshot, wait: 0 }
  return { show: snapshot, wait: kept(shown) ? 0 : QUIET_MS }
}

export function useCalmSave(snapshot: SaveSnapshot): SaveSnapshot {
  const [shown, setShown] = useState(snapshot)
  const { show, wait } = calmNext(shown, snapshot)
  if (wait === 0 && show !== shown) setShown(show)
  useEffect(() => {
    if (wait === 0) return
    const timer = setTimeout(() => setShown(show), wait)
    return () => clearTimeout(timer)
  }, [show, wait])
  return wait === 0 ? show : shown
}
