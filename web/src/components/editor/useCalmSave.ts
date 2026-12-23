import { useCallback, useEffect, useState } from 'react'
import type { SaveSnapshot } from '@/editor/saveController'

// The state of saving as it is shown: calmer than the controller's, so that the icon keeps still while somebody types,
// and late only in the safe direction. Nothing else reads this: what can be done keeps to the real state.

export const QUIET_MS = 1000

const kept = (s: SaveSnapshot) => s.state === 'saved' || s.state === 'drafted'
const out = (s: SaveSnapshot) => s.state === 'storing' || s.state === 'committing'

interface Calm {
  // What the controller said last, and what is shown for it.
  real: SaveSnapshot
  shown: SaveSnapshot
  // The person asked for another attempt, whose end has not come.
  asked: boolean
}

function next({ real, shown, asked }: Calm, snapshot: SaveSnapshot): Calm {
  const over = asked && out(real) && !out(snapshot)
  const to = (shown: SaveSnapshot): Calm => ({ real: snapshot, shown, asked: asked && !over })
  if (snapshot.state === 'error' || snapshot.state === 'conflict') return to(snapshot)
  // A settled conflict is none any more, whatever comes of the save.
  if (shown.state === 'conflict') return to(snapshot)
  // The check waits for a quiet second (below), except for who asked.
  if (kept(snapshot)) return to(over || kept(shown) ? snapshot : shown)
  if (shown.state !== 'error') return to(snapshot)
  // On its way, after a failure: that stays until a save has gone through. With text typed while the request was out,
  // the controller goes from it to the next state without saying "saved"; one that failed says so.
  const through = kept(real) || (out(real) && real.state !== snapshot.state)
  return to(through && !(asked && out(snapshot)) ? snapshot : shown)
}

// The calm state, and the attempt the person asked for: `ask` is called with the press, and `retrying` is true while
// the request is out.
export function useAskedRetry(snapshot: SaveSnapshot): { shown: SaveSnapshot; retrying: boolean; ask: () => void } {
  const [calm, setCalm] = useState<Calm>({ real: snapshot, shown: snapshot, asked: false })
  const now = calm.real === snapshot ? calm : next(calm, snapshot)
  if (now !== calm) setCalm(now)
  const waiting = kept(snapshot) && now.shown !== snapshot
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setCalm((c) => (c.real === snapshot ? { ...c, shown: snapshot } : c)), QUIET_MS)
    return () => clearTimeout(timer)
  }, [waiting, snapshot])
  const ask = useCallback(() => setCalm((c) => ({ ...c, asked: true })), [])
  return { shown: now.shown, retrying: now.asked && out(snapshot), ask }
}

export const useCalmSave = (snapshot: SaveSnapshot): SaveSnapshot => useAskedRetry(snapshot).shown
