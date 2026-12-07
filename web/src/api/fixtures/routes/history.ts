// The history of a page: its versions newest first, and each version as it was (docs/api.md, "History").

import type { HistoryItem, HistoryList, PageVersion } from '../../types.ts'
import { find, hash, paged, rfc3339, type Ctx, type Route } from '../kit.ts'
import type { SpaceData, StoredPage, VersionRec } from '../data/model.ts'
import { pageOf, pathOf, spaceOf } from './files.ts'
import { current } from './auth.ts'

// The versions of the page, oldest first: the ones it was given, else the page as it is.
function versionsOf(c: Ctx, s: SpaceData, p: StoredPage): VersionRec[] {
  const own = s.versions?.[p.id]
  if (own) return own
  return [
    {
      commit: hash(`${p.id}:${p.body}`).slice(0, 40),
      time: p.editor?.at ?? p.updated,
      author: p.editor?.name ?? current(c.data.auth)?.name ?? 'local',
      change: 'add',
      path: pathOf(p),
      meta: p.meta,
      body: p.body,
    },
  ]
}

const itemOf = (v: VersionRec): HistoryItem => ({
  commit: v.commit,
  time: rfc3339(v.time),
  author: v.author,
  path: v.path,
  ...(v.change === 'delete' ? {} : { rev: hash(v.body) }),
  change: v.change,
  ...(v.via ? { via: v.via } : {}),
})

export const historyRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/:space/pages/:id/history',
    (c): HistoryList => {
      const s = spaceOf(c)
      const all = versionsOf(c, s, pageOf(s, c.params.id)).map(itemOf).reverse()
      return paged(all, c.query, 30)
    },
  ],
  [
    'GET',
    '/api/spaces/:space/pages/:id/versions/:commit',
    (c): PageVersion => {
      const s = spaceOf(c)
      const v = find(versionsOf(c, s, pageOf(s, c.params.id)), (x) => x.commit === c.params.commit, 'the version')
      const { change: _change, via: _via, time, ...rest } = v
      void _change
      void _via
      return { ...rest, time: rfc3339(time), ...(v.change === 'delete' ? {} : { rev: hash(v.body) }) }
    },
  ],
]
