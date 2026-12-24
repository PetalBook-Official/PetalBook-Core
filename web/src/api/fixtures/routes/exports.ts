// Exports and downloads (docs/api.md, "Exports and downloads"): the plan call. The download itself is a plain link the
// browser follows, which no test fetches, so only the plan is here. It counts the pages of the folder (or the one page),
// refuses what the server refuses (the policy, a folder with no pages, a format the thing does not have, an export being
// sent already) and answers a job for what is over the server's limits. The jobs of "Large exports as jobs" are here too:
// the caller's own exports, made queued, listed, read, downloaded when ready and deleted. A job stays as it was made
// (queued): a test sets the state it needs on `fx.data.myExports`.

import type { ExportFormat, ExportPlan, MyExport, MyExportList } from '../../types.ts'
import type { StoredPage } from '../data/model.ts'
import { add, find, newId, reply, Refusal, remove, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'
import { pageOf, spaceOf } from './files.ts'

// The server's limits on a streamed export; a test lowers them to see a job answered.
export const exportLimits = { files: 2000, bytes: 64 * 1024 * 1024 }

// Whether the person already has an export being sent: a test sets it to see the refusal.
let busy = false
export const setExportBusy = (on: boolean): void => {
  busy = on
}

// Whether the server has room for another export: a test sets it to see the 507.
let room = true
export const setExportRoom = (on: boolean): void => {
  room = on
}

// What a person may have (the server's defaults).
export const MY_EXPORT_LIMITS = { active: 2, kept: 5, bytes: 2 * 1024 ** 3 }
// How many days an export is kept (the server's default), said by the plan of a job.
export const EXPORT_DAYS = 7
const DAY = 86_400_000

const FORMATS: ExportFormat[] = ['md', 'html', 'site']

const me = (c: Ctx) => {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  // The single-user engine has no jobs.
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  return u
}
const mine = (c: Ctx) => c.data.myExports.filter((e) => e.owner === me(c).id)
const viewOf = (e: MyExport & { owner: string }): MyExport => {
  const { owner: _owner, ...rest } = e
  void _owner
  return rest
}
// When the person last had their account data made: a ready one, or the mark a deleted one leaves.
const madeAt = (c: Ctx): number | null => {
  const id = me(c).id
  const times = [
    ...c.data.myExports
      .filter((e) => e.owner === id && e.kind === 'account' && e.state === 'ready')
      .map((e) => e.created),
    ...c.data.accountMade.filter((m) => m.owner === id).map((m) => m.at),
  ].map((t) => Date.parse(t))
  return times.length ? Math.max(...times) : null
}
const nextAllowed = (c: Ctx): number | null => {
  const at = madeAt(c)
  return at !== null && at + DAY > c.now() ? at + DAY : null
}
const one = (c: Ctx) => find(mine(c), (e) => e.id === c.params.id, 'the export')

export const exportRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/:space/export/plan',
    (c): ExportPlan => {
      const s = spaceOf(c)
      if (s.info.canExport === false) throw new Refusal(403, 'export_forbidden', 'Exports are not allowed here.')
      const format = c.query.get('format') as ExportFormat
      if (!FORMATS.includes(format)) throw new Refusal(400, 'invalid', 'Give the format: md, html or site.')
      let pages: StoredPage[]
      const single = c.query.has('page')
      if (single) {
        if (format === 'site') throw new Refusal(400, 'invalid', 'That export is not available in this format.')
        pages = [pageOf(s, c.query.get('page') ?? '')]
      } else {
        if (format === 'html') throw new Refusal(400, 'invalid', 'That export is not available in this format.')
        const folder = c.query.get('folder') ?? ''
        pages = s.pages.filter((p) => folder === '' || p.folder === folder || p.folder.startsWith(`${folder}/`))
        if (pages.length === 0) throw new Refusal(404, 'not_found', 'There are no pages to export there.')
      }
      if (busy) throw new Refusal(429, 'rate_limited', 'Another export is being made.', { retryAfter: 30 })
      const bytes = pages.reduce((n, p) => n + new TextEncoder().encode(p.body).length, 0)
      const mode = pages.length > exportLimits.files || bytes > exportLimits.bytes ? 'job' : 'stream'
      const type = single ? (format === 'html' ? 'text/html' : 'text/markdown') : 'application/zip'
      return { mode, files: pages.length, bytes, type, ...(mode === 'job' ? { days: EXPORT_DAYS } : {}) }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/exports',
    (c) => {
      const u = me(c)
      const s = spaceOf(c)
      if (s.info.canExport === false) throw new Refusal(403, 'export_forbidden', 'Exports are not allowed here.')
      const { folder = '', format } = c.body as { folder?: string; format?: string }
      if (format !== 'md' && format !== 'site') throw new Refusal(400, 'invalid', 'Give the format: md or site.')
      if (folder !== '' && !s.pages.some((p) => p.folder === folder || p.folder.startsWith(`${folder}/`)))
        throw new Refusal(404, 'not_found', 'There are no pages to export there.')
      const own = mine(c)
      if (own.filter((e) => e.state === 'queued' || e.state === 'running').length >= MY_EXPORT_LIMITS.active)
        throw new Refusal(409, 'export_pending', 'You have exports being made.')
      if (own.filter((e) => e.state === 'ready').length >= MY_EXPORT_LIMITS.kept)
        throw new Refusal(409, 'export_limit', 'You keep as many exports as you may.')
      if (!room) throw new Refusal(507, 'insufficient_storage', 'No room for exports now.')
      const now = c.now()
      const job: MyExport & { owner: string } = {
        owner: u.id,
        id: newId(c.data, '01EJ'),
        state: 'queued',
        kind: 'space',
        space: { id: s.info.id, name: s.info.name, open: true },
        folder,
        format,
        bytes: 0,
        created: rfc3339(now),
        expires: rfc3339(now + EXPORT_DAYS * DAY),
        error: '',
        warnings: [],
        missing: 0,
      }
      add(c.data.myExports, job)
      return reply(202, { job: viewOf(job) })
    },
  ],
  [
    'POST',
    '/api/account/export',
    (c) => {
      const u = me(c)
      const own = mine(c).filter((e) => e.kind === 'account')
      // One queued, running or ready at a time, and not again within 24 hours of the last one that was made; one that
      // failed is not counted, and frees the limit at once.
      const held = own.find((e) => e.state === 'queued' || e.state === 'running' || e.state === 'ready')
      const next = nextAllowed(c)
      if (held || next !== null)
        throw new Refusal(429, 'account_export_limit', 'You have your account data already.', {
          retryAfter: next !== null ? Math.ceil((next - c.now()) / 1000) : DAY / 1000,
        })
      const now = c.now()
      const job: MyExport & { owner: string } = {
        owner: u.id,
        id: newId(c.data, '01EJ'),
        state: 'queued',
        kind: 'account',
        space: { id: '', name: '', open: false },
        folder: '',
        format: 'account',
        bytes: 0,
        created: rfc3339(now),
        expires: '',
        error: '',
        warnings: [],
        missing: 0,
      }
      add(c.data.myExports, job)
      return reply(202, { job: viewOf(job) })
    },
  ],
  [
    'GET',
    '/api/exports',
    (c): MyExportList => ({
      items: [...mine(c)].sort((x, y) => (x.created < y.created ? 1 : x.created > y.created ? -1 : 0)).map(viewOf),
      limits: {
        ...MY_EXPORT_LIMITS,
        usedKept: mine(c).filter((e) => e.state === 'ready').length,
        usedBytes: mine(c)
          .filter((e) => e.state === 'ready')
          .reduce((n, e) => n + e.bytes, 0),
        accountNextAllowed: nextAllowed(c) === null ? '' : rfc3339(nextAllowed(c)!),
      },
    }),
  ],
  ['GET', '/api/exports/:id', (c): MyExport => viewOf(one(c))],
  [
    'GET',
    '/api/exports/:id/download',
    (c) => {
      const e = one(c)
      if (e.state === 'expired' || e.state === 'failed') throw new Refusal(404, 'not_found', 'The file is gone.')
      if (e.state !== 'ready') throw new Refusal(409, 'busy', 'The export is not ready.')
      return {
        ...reply(200, undefined, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${e.space.name}.zip"`,
        }),
        bytes: Uint8Array.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]),
      }
    },
  ],
  [
    'DELETE',
    '/api/exports/:id',
    (c) => {
      const e = one(c)
      // The day's limit stays when the file is deleted.
      if (e.kind === 'account' && e.state === 'ready') c.data.accountMade.push({ owner: e.owner, at: e.created })
      remove(c.data.myExports, e as never)
    },
  ],
]
