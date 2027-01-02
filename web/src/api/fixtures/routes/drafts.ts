// A page's draft: the one protocol the fixture keeps. The editor's save controller is correct only against how a
// server numbers drafts (a version on each store, `prev` naming the one replaced, a 409 that carries the draft and
// the page as they are), so the model-based editor test runs against this. The Go tests of the drafts hold the same
// rules for the real server.

import type { DraftReceipt } from '../../types.ts'
import type { DraftRec, FixtureData, SpaceData, StoredPage } from '../data/model.ts'
import { Refusal, rfc3339, type Route } from '../kit.ts'
import {
  committedView,
  draftView,
  pageOf,
  pageView,
  refuseNewer,
  revOf,
  sameParsed,
  spaceOf,
  writePage,
} from './files.ts'

// The 409 of a request that names a draft the server does not have: the draft as it is (or null) and the page.
const conflict = (s: SpaceData, p: StoredPage) => {
  const draft = draftView(s, p)
  const committed = draft ? null : committedView(s, p)
  return new Refusal(409, 'conflict', 'the draft on the server is not that one', {
    draft,
    current: pageView(s, p),
    ...(committed ? { committed } : {}),
  })
}

export const newVersion = (data: FixtureData) => `v${(++data.counter).toString(36)}`

export function commitDraft(now: number, s: SpaceData, p: StoredPage, d: DraftRec) {
  writePage(now, s, p, d.meta, d.body)
  delete s.drafts[p.id]
  s.swept[p.id] = { version: d.version, rev: revOf(p) }
}

export const draftRoutes: Route[] = [
  [
    'PUT',
    '/api/spaces/:space/pages/:id/draft',
    (c): DraftReceipt => {
      const s = spaceOf(c)
      const p = pageOf(s, c.params.id)
      refuseNewer(p.meta, c.body.meta)
      const before = s.drafts[p.id]
      if ((before?.version ?? '') !== (c.body.prev ?? '')) throw conflict(s, p)
      const mark: string = c.body.mark ?? ''
      if (!/^[a-z0-9_-]{0,200}$/.test(mark))
        throw new Refusal(
          400,
          'invalid',
          'The mark of a draft is at most 200 lower-case letters, digits, hyphens and underscores.',
        )
      const t = c.now()
      const d: DraftRec = {
        version: newVersion(c.data) + (mark && `.${mark}`),
        baseRev: c.body.baseRev,
        meta: structuredClone(c.body.meta),
        body: c.body.body,
        updated: t,
        first: before && before.baseRev === c.body.baseRev ? before.first : t,
      }
      s.drafts[p.id] = d
      delete s.swept[p.id]
      return { version: d.version, baseRev: d.baseRev, updated: rfc3339(t), stale: d.baseRev !== revOf(p) }
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/pages/:id/draft',
    (c) => {
      const s = spaceOf(c)
      const version = c.query.get('version')
      const left = s.orphans?.[c.params.id]
      if (left) {
        if (version && left.version !== version)
          throw new Refusal(409, 'conflict', 'the draft on the server is not that one')
        delete s.orphans![c.params.id]
        return
      }
      const p = pageOf(s, c.params.id)
      const rev = c.query.get('rev')
      if (version && rev && revOf(p) !== rev) throw conflict(s, p)
      if (version && s.drafts[p.id]?.version !== version) throw conflict(s, p)
      delete s.drafts[p.id]
      delete s.swept[p.id]
    },
  ],
  [
    'POST',
    '/api/spaces/:space/pages/:id/commit',
    (c) => {
      const s = spaceOf(c)
      const p = pageOf(s, c.params.id)
      const d = s.drafts[p.id]
      if (!d || d.version !== c.body.version) throw conflict(s, p)
      if (d.baseRev !== revOf(p)) {
        // Stale: if it says what the file says there is nothing to lose, so it goes and the page is returned.
        if (!sameParsed(p, d)) throw conflict(s, p)
        delete s.drafts[p.id]
        return pageView(s, p)
      }
      commitDraft(c.now(), s, p, d)
      return { ...pageView(s, p), textRev: revOf(p) }
    },
  ],
]

// The server's own commits: a draft quiet for `idleMs`, or first stored `maxMs` ago, is written to its page. A stale
// draft is left alone.
export function sweepDrafts(data: FixtureData, t: number, idleMs: number, maxMs: number) {
  for (const s of data.spaces)
    for (const [id, d] of Object.entries(s.drafts)) {
      if (t - d.updated < idleMs && t - d.first < maxMs) continue
      const p = s.pages.find((x) => x.id === id)
      if (!p) continue
      if (d.baseRev !== revOf(p)) {
        if (sameParsed(p, d)) delete s.drafts[id]
        continue
      }
      commitDraft(t, s, p, d)
    }
}
