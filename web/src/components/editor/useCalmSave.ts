import { useCallback, useEffect, useState } from 'react'
import type { SaveSnapshot } from '@/editor/saveController'

// The state of saving as it is shown: calmer than the controller's, so that the icon keeps still while somebody types,
// and late only in the safe direction. Nothing else reads this: what can be done keeps to the real state.

export const QUIET_MS = 1000
// A try after a failure is said when it lasts this long, and then for a second at least: most are over at once.
export const TRYING_MS = 600

const kept = (s: SaveSnapshot) => s.state === 'saved' || s.state === 'drafted'
const out = (s: SaveSnapshot) => s.state === 'storing' || s.state === 'committing'

interface Calm {
  // What the controller said last, and what is shown for it.
  real: SaveSnapshot
  shown: SaveSnapshot
  // The person asked for another attempt, whose end has not come.
  asked: boolean
}

function next({ real, shown, asked }: Calm, snapshot: SaveSnapshot, safe: boolean): Calm {
  const over = asked && out(real) && !out(snapshot)
  const to = (shown: SaveSnapshot): Calm => ({ real: snapshot, shown, asked: asked && !over })
  // A failure that is tried again in a moment: still on its way, while this device has the text.
  if (snapshot.again === 'soon' && safe && !asked && shown.state !== 'error')
    return to(shown.state === 'dirty' || out(shown) ? shown : { state: 'dirty' })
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
// the request is out. `trying`: one that the controller makes by itself is out, and takes a while. `safe`: this device or
// the server has the text.
export function useAskedRetry(
  snapshot: SaveSnapshot,
  safe = true,
): { shown: SaveSnapshot; retrying: boolean; trying: boolean; ask: () => void } {
  const [calm, setCalm] = useState<Calm>({ real: snapshot, shown: snapshot, asked: false })
  const now = calm.real === snapshot ? calm : next(calm, snapshot, safe)
  if (now !== calm) setCalm(now)
  const waiting = kept(snapshot) && now.shown !== snapshot
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setCalm((c) => (c.real === snapshot ? { ...c, shown: snapshot } : c)), QUIET_MS)
    return () => clearTimeout(timer)
  }, [waiting, snapshot])
  const ask = useCallback(() => setCalm((c) => ({ ...c, asked: true })), [])
  const byItself = !now.asked && out(snapshot) && now.shown.again !== undefined
  const [trying, setTrying] = useState(false)
  useEffect(() => {
    if (byItself === trying) return
    const timer = setTimeout(() => setTrying(byItself), byItself ? TRYING_MS : QUIET_MS)
    return () => clearTimeout(timer)
  }, [byItself, trying])
  return { shown: now.shown, retrying: now.asked && out(snapshot), trying, ask }
}

export const useCalmSave = (snapshot: SaveSnapshot): SaveSnapshot => useAskedRetry(snapshot).shown
