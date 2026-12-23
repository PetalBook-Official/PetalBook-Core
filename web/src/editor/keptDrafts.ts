// Texts typed in this browser that no server confirmed and that opening their page no longer offers: the page or its
// space is gone, or the person may only read it now. They are shown to their owner above everything (RescuedTexts), to
// copy or to let go; until then they stay stored. Those whose page can still be written are left for it to offer
// (draftRestore.ts), and one whose text the server turns out to have goes.

import { api, ApiError, spaceApi } from '@/api/client'
import type { SpaceInfo } from '@/api/types'
import { permissionsOf } from '@/lib/permissions'
import { offerKept } from '@/lib/rescuedText'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { composeFile, headerText } from '@/source/fileText'
import { clearDraftIf, type StoredDraft } from './draftStore'
import { planRestore } from './draftRestore'
import { draftToCreateInput } from './recoverDraft'

// `drafts` are of the person signed in (unsentDrafts); `wanted` says whether they still are. One request at a time, and
// none after one that got no answer: the next start of the app looks again.
export async function offerKeptDrafts(drafts: StoredDraft[], wanted: () => boolean): Promise<void> {
  try {
    const { spaces } = await api.spaces()
    for (const draft of drafts) {
      if (!wanted()) return
      if ((await isLeftOver(draft, spaces)) && wanted()) offer(draft)
    }
  } catch {
    // Not known now.
  }
}

async function isLeftOver(draft: StoredDraft, spaces: SpaceInfo[]): Promise<boolean> {
  const [, spaceId, pageId] = draft.id.split('/').map(decodeURIComponent)
  const space = spaces.find((s) => s.id === spaceId)
  // The list is of one organization: the space may be in another of the person's.
  if (!space) return missing(api.spaceTenant(spaceId))
  if (space.disabled) return false
  // (Over a quota a space is read only for a while: `erase` is the role's own.)
  if (!permissionsOf(space).erase) return true
  return missing(
    spaceApi(spaceId)
      .getPage(pageId)
      .then((page) => {
        const plan = planRestore(page, draft, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
        if ('dropLocal' in plan && plan.dropLocal) clearDraftIf(draft.id, draft.token)
      }),
  )
}

const missing = (asked: Promise<unknown>): Promise<boolean> =>
  asked.then(
    () => false,
    (e: unknown) => {
      if (e instanceof ApiError && e.code === 'not_found') return true
      throw e
    },
  )

function offer(draft: StoredDraft) {
  const { meta = {}, body } = draftToCreateInput(draft, docToMarkdown)
  offerKept({
    ref: draft.id,
    title: draft.fields.title,
    text: composeFile(headerText(meta), body ?? ''),
    at: draft.savedAt,
    discard: () => clearDraftIf(draft.id, draft.token),
  })
}
