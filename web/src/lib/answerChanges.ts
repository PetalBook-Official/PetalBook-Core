// What an answer says after pages were deleted or moved from this device, which it does not know of (lib/sinceDevice notes
// that, and lib/lastAnswers applies it to the answers in memory, and to a kept one as it is read).

import type { BacklinkList, FavoriteList, PageList, PageSummary, SearchAll, TreeResponse } from '@/api/types'
import { isIn, isPlain } from './ownTexts'
import { inFolder, into, isUnder, placeOf, type Since } from './sinceDevice'

type Lists = PageList | { pages: PageList[]; pageParams: unknown[] }
const listsOf = (data: unknown): PageList[] => {
  const d = data as { pages?: PageList[]; items?: unknown }
  return Array.isArray(d?.pages) ? d.pages : Array.isArray(d?.items) ? [d as PageList] : []
}
const isSummary = (x: PageSummary) => typeof x?.id === 'string' && typeof x.folder === 'string'

/** What an answer that came at `at` said of a page. */
export interface Said {
  item: PageSummary
  at: number
}
export function itemsIn(data: unknown): PageSummary[] {
  const groups = (data as { pages?: SearchAll[] })?.pages?.flatMap((p) => p?.groups ?? []) ?? []
  return [...listsOf(data), ...(groups as unknown as PageList[])].flatMap((list) =>
    [...(list?.items ?? []), ...(list?.pinned ?? [])].filter(isSummary),
  )
}

/** What is known of the pages by all the answers here. */
export interface Known {
  // Where a page was before that change; undefined where no answer from before it says so.
  before: (id: string, change: Since) => string | undefined
  // What the newest answer says of it.
  newest: (id: string) => Said | undefined
}
export function knownFrom(said: () => Said[], changes: Since[]): Known {
  let by: Map<string, Said[]> | undefined
  const of = (id: string) => {
    if (!by) {
      by = new Map()
      for (const s of said()) {
        const list = by.get(s.item.id)
        if (list) list.push(s)
        else by.set(s.item.id, [s])
      }
    }
    return by.get(id) ?? []
  }
  const last = (list: Said[]) => list.reduce<Said | undefined>((a, b) => (a && a.at >= b.at ? a : b), undefined)
  return {
    before: (id, change) => {
      const s = last(of(id).filter((x) => x.at < change.at))
      if (!s) return undefined
      const between = changes.filter((c) => c.at > s.at && c.at < change.at)
      return placeOf(between, id, s.item.folder) ?? undefined
    },
    newest: (id) => last(of(id)),
  }
}

// The rows where they are now: not the deleted ones, and none that left the folder of the list.
function placed(items: PageSummary[], change: Since, folder: string | undefined, recursive: boolean): PageSummary[] {
  return items.flatMap((item) => {
    if (!isSummary(item)) return [item]
    const now = placeOf([change], item.id, item.folder)
    if (now === null) return []
    if (now === item.folder) return [item]
    if (folder !== undefined && !isIn({ folder, recursive }, now)) return []
    return [inFolder(item, now)]
  })
}

// A list of pages under the question `key` (api/hooks `keys`).
function pageLists(key: readonly unknown[], data: unknown, change: Since, known: Known): unknown {
  const [, , part, kind] = key
  if (kind === 'backlinks') {
    const gone = (x: { id: string }) => 'gone' in change && change.gone.includes(x.id)
    const one = (l: BacklinkList) => {
      const items = l.items.filter((x) => !gone(x))
      return { ...l, items, total: l.total - (l.items.length - items.length) }
    }
    const d = data as BacklinkList & { pages?: BacklinkList[] }
    return d.pages ? { ...d, pages: d.pages.map(one) } : d.items ? one(d) : data
  }
  if (kind === 'links' || kind === 'headings' || kind === 'groups') return data
  // (The sidebar's lists are named by their folder.)
  const params: Parameters<typeof isPlain>[0] =
    part === 'sidebar' ? { folder: kind as string } : ((key.at(-1) ?? {}) as Parameters<typeof isPlain>[0])
  const limit = kind === 'top' ? (key[4] as number) : undefined
  const one = (list: PageList, first: boolean): PageList => {
    if (!list?.items) return list
    const move = (items: PageSummary[]) => placed(items, change, params.folder, !!params.recursive)
    const next: PageList = { ...list, items: move(list.items) }
    if (list.pinned) next.pinned = move(list.pinned)
    if (list.drafts) next.drafts = move(list.drafts)
    // Moved into the folder of this list: it has the page from now on.
    const byTime = !params.sort || params.sort === '-updated'
    if (first && 'moved' in change && params.folder !== undefined && byTime && isPlain(params)) {
      if (isIn(params, change.to)) {
        const there = new Set([...next.items, ...(next.pinned ?? [])].map((x) => x.id))
        const oldest = next.next ? Date.parse(next.items.at(-1)?.updated ?? '') || 0 : 0
        const come = change.moved.flatMap((id) => {
          const item = known.newest(id)?.item
          return item && !there.has(id) && Date.parse(item.updated) >= oldest ? [inFolder(item, change.to)] : []
        })
        if (come.length) {
          next.items = [...next.items, ...come].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
          if (limit) next.items = next.items.slice(0, limit)
        }
      }
    }
    return next
  }
  const d = data as Lists
  return 'pages' in d ? { ...d, pages: d.pages.map((l, i) => one(l, i === 0)) } : one(d, true)
}

function favorites(data: FavoriteList, change: Since): FavoriteList {
  if (!data?.items) return data
  return {
    ...data,
    items: data.items.map((f) => {
      if (f.kind === 'page') {
        const path = f.path ?? ''
        const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')))
        const now = placeOf([change], f.target, folder)
        if (now === null) return { ...f, missing: true }
        return f.path && now !== folder ? { ...f, path: inFolder({ path, folder }, now).path } : f
      }
      if (f.kind !== 'folder') return f
      if ('goneUnder' in change && isUnder(f.target, change.goneUnder)) return { ...f, missing: true }
      if ('from' in change && isUnder(f.target, change.from)) {
        const target = into(f.target, change.from, change.to)
        return { ...f, target, name: target.slice(target.lastIndexOf('/') + 1) }
      }
      return f
    }),
  }
}

// (`pages` counts what is directly in a folder.)
function tree(data: TreeResponse, change: Since, known: Known): TreeResponse {
  if (!data?.folders) return data
  if ('goneUnder' in change) return { ...data, folders: data.folders.filter((f) => !isUnder(f.path, change.goneUnder)) }
  if ('from' in change)
    return {
      ...data,
      folders: data.folders.map((f) =>
        isUnder(f.path, change.from) ? { ...f, path: into(f.path, change.from, change.to) } : f,
      ),
    }
  const by = new Map<string, number>()
  const add = (folder: string, n: number) => by.set(folder, (by.get(folder) ?? 0) + n)
  for (const id of 'gone' in change ? change.gone : change.moved) {
    const was = known.before(id, change)
    if (was === undefined || ('to' in change && was === change.to)) continue
    add(was, -1)
    if ('to' in change) add(change.to, 1)
  }
  return { ...data, folders: data.folders.map((f) => ({ ...f, pages: Math.max(0, f.pages + (by.get(f.path) ?? 0)) })) }
}

// What the answer to the question `key` says after `change`; `data` itself where that is no other.
function afterChange(key: readonly unknown[], data: unknown, change: Since, known: Known, space: string): unknown {
  let next = data
  if (key[0] === 'search') {
    const d = data as { pages?: SearchAll[] }
    const move = (items: PageSummary[]) => placed(items, change, undefined, false)
    if (d?.pages)
      next = {
        ...d,
        pages: d.pages.map((p) => ({
          ...p,
          groups: p.groups.map((g) =>
            g.space.id === space ? { ...g, items: move(g.items), ...(g.drafts ? { drafts: move(g.drafts) } : {}) } : g,
          ),
        })),
      }
  } else if (key[2] === 'pages' || key[2] === 'sidebar' || key[2] === 'reading')
    next = pageLists(key, data, change, known)
  else if (key[2] === 'favorites') next = favorites(data as FavoriteList, change)
  else if (key[2] === 'tree') next = tree(data as TreeResponse, change, known)
  return next
}

/** What the answer `data` to the question `key` says after all of `changes`, none of which it knows of. */
export const afterChanges = (
  key: readonly unknown[],
  data: unknown,
  changes: Since[],
  known: Known,
  space: string,
): unknown => {
  const next = changes.reduce((now, change) => afterChange(key, now, change, known, space), data)
  // Compared once, after all of them: an answer that says the same stays the one it is.
  return next === data || JSON.stringify(next) === JSON.stringify(data) ? data : next
}
