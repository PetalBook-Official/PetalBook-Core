// Importing a zip (docs/api.md, "Import"): the texts of a zip as pages below a folder. Only what the fixtures' own zips
// have (../zip.ts); a file that is no page is left out and named, as the server does with one no page refers to.

import type { ImportReport } from '../../types.ts'
import { Refusal, type Route } from '../kit.ts'
import { readZip } from '../zip.ts'
import { addPage, spaceOf } from './files.ts'

export const importRoutes: Route[] = [
  [
    'POST',
    '/api/spaces/:space/import',
    (c): ImportReport => {
      const s = spaceOf(c)
      const files = readZip(c.raw ?? new Uint8Array())
      const pages = files.filter((f) => f.name.endsWith('.md'))
      if (!pages.length) throw new Refusal(400, 'invalid', 'the zip has no Markdown file (.md or .markdown)')
      const under = c.query.get('folder') ?? ''
      for (const f of pages) {
        const parts = f.name.split('/')
        const title = parts.pop()!.slice(0, -'.md'.length)
        addPage(c, s, [under, ...parts].filter(Boolean).join('/'), { title }, f.text)
      }
      const skipped = files
        .filter((f) => !f.name.endsWith('.md'))
        .map((f) => ({ path: f.name, reason: 'no page refers to it' }))
      return { pages: pages.length, files: 0, skipped }
    },
  ],
]
