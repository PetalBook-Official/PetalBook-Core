// Text the person typed that nothing else holds: the browser cannot store it (storage is off, blocked or full) and
// the session ended, or the editor was left and the server did not take it. It is kept here, in memory, for as
// long as this page is open: the sign-in page is a route of the same app and does not reload, so the text is still
// there to copy, and after signing in again. It is never written anywhere.
//
// Beside those, the drafts this browser does hold whose page is gone (editor/keptDrafts): those have `discard`.

import { useSyncExternalStore } from 'react'

export interface RescuedText {
  // Which page it was typed on (the draft's reference), and when it was kept.
  ref: string
  title: string
  text: string
  at: number
  // The browser holds this one, and this removes it there. Without it the text is only here.
  discard?: () => void
}

let items: readonly RescuedText[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

type Words = Pick<RescuedText, 'title' | 'text'>
const holds = (a: Words, b: Words) => a.title === b.title && a.text.includes(b.text.trim())

export function rescueText(item: Pick<RescuedText, 'ref' | 'title' | 'text'>): void {
  // A page can be rescued more than once, with other words each time (left, opened again, left again): each text stays
  // until the person lets it go, but one that another holds whole says nothing more.
  const samePage = (x: RescuedText) => !x.discard && x.ref === item.ref
  if (items.some((x) => samePage(x) && holds(x, item))) return
  // (`at` tells the entries apart.)
  const at = Math.max(Date.now(), ...items.map((x) => x.at + 1))
  items = [...items.filter((x) => !(samePage(x) && holds(item, x))), { ...item, at }]
  emit()
}

export function offerKept(item: Required<RescuedText>): void {
  // (The same one can have been put under another key meanwhile: editor/draftStore.)
  const same = (x: RescuedText) => x.ref === item.ref || (x.at === item.at && x.text === item.text)
  items = [...items.filter((x) => !x.discard || !same(x)), item]
  emit()
}

// Takes it off the screen. (One the browser holds is stored still: see `discard`.)
export function dismissRescued(item: RescuedText): void {
  items = items.filter((x) => x !== item)
  emit()
}

// Whether the text was typed by this person (the reference starts with whose it is, editor/draftStore).
export const ownerIs = (item: RescuedText, userId: string): boolean =>
  item.ref.startsWith(`${encodeURIComponent(userId)}/`)

export const rescuedTexts = (): readonly RescuedText[] => items

export function useRescuedTexts(): readonly RescuedText[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => items,
  )
}
