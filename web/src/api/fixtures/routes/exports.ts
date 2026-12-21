// Exports and downloads (docs/api.md, "Exports and downloads"): the plan call. The download itself is a plain link the
// browser follows, which no test fetches, so only the plan is here. It counts the pages of the folder (or the one page),
// refuses what the server refuses (the policy, a folder with no pages, a format the thing does not have, an export being
// sent already) and answers a job for what is over the server's limits.

import type { ExportFormat, ExportPlan } from '../../types.ts'
import type { StoredPage } from '../data/model.ts'
import { Refusal, type Route } from '../kit.ts'
import { pageOf, spaceOf } from './files.ts'

// The server's limits on a streamed export; a test lowers them to see a job answered.
export const exportLimits = { files: 2000, bytes: 64 * 1024 * 1024 }

// Whether the person already has an export being sent: a test sets it to see the refusal.
let busy = false
export const setExportBusy = (on: boolean): void => {
  busy = on
}

const FORMATS: ExportFormat[] = ['md', 'html', 'site']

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
      return { mode, files: pages.length, bytes, type }
    },
  ],
]
