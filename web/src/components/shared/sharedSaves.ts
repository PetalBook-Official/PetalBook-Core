// A page that is shared, as the save controller knows a page (editor/saveController): the same drafts, conflicts and
// merges, on the routes of a page that stands alone (docs/api.md, "Editing a page that is shared"). Of the header there
// is the title.

import { api, ApiError } from '@/api/client'
import type { DraftInput, Page, PageDraft, SharedDraft, SharedPage } from '@/api/types'
import type { DraftApi } from '@/editor/saveController'

const draftOf = ({ title, ...d }: SharedDraft): PageDraft => ({ ...d, meta: metaOf(title) })
const metaOf = (title: string) => (title ? { title } : {})

export function asPage(p: SharedPage): Page {
  return {
    id: p.id,
    path: '',
    folder: '',
    rev: p.rev,
    updated: p.updated,
    meta: metaOf(p.title),
    body: p.body,
    ...(p.textRev !== undefined ? { textRev: p.textRev } : {}),
    ...(p.merged ? { merged: p.merged } : {}),
    ...(p.draft ? { draft: draftOf(p.draft) } : {}),
    ...(p.committed ? { committed: p.committed } : {}),
  }
}

// A conflict answers in the shape of these routes too.
function asConflict(e: unknown): unknown {
  if (!(e instanceof ApiError) || e.code !== 'conflict' || !e.body) return e
  const { current, draft, committed } = e.body as {
    current?: SharedPage
    draft?: SharedDraft | null
    committed?: SharedPage['committed']
  }
  if (!current) return e
  const page = asPage({ ...current, ...(committed ? { committed } : {}) })
  return new ApiError(e.status, e.code, e.message, page, e.retryAfter, draft ? draftOf(draft) : draft)
}

const asked = <T>(call: Promise<T>): Promise<T> =>
  call.catch((e: unknown) => {
    throw asConflict(e)
  })

// `mayTitle`: whether the title is theirs to give; else it is not sent.
export function sharedDrafts(space: string, mayTitle: () => boolean): DraftApi {
  return {
    putDraft: (id, { meta, ...rest }: DraftInput, opts) =>
      asked(
        api.putSharedDraft(
          space,
          id,
          { ...rest, ...(mayTitle() ? { title: typeof meta.title === 'string' ? meta.title : '' } : {}) },
          opts,
        ),
      ),
    deleteDraft: (id, version, rev) => asked(api.deleteSharedDraft(space, id, version, rev)),
    commit: (id, version) => asked(api.commitSharedPage(space, id, version).then(asPage)),
    getPage: async (id) => {
      const p = await api.sharedPage(space, id)
      if (!('rev' in p)) throw new Error('the page is not read here any more')
      return asPage(p)
    },
  }
}
