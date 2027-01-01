// A second page made of one that is open: its text and header as they are now, typed and not yet saved too, in the same
// folder, where its attachments and links are found as before.

import type { CreatePageInput, PageMeta } from '@/api/types'
import { t } from '@/i18n'
import { cleanFields, type Fields } from './saveController'

// Its own id and date, and not public; nor the copy of a conflict, which the first page may be.
const LEFT_OUT = new Set(['id', 'created', 'publish', 'slug', 'conflict_of'])

export function copyInput(folder: string, fields: Fields, header: PageMeta, body: string): CreatePageInput {
  const f = cleanFields(fields)
  const meta: PageMeta = {}
  if (f.title) meta.title = t.pageMenu.copyTitle(f.title)
  if (f.subtitle) meta.subtitle = f.subtitle
  if (f.source.length) meta.source = f.source
  if (f.tags.length) meta.tags = f.tags
  for (const [k, v] of Object.entries(f.others ?? header))
    if (!LEFT_OUT.has(k) && !['title', 'subtitle', 'source', 'tags'].includes(k)) meta[k] = v
  // No template: the folder's own would be put in the place of the text.
  return { folder, meta, body, template: '' }
}
