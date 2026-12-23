import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { HistoryItem } from '@/api/types'
import type { Merge } from '@/editor/saveController'

// "Others' changes are in this text now", as the save state says it: until it has been read, or for a while in which it
// could be seen.

export const MERGE_SHOWN_MS = 30_000
// Of the history, how many versions are read to find the one the text was on.
export const MERGE_VERSIONS = 100

export interface MergedBy {
  name: string
  at: string
}
export interface MergeNews {
  // Who made the changes and when, newest first; empty when that is not known.
  who: () => Promise<MergedBy[]>
}

// Who saved the versions the text was merged with: those after the one it was on, without the person's own save. Each
// name once, with its newest time. `items` is the history, newest first.
export function mergedBy({ from, upTo, own }: Merge, items: HistoryItem[]): MergedBy[] {
  // (A version saved a moment ago may not be in the history yet.)
  const top = Math.max(
    0,
    items.findIndex((v) => v.rev === upTo),
  )
  const end = items.findIndex((v, i) => i >= top && v.rev === from)
  if (end < 0) return []
  const by = new Map<string, MergedBy>()
  for (const v of items.slice(top, end)) {
    if (v.rev === own || v.change === 'move' || !v.author || by.has(v.author)) continue
    by.set(v.author, { name: v.author, at: v.time })
  }
  return [...by.values()]
}

const subscribeVisible = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}
const isVisible = () => document.visibilityState !== 'hidden'

// `unseen`: the save state is out of view, or has something more urgent to say. The time runs only while it can be seen.
export function useMergeNews(unseen: boolean, history: () => Promise<HistoryItem[]>) {
  const [merge, setMerge] = useState<Merge | null>(null)
  const [reading, setReading] = useState(false)
  const visible = useSyncExternalStore(subscribeVisible, isVisible)
  const runs = merge !== null && !reading && !unseen && visible
  useEffect(() => {
    if (!runs) return
    const timer = setTimeout(() => setMerge(null), MERGE_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [runs, merge])
  // The save state's sentence was opened, or closed again: then it has been read.
  const onReading = useCallback((now: boolean) => {
    setReading(now)
    if (!now) setMerge(null)
  }, [])
  const news = useMemo<MergeNews | undefined>(
    () => (merge ? { who: async () => mergedBy(merge, await history()) } : undefined),
    [merge, history],
  )
  return { news, show: setMerge, onReading }
}
