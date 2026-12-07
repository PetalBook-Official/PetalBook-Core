// Reading the versions between two others and following the document through them (attribute.ts). No React: the
// versions come from a function, and the work is cut into one step per turn of the event loop's idle time, so typing
// elsewhere on the page stays smooth. The whole thing stops when its signal does.

import { Chain, type Attribution, type StepInfo } from './attribute'
import type { Node } from './doc'

// The most versions a range may span before the colours are given up (the comparison is shown without them).
export const MAX_RANGE = 30
// Requests made at once.
export const CONCURRENCY = 3

export interface RangeStep {
  // The editor's key (what tells people apart) and the time of the version.
  editor: string
  at: string
  // The version as a document.
  load: (signal: AbortSignal) => Promise<Node>
}

export interface RangeResult {
  attribution: Attribution
  // Editors in order of first appearance, and the index of each step's.
  editors: string[]
}

// Lets the browser do other things first: idle time where there is any, else the next turn.
export function idle(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback
    if (ric) ric(() => resolve(), { timeout: 200 })
    else setTimeout(resolve, 0)
    signal?.addEventListener('abort', () => resolve(), { once: true })
  })
}

const aborted = () => new DOMException('The comparison was cancelled', 'AbortError')

// Follows `base` through `steps` (oldest first). Resolves to null when the units did not line up. Rejects with an
// AbortError when cancelled, and with whatever a load failed with.
export async function attributeRange(
  base: Node,
  steps: RangeStep[],
  signal: AbortSignal,
  wait: (signal?: AbortSignal) => Promise<void> = idle,
): Promise<RangeResult | null> {
  const editors: string[] = []
  const info: StepInfo[] = steps.map((s) => {
    let at = editors.indexOf(s.editor)
    if (at < 0) at = editors.push(s.editor) - 1
    return { editor: at, at: s.at }
  })
  const chain = new Chain(base)
  const loading: Promise<Node>[] = []
  let started = 0
  // At most CONCURRENCY requests are out: those from the step being waited for onwards.
  const start = (from: number) => {
    while (started < steps.length && started < from + CONCURRENCY) {
      const p = steps[started].load(signal)
      // A request that fails while an earlier one is still awaited is reported when its turn comes.
      p.catch(() => {})
      loading[started++] = p
    }
  }
  for (let i = 0; i < steps.length; i++) {
    if (signal.aborted) throw aborted()
    start(i)
    const doc = await loading[i]
    if (signal.aborted) throw aborted()
    await wait(signal)
    if (signal.aborted) throw aborted()
    chain.push(doc)
  }
  const attribution = chain.finish(info)
  return attribution ? { attribution, editors } : null
}
