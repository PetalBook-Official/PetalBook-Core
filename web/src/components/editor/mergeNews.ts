import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { HistoryItem, MergeAttribution, SessionInfo, SpaceInfo } from '@/api/types'
import type { Merge } from '@/editor/saveController'

// "Others' changes are in this text now", as the save state says it: until it has been read, or for a while in which it
// could be seen.

export const MERGE_SHOWN_MS = 30_000
// Of the history, how many versions are read to find the one the text was on.
const VERSIONS = 100

export interface MergedBy {
  name: string
  at: string
}
// Whose changes came in: the others, newest first, how many more there are, and whether the person's own made elsewhere
// are among them. All empty when that is not certain.
export interface Who {
  names: string[]
  more: number
  self: boolean
}
export const NOBODY: Who = { names: [], more: 0, self: false }
export interface MergeNews {
  // Counts the merges since the page was opened.
  nth: number
  who: () => Promise<Who>
}

// Who, as the server's answers told it: each person once.
export function toldWho(told: MergeAttribution[]): Who {
  const people = new Map<string, string>()
  for (const { mergedBy = [] } of told.toReversed())
    for (const p of mergedBy) if (!people.has(p.id ?? p.name)) people.set(p.id ?? p.name, p.name)
  return {
    names: [...people.values()],
    more: Math.max(0, ...told.map((t) => t.mergedMore ?? 0)),
    self: told.some((t) => t.mergedSelf),
  }
}

// Git leaves some signs out of a name, so two names are told apart by their letters and digits alone.
const plain = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

// Who saved the versions that came into the text: those after the one it was on, up to the one it is. `items` is the
// history, newest first and in the order the versions were made; `me`: the person's names. A name is given only when it
// is certain: with any doubt about one merge there is none at all, or somebody would be left out unsaid.
export function mergedBy(merges: Merge[], items: HistoryItem[], me: string[]): MergedBy[] {
  const own = new Set(merges.flatMap((m) => m.own))
  const isOwn = (v: HistoryItem) => v.rev !== undefined && own.has(v.rev)
  const mine = new Set([...me, ...items.filter(isOwn).map((v) => v.author)].map(plain))
  const isMine = (v: HistoryItem) => mine.has(plain(v.author))
  const by = new Map<string, MergedBy>()
  for (const { from, upTo } of merges.toReversed()) {
    const start = items.findIndex((v) => v.rev === from)
    if (start < 0 || items.findLastIndex((v) => v.rev === from) !== start) return []
    let top = items.findIndex((v) => v.rev === upTo)
    if (top < 0) {
      // A save is in the history a few seconds late; what others save after it comes after it. But the server may have
      // put it together with another one of the person's, and then its place is not known.
      if (!own.has(upTo) || items.slice(0, start).some((v) => isMine(v) && !isOwn(v))) return []
      top = 0
    } else if (items.findLastIndex((v) => v.rev === upTo) !== top) return []
    for (const v of items.slice(top, start)) {
      if (v.change === 'move' || isMine(v)) continue
      if (v.change !== 'edit' || !v.author) return []
      if (!by.has(v.author)) by.set(v.author, { name: v.author, at: v.time })
    }
  }
  return [...by.values()]
}

interface Reads {
  history: (limit: number) => Promise<{ items: HistoryItem[] }>
  spaces: () => Promise<{ spaces: SpaceInfo[] }>
  session: () => Promise<SessionInfo>
}
// Only the server's own commits are in the order they were made and in the name of who made them: not those of a remote,
// which come in by their dates, and under any name. On one's own computer they have the name set there.
async function readBy(merges: Merge[], space: string, read: Reads): Promise<Who> {
  const told = merges.flatMap((m) => m.by ?? [])
  // What the server said needs nothing more; where it did not say, the history may.
  if (told.length === merges.length) return toldWho(told)
  const [{ items }, { spaces }, { mode, user }] = await Promise.all([
    read.history(VERSIONS),
    read.spaces(),
    read.session(),
  ])
  if (mode !== 'accounts' || !user || spaces.find((s) => s.id === space)?.sync !== 'local') return NOBODY
  return { ...NOBODY, names: mergedBy(merges, items, [user.name, user.username]).map((b) => b.name) }
}

const subscribeVisible = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}
const isVisible = () => document.visibilityState !== 'hidden'

// `unseen`: the save state is out of view, or has something more urgent to say. The time runs only while it can be seen.
// `read` keeps its identity.
export function useMergeNews(unseen: boolean, space: string, read: Reads) {
  // Those not read yet, the oldest first, each with its number; and how many there have been.
  const [{ unread }, setMerges] = useState<{ count: number; unread: (Merge & { nth: number })[] }>({
    count: 0,
    unread: [],
  })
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
    (merge: Merge) =>
      setMerges(({ count, unread }) => ({ count: count + 1, unread: [...unread, { ...merge, nth: count + 1 }] })),
    [],
  )
  // The person saved again on top of it. The server may put the two saves together, so the later one is what the
  // history surely has.
  const savedOn = useCallback(
    (from: string, rev: string) =>
      setMerges((m) => {
        const last = m.unread.at(-1)
        if (last?.upTo !== from) return m
        return { ...m, unread: [...m.unread.slice(0, -1), { ...last, upTo: rev, own: [...last.own, rev] }] }
      }),
    [],
  )
  // The sentence about the merges up to `nth` was opened, or is closed again: then they have been read.
  const onReading = useCallback((now: boolean, nth: number) => {
    setReading(now)
    if (!now) setMerges((m) => ({ ...m, unread: m.unread.filter((u) => u.nth > nth) }))
  }, [])
  const news = useMemo<MergeNews | undefined>(
    () => (nth === undefined ? undefined : { nth, who: () => readBy(unread, space, read) }),
    [nth, unread, space, read],
  )
  return { news, show, savedOn, onReading }
}
