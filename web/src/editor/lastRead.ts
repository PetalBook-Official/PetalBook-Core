// What was last read of the pages that were left with text the server does not have, as long as the app runs: with the
// text this device keeps, such a page can be opened again while nothing answers (components/editor/unreadPage.ts). It is
// no store of pages: one whose text has gone out is not needed any more.

import type { Page } from '@/api/types'
import { onDraftChange } from './draftStore'
import { unsentPages } from './unsentPages'

export interface LastRead {
  // The kept text it was left with.
  token: string
  page: Page
  // The body that text is on: the file's, or that of the draft the server had.
  body: string
}

// Of more than so many, those go whose text is not here any more: another window sent it.
const MOST = 20
const left = new Map<string, LastRead>()

export function noteLeft(ref: string, was: LastRead): void {
  left.delete(ref)
  left.set(ref, was)
  if (left.size <= MOST) return
  const mine = ref.slice(0, ref.indexOf('/') + 1)
  const isUnsent = unsentPages(decodeURIComponent(mine.slice(0, -1)))
  if (isUnsent) for (const r of left.keys()) if (r.startsWith(mine) && !isUnsent(r)) left.delete(r)
}
export const lastRead = (ref: string): LastRead | undefined => left.get(ref)

onDraftChange((ref, what) => {
  if (what === null || (what !== 'reached' && what.confirmed !== undefined)) left.delete(ref)
})
