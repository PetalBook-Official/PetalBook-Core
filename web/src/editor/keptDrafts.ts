// Texts typed in this browser that no server confirmed and that opening their page no longer offers: the page or its
// space is gone, or the person may only read it now. They are shown to their owner above everything (RescuedTexts), to
// copy or to let go; until then they stay stored. Those whose page can still be written are left for it to offer
// (draftRestore.ts), and one whose text the server turns out to have goes.

import { api, ApiError, spaceApi } from '@/api/client'
import { permissionsOf } from '@/lib/permissions'
import { offerKept } from '@/lib/rescuedText'
import { docToMarkdown, markdownToDoc, type DocJSON } from '@/markdown'
import { composeFile, headerText } from '@/source/fileText'
import type { Page, SpaceInfo } from '@/api/types'
import { clearDraftIf, clearHeld, sharedPageOf, type StoredDraft } from './draftStore'
import { planRestore } from './draftRestore'
import { draftToCreateInput } from './recoverDraft'

// `drafts` are of the person signed in (unsentDrafts); `wanted` says whether they still are. One request at a time, and
// a refusal is this check's alone (`quiet`): it may be of another organization than the one on screen. One draft that
// cannot be checked says nothing of the next, but nothing more is asked once the server is not reached, the session is
// over or it says that it is too much: the next start of the app looks again.
export async function offerKeptDrafts(drafts: StoredDraft[], wanted: () => boolean): Promise<void> {
  try {
    const { spaces } = await api.spaces(undefined, true)
    for (const draft of drafts) {
      if (!wanted()) return
      try {
        if ((await isLeftOver(draft, spaces)) && wanted()) offer(draft)
      } catch (e) {
        if (e instanceof ApiError && [0, 401, 426, 429].includes(e.status)) return
      }
    }
  } catch {
    // Not known now.
  }
}

async function isLeftOver(draft: StoredDraft, spaces: SpaceInfo[]): Promise<boolean> {
  const [, spaceId, pageId] = draft.id.split('/').map(decodeURIComponent)
  const shared = sharedPageOf(pageId)
  // Of a page that is shared: as long as it can be edited, it offers the draft itself.
  if (shared !== null) {
    let left = false
    const gone = await missing(
      api.sharedPage(spaceId, shared).then((page) => {
        if (!('access' in page) || page.access !== 'edit') left = true
      }),
    )
    return gone || left
  }
  const space = spaces.find((s) => s.id === spaceId)
  // The list is of one organization: the space may be in another of the person's.
  if (!space) return missing(api.spaceTenant(spaceId, undefined, true))
  if (space.disabled) return false
  // (Over a quota a space is read only for a while: `erase` is the role's own.)
  const writes = permissionsOf(space).erase
  // Its page offers only what it can read.
  let left = false
  const gone = await missing(
    spaceApi(spaceId)
      .getPage(pageId, undefined, true)
      .then((page) => {
        // One page of a space that is only read can still be theirs to edit.
        if (!writes && page.pageAccess?.access !== 'edit') {
          left = true
          return
        }
        try {
          if (serverHas(page, draft)) clearDraftIf(draft.id, draft.token)
        } catch {
          left = true
        }
      }),
  )
  return gone || left
}

// Throws for a text this version cannot read.
function serverHas(page: Page, draft: StoredDraft): boolean {
  const plan = planRestore(page, draft, docToMarkdown, (md) => docToMarkdown(markdownToDoc(md)))
  return 'dropLocal' in plan && plan.dropLocal
}

// The texts beside the one `page` was opened with (draftsToOpen): shown to copy, but for those the server has.
export function offerOthers(page: Page, drafts: StoredDraft[]): void {
  for (const draft of drafts) {
    let has = false
    try {
      has = serverHas(page, draft)
    } catch {
      // Its words are shown.
    }
    if (has) clearDraftIf(draft.id, draft.token)
    else offer(draft)
  }
}

const missing = (asked: Promise<unknown>): Promise<boolean> =>
  asked.then(
    () => false,
    (e: unknown) => {
      if (e instanceof ApiError && e.code === 'not_found') return true
      throw e
    },
  )

// The body as Markdown, or, of a document this version cannot write as that, the words in it.
function readable(doc: DocJSON): string {
  try {
    return docToMarkdown(doc)
  } catch {
    return wordsOf(doc).trim()
  }
}

function wordsOf(node: DocJSON): string {
  if (typeof node?.text === 'string') return node.text
  const inside = Array.isArray(node?.content) ? node.content : []
  // What has nothing inside may say it in its attributes (a formula, the address of a picture).
  if (inside.length === 0)
    return Object.values(node?.attrs ?? {})
      .filter((v) => typeof v === 'string')
      .join(' ')
  const inline = inside.some((x) => typeof x?.text === 'string')
  return inside.map(wordsOf).join(inline ? '' : '\n\n')
}

export function offer(draft: StoredDraft) {
  const { meta = {}, body } = draftToCreateInput(draft, readable)
  offerKept({
    ref: draft.id,
    title: draft.fields.title,
    text: composeFile(headerText(meta), body ?? ''),
    at: draft.savedAt,
    discard: () => clearHeld(draft.id, draft.token),
  })
}
