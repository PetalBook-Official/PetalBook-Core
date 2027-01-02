// A page that no longer exists on the server may still have a local draft: text
// typed and never saved. Offer to keep it as a new page.

import type { CreatePageInput, Page, PageDraft, PageMeta } from '@/api/types'
import type { DocJSON } from '@/markdown'
import { browserStorage, clearHeld, type KeyValueStorage, type StoredDraft } from './draftStore'
import { cleanFields } from './saveController'

export function draftToCreateInput(draft: StoredDraft, toMarkdown: (doc: DocJSON) => string): CreatePageInput {
  const f = cleanFields(draft.fields)
  const meta: PageMeta = {}
  if (f.title) meta.title = f.title
  if (f.subtitle) meta.subtitle = f.subtitle
  if (f.source.length) meta.source = f.source
  if (f.tags.length) meta.tags = f.tags
  // The server gives the new page its own id and creation date. Then the rest of the header, the draft's own when it changed it, else the
  // file's as it was when the draft was written.
  for (const [k, v] of Object.entries(f.others ?? draft.header ?? {}))
    if (!(k in meta) && k !== 'id' && k !== 'created') meta[k] = v
  // The draft does not remember a folder: the new page goes to the root.
  return {
    folder: '',
    meta,
    body: draft.bodyText ?? (draft.bodyJson ? toMarkdown(draft.bodyJson) : (draft.under ?? '')),
  }
}

// The same of a draft the server kept of a page that is gone.
export function serverDraftToCreateInput(draft: PageDraft): CreatePageInput {
  const meta: PageMeta = {}
  for (const [k, v] of Object.entries(draft.meta)) if (k !== 'id' && k !== 'created') meta[k] = v
  return { folder: '', meta, body: draft.body }
}

// The draft is removed only after the new page exists, so a failed attempt
// loses nothing.
export async function recoverDraft(
  id: string,
  draft: StoredDraft,
  deps: {
    create: (input: CreatePageInput) => Promise<Page>
    toMarkdown: (doc: DocJSON) => string
    storage?: KeyValueStorage | null
  },
): Promise<Page> {
  const page = await deps.create(draftToCreateInput(draft, deps.toMarkdown))
  // Not what another tab wrote meanwhile.
  clearHeld(id, draft.token, deps.storage === undefined ? browserStorage() : deps.storage)
  return page
}
