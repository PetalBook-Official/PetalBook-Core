// The check page of a space: the problems the server found in it, kept as data (`checks` of the space) and listed by
// kind in pages. What counts as a problem is the server's to work out; a scene puts the ones it needs. A fix names the
// rev the problem was listed with, and a stale one is the same 409 as a stale page save.

import type {
  AttachmentFile,
  AutoCleanup,
  ChecksResponse,
  CleanupAttachmentsResult,
  Page,
  Problem,
  ProblemKind,
  RemovedAttachment,
} from '../../types.ts'
import { paged, Refusal, remove, type Ctx, type Route } from '../kit.ts'
import { pageView, spaceOf } from './files.ts'

// What the layers say and the space chose, as the server answers it (a lock wins, then the space's value).
function autoCleanupOf(s: ReturnType<typeof spaceOf>): AutoCleanup {
  const { enabled, days, rule } = s.autoCleanup
  const by = (own: unknown, locked: boolean, layer: AutoCleanup['enabledBy']): AutoCleanup['enabledBy'] =>
    locked ? layer : own !== null ? 'space' : layer
  return {
    enabled,
    days,
    effective: {
      enabled: rule.enabledLocked || enabled === null || (rule.enabledOnlyOff && enabled) ? rule.enabled : enabled,
      days: Math.min(rule.daysLocked || days === null ? rule.days : days, rule.daysMax),
    },
    enabledBy: by(enabled, rule.enabledLocked, rule.enabledBy),
    daysBy: by(days, rule.daysLocked, rule.daysBy),
    enabledLocked: rule.enabledLocked,
    enabledOnlyOff: rule.enabledOnlyOff,
    daysLocked: rule.daysLocked,
    daysMin: 7,
    daysMax: rule.daysMax,
  }
}

const KINDS: ProblemKind[] = [
  'no_id',
  'duplicate_id',
  'bad_header',
  'type_mismatch',
  'not_in_type',
  'broken_link',
  'broken_anchor',
  'missing_asset',
  'duplicate_title',
  'unreferenced_attachment',
  'icon_invalid',
]

const needManage = (c: Ctx) => {
  if (!spaceOf(c).info.permissions.includes('manage'))
    throw new Refusal(403, 'forbidden', 'You need the manage permission for this.', { permission: 'manage' })
}
const bytesOf = (p: Problem): number => (typeof p.detail?.bytes === 'number' ? p.detail.bytes : 0)
const DAY = 86_400_000

export const checkRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/:space/checks',
    (c): ChecksResponse => {
      const all = spaceOf(c).checks
      const counts = Object.fromEntries(KINDS.map((k) => [k, all.filter((p) => p.kind === k).length])) as Record<
        ProblemKind,
        number
      >
      const kind = c.query.get('kind')
      const shown = all
        .filter((p) => !kind || p.kind === kind)
        .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))
      const page = paged(shown, c.query, 50)
      return { counts, items: structuredClone(page.items), next: page.next }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/checks/fix',
    (c): Page => {
      const s = spaceOf(c)
      const problem = s.checks.find((p: Problem) => p.kind === c.body.kind && p.path === c.body.path)
      if (!problem) throw new Refusal(404, 'not_found', 'that problem is not there any more')
      if (problem.rev !== c.body.baseRev) throw new Refusal(409, 'conflict', 'the file was changed')
      remove(s.checks, problem)
      // The page, as it is now; a file that is no page (a header that does not read) is told as an empty one.
      const page = s.pages.find((p) => p.id === problem.id)
      if (page) return pageView(s, page)
      return {
        id: '',
        path: problem.path,
        folder: '',
        rev: 'fixed',
        updated: '',
        meta: {},
        header: '',
        body: '',
        effectiveType: '',
      } as Page
    },
  ],
  [
    'POST',
    '/api/spaces/:space/attachments/cleanup',
    (c): CleanupAttachmentsResult => {
      needManage(c)
      const s = spaceOf(c)
      const listed = s.checks.filter((p) => p.kind === 'unreferenced_attachment')
      const asked: unknown = c.body.paths
      const all = c.body.all === true
      if (all === (Array.isArray(asked) && asked.length > 0))
        throw new Refusal(400, 'invalid', 'paths or all, not both')
      const paths = all ? listed.slice(0, 1000).map((p) => p.path) : (asked as string[])
      if (paths.length > 1000) throw new Refusal(400, 'invalid', 'at most 1000 files')
      const removed: AttachmentFile[] = []
      const kept: CleanupAttachmentsResult['kept'] = []
      for (const path of new Set(paths)) {
        const p = listed.find((x) => x.path === path)
        if (!path.startsWith('assets/') || path.includes('..')) kept.push({ path, reason: 'invalid' })
        else if (!p) kept.push({ path, reason: 'missing' })
        else if (s.attachmentKeeps[path]) kept.push({ path, reason: s.attachmentKeeps[path] })
        else removed.push({ path, bytes: bytesOf(p) })
      }
      const commit =
        c.body.dryRun === true || removed.length === 0 ? null : `c${Date.now().toString(16).padStart(39, '0')}`
      if (commit) {
        for (const r of removed) {
          remove(
            s.checks,
            s.checks.find((p) => p.kind === 'unreferenced_attachment' && p.path === r.path)!,
          )
          s.removedAttachments.unshift({
            path: r.path,
            bytes: r.bytes,
            removedAt: new Date(Date.now()).toISOString(),
            removedBy: 'Olive',
            commit: s.apart ? null : commit,
          })
        }
      }
      return { removed, kept, commit: s.apart ? null : commit, ...(all && listed.length > 1000 ? { more: true } : {}) }
    },
  ],
  [
    'GET',
    '/api/spaces/:space/attachments/removed',
    (c): { items: RemovedAttachment[] } => {
      needManage(c)
      const s = spaceOf(c)
      const from = Date.now() - 30 * DAY
      return { items: structuredClone(s.removedAttachments.filter((r) => Date.parse(r.removedAt) >= from)) }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/attachments/restore',
    (c): { restored: AttachmentFile[] } => {
      needManage(c)
      const s = spaceOf(c)
      const paths = c.body.paths
      if (!Array.isArray(paths) || paths.length === 0 || paths.length > 1000)
        throw new Refusal(400, 'invalid', 'give between 1 and 1000 paths')
      const there = (p: string) => s.checks.some((x) => x.kind === 'unreferenced_attachment' && x.path === p)
      if (paths.some(there)) throw new Refusal(409, 'exists', 'a file is there again; nothing was restored')
      const rows = paths.map((p) => s.removedAttachments.find((r) => r.path === p))
      if (rows.some((r) => !r)) throw new Refusal(404, 'not_found', 'not removed in the last 30 days')
      const out: AttachmentFile[] = []
      for (const r of rows as RemovedAttachment[]) {
        remove(s.removedAttachments, r)
        s.checks.push({
          kind: 'unreferenced_attachment',
          path: r.path,
          message: 'No page refers to this file.',
          rev: '',
          detail: { path: r.path, bytes: r.bytes, since: new Date(Date.now() - 40 * DAY).toISOString() },
          fix: null,
        })
        out.push({ path: r.path, bytes: r.bytes })
      }
      return { restored: out }
    },
  ],
  ['GET', '/api/spaces/:space/attachments/auto-cleanup', (c): AutoCleanup => autoCleanupOf(spaceOf(c))],
  [
    'PUT',
    '/api/spaces/:space/attachments/auto-cleanup',
    (c): AutoCleanup => {
      needManage(c)
      const s = spaceOf(c)
      const own = s.autoCleanup
      const keys = Object.keys(c.body)
      if (keys.length === 0 || keys.some((k) => k !== 'enabled' && k !== 'days'))
        throw new Refusal(400, 'invalid', 'give enabled, days or both')
      if ('enabled' in c.body) {
        const v = c.body.enabled
        if (v !== null && typeof v !== 'boolean') throw new Refusal(400, 'invalid', 'enabled is true, false or null')
        if (own.rule.enabledLocked) throw new Refusal(409, 'setting_locked', 'locked by the layer above')
        if (v === true && own.rule.enabledOnlyOff)
          throw new Refusal(409, 'setting_restricted', 'the layer above allows only off')
        own.enabled = v
      }
      if ('days' in c.body) {
        const v = c.body.days
        if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 7 || v > 365))
          throw new Refusal(400, 'invalid', 'days is a whole number from 7 to 365, or null')
        if (own.rule.daysLocked) throw new Refusal(409, 'setting_locked', 'locked by the layer above')
        if (typeof v === 'number' && v > own.rule.daysMax)
          throw new Refusal(409, 'setting_restricted', 'above what the layer above allows')
        own.days = v
      }
      return autoCleanupOf(s)
    },
  ],
  ['POST', '/api/spaces/:space/reindex', (c) => ({ pages: spaceOf(c).pages.length, ms: 0 })],
]
