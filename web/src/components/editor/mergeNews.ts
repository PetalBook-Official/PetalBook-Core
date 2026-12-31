import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { MergeAttribution } from '@/api/types'
import { toldByAll } from '@/editor/saveController'

// "Others' changes are in this text now", as the save state says it: until it has been read, or for a while in which it
// could be seen.

export const MERGE_SHOWN_MS = 30_000

export interface MergeNews {
  // Counts the merges since the page was opened.
  nth: number
  // Whose changes came in, as the server told it with the save; left out when that is not certain.
  by?: MergeAttribution
}

const subscribeVisible = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}
const isVisible = () => document.visibilityState !== 'hidden'

// `unseen`: the save state is out of view, or has something more urgent to say. The time runs only while it can be seen.
export function useMergeNews(unseen: boolean) {
  // Those not read yet, the oldest first, each with its number; and how many there have been.
  const [{ unread }, setMerges] = useState<{ count: number; unread: MergeNews[] }>({ count: 0, unread: [] })
  const [reading, setReading] = useState(false)
  const visible = useSyncExternalStore(subscribeVisible, isVisible)
  const nth = unread.at(-1)?.nth
  const runs = nth !== undefined && !reading && !unseen && visible
  useEffect(() => {
    if (!runs) return
    const timer = setTimeout(() => setMerges((m) => ({ ...m, unread: [] })), MERGE_SHOWN_MS)
    return () => clearTimeout(timer)
  }, [runs, nth])
  const show = useCallback(
    (by: MergeAttribution | undefined) =>
      setMerges(({ count, unread }) => ({ count: count + 1, unread: [...unread, { by, nth: count + 1 }] })),
    [],
  )
  // The sentence about the merges up to `nth` was opened, or is closed again: then they have been read.
  const onReading = useCallback((now: boolean, nth: number) => {
    setReading(now)
    if (!now) setMerges((m) => ({ ...m, unread: m.unread.filter((u) => u.nth > nth) }))
  }, [])
  const news = useMemo<MergeNews | undefined>(
    () => (nth === undefined ? undefined : { nth, by: toldByAll(unread.map((u) => u.by)) }),
    [nth, unread],
  )
  return { news, show, onReading }
}
