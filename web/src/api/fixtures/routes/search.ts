// GET /api/search: the text of `…/pages?q=` over every space the person may read, by space (docs/api.md, "Searching
// every space"). The spaces are taken in the order visited, pinned, by name; a request searches PER_REQUEST of them
// (the server stops starting searches after 1.5 s, which no fixture takes) and `next` goes on with the rest. A cursor
// is bound to the text, as the server's is to the caller and the text.

import type { SearchGroup } from '../../types.ts'
import { cacheOf } from '../data/archive.ts'
import { Refusal, type Route } from '../kit.ts'
import { draftMatches, listed, select, str } from './files.ts'

export const SEARCH_PER_REQUEST = 12
const PER_SPACE = 5

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || (a < b ? -1 : 1)

export const searchRoutes: Route[] = [
  [
    'GET',
    '/api/search',
    (c) => {
      const q = (c.query.get('q') ?? '').trim()
      if ([...q].length < 2 || [...q].length > 200) throw new Refusal(400, 'invalid', 'q must be 2 to 200 characters.')
      let from = 0
      const cursor = c.query.get('cursor')
      if (cursor) {
        try {
          const got = JSON.parse(atob(cursor)) as { p: unknown; q: unknown }
          if (got.q !== q || !Number.isInteger(got.p) || (got.p as number) < 0) throw new Error('not ours')
          from = got.p as number
        } catch {
          throw new Refusal(400, 'invalid', 'Bad cursor.')
        }
      }
      const mine = c.data.spaces.filter((s) => s.info.role !== '')
      const skipped = { archived: 0, disabled: 0 }
      const searchable = mine.filter((s) => {
        if (s.info.disabled) skipped.disabled++
        else if (['archived', 'restoring'].includes(cacheOf(c.data, s.info.id) ?? '')) skipped.archived++
        else return true
        return false
      })
      const rank = (s: (typeof mine)[number]) => (s.info.visitedAt ? 0 : s.info.pinnedAt ? 1 : 2)
      searchable.sort((a, b) => {
        const d = rank(a) - rank(b)
        if (d) return d
        if (rank(a) === 0) return Date.parse(b.info.visitedAt!) - Date.parse(a.info.visitedAt!)
        if (rank(a) === 1) return Date.parse(a.info.pinnedAt!) - Date.parse(b.info.pinnedAt!)
        return byName(a.info.name, b.info.name)
      })
      const upto = Math.min(searchable.length, from + SEARCH_PER_REQUEST)
      const groups: SearchGroup[] = []
      for (const s of searchable.slice(from, upto)) {
        const found = select(s, new URLSearchParams({ q }))
        const drafts = draftMatches(s, new URLSearchParams({ q }))
        if (!found.length && !drafts.length) continue
        // By relevance: a title that has the text comes before a page that has it only in its body.
        const text = q.toLowerCase()
        const inTitle = (p: (typeof found)[number]) => (str(p.meta, 'title') ?? '').toLowerCase().includes(text)
        found.sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)))
        groups.push({
          space: { id: s.info.id, name: s.info.name, icon: s.info.icon ?? null },
          items: found.slice(0, PER_SPACE).map((p) => listed(s, p)),
          ...(drafts.length ? { drafts: drafts.slice(0, PER_SPACE) } : {}),
          more: found.length > PER_SPACE || drafts.length > PER_SPACE,
        })
      }
      return {
        groups,
        searched: upto,
        total: searchable.length,
        next: upto < searchable.length ? btoa(JSON.stringify({ p: upto, q })) : '',
        skipped,
      }
    },
  ],
]
