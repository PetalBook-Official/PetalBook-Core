// Importing (docs/api.md, "Import"): one Markdown file, or the texts of a zip, as pages below a folder. Of a zip only
// what the fixtures' own zips have (../zip.ts); a file that no page refers to, that is empty or of a type
// that is not allowed is left out and named, as the server does.

import type { ImportReport, ImportSkipped } from '../../types.ts'
import { ALL, allows, extOf } from '../../../lib/fileTypes.ts'
import { attachmentTypesOf } from '../data/attachmentTypes.ts'
import { Refusal, type Route } from '../kit.ts'
import { tenantOfSpace } from '../places.ts'
import { readZip } from '../zip.ts'
import { addPage, spaceOf } from './files.ts'

export const importRoutes: Route[] = [
  [
    'POST',
    '/api/spaces/:space/import',
    (c): ImportReport => {
      const s = spaceOf(c)
      const raw = c.raw ?? new Uint8Array()
      const name = c.query.get('name') ?? ''
      // A zip is told by its signature; everything else is one Markdown file.
      const zip = raw[0] === 0x50 && raw[1] === 0x4b
      if (!zip && !/\.(md|markdown)$/i.test(name))
        throw new Refusal(400, 'invalid', `"${name}" is not a Markdown file (.md or .markdown), nor a zip`)
      const files = zip ? readZip(raw) : [{ name: name.replace(/\.\w+$/, '.md'), text: new TextDecoder().decode(raw) }]
      const pages = files.filter((f) => f.name.endsWith('.md'))
      if (!pages.length) throw new Refusal(400, 'invalid', 'the zip has no Markdown file (.md or .markdown)')
      const under = c.query.get('folder') ?? ''
      for (const f of pages) {
        const parts = f.name.split('/')
        const title = parts.pop()!.slice(0, -'.md'.length)
        addPage(c, s, [under, ...parts].filter(Boolean).join('/'), { title }, f.text)
      }
      const allowed = attachmentTypesOf(c.data, tenantOfSpace(s)) ?? [ALL]
      const skipped: ImportSkipped[] = []
      let taken = 0
      for (const f of files.filter((f) => !f.name.endsWith('.md'))) {
        // (Only a link written as the file's path from the page's own folder is seen here.)
        const page = pages.find((p) => {
          const folder = p.name.slice(0, p.name.lastIndexOf('/') + 1)
          return f.name.startsWith(folder) && p.text.includes(`](${f.name.slice(folder.length)})`)
        })?.name
        if (!page)
          skipped.push({
            path: f.name,
            reason: 'not a Markdown file and no page refers to it',
            code: 'not_referenced',
          })
        else if (!allows(allowed, extOf(f.name)))
          skipped.push({
            path: f.name,
            reason: `files of this type cannot be attached here; ${page} still refers to it as written`,
            code: 'file_type_not_allowed',
            page,
          })
        else if (!f.text)
          skipped.push({
            path: f.name,
            reason: 'an empty file cannot be an attachment',
            code: 'file_empty',
            page,
          })
        else taken++
      }
      return { pages: pages.length, files: taken, skipped }
    },
  ],
]
