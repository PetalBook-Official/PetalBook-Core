// A save of a page's header alone (the cover, the icon and its colour, and whatever is set that way later), made in
// this tab while an editor may be open on the page. The one way such a save is made, so the pickers cannot drift
// apart in how they treat the person's typing.

import { ApiError, type SpaceApi } from '@/api/client'
import type { Page, PageMeta } from '@/api/types'
import { announcePageSaved } from '@/lib/pageEvents'
import { holdSaves, sameData, type HeaderSaved } from './saveController'

// Sets `keys` of the page's header with `edit` (which changes the meta it is given) on the file as it is now, and tells
// the editor open on the page which keys changed, and on what file (see EditorSession's onPageSaved):
// - the editor's text is stored first and its stores wait meanwhile (holdSaves), so nothing typed is part of the save,
//   nothing typed is shown to the person as someone else's change, and no store crosses the save;
// - the page is read afresh, so nothing saved elsewhere is written over; a file that moved on between that read and
//   the write (the server's own commit of a draft, say) is read again and the save made once more, and a second
//   refusal is the caller's to show;
// - the announcement carries the draft the server holds after the save: the answer to a save has none, and the server
//   leaves the person's draft as it was (docs/api.md), on the old file now. Without it the editor's draft would look
//   gone, and the action like someone else's change. A draft that is not the editor's own (another device's) is
//   still told as it is, and met as a change made elsewhere.
export async function saveHeaderKeys(
  client: Pick<SpaceApi, 'getPage' | 'savePage'>,
  space: string,
  id: string,
  keys: readonly string[],
  edit: (meta: PageMeta) => void,
): Promise<Page> {
  const release = await holdSaves(space, id)
  let told: HeaderSaved | undefined
  try {
    for (let attempt = 0; ; attempt++) {
      const { draft, ...file } = await client.getPage(id)
      const meta: PageMeta = { ...file.meta }
      edit(meta)
      let saved: Page
      try {
        saved = await client.savePage(id, { baseRev: file.rev, meta, body: file.body })
      } catch (e) {
        if (attempt === 0 && e instanceof ApiError && e.status === 409) continue
        throw e
      }
      // A save that wrote exactly the draft makes it the file: the server has no draft left then.
      const kept = draft && !(draft.body === saved.body && sameData(draft.meta, saved.meta)) ? draft : undefined
      const now: Page = kept ? { ...saved, draft: { ...kept, stale: kept.baseRev !== saved.rev } } : saved
      const change = { kind: 'keys', keys } as const
      announcePageSaved(space, now, change)
      // An editor left meanwhile is not listening any more: it takes the save in when let go.
      told = { page: now, change }
      return now
    }
  } finally {
    release(told)
  }
}
