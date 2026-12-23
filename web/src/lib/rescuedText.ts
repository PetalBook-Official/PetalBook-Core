// Text the person typed that nothing else holds: the browser cannot store it (storage is off, blocked or full) and
// the session ended, so the editor is about to be replaced by the sign-in page. It is kept here, in memory, for as
// long as this page is open: the sign-in page is a route of the same app and does not reload, so the text is still
// there to copy, and after signing in again. It is never written anywhere.

import { useSyncExternalStore } from 'react'

export interface RescuedText {
  // Which page it was typed on (the draft's reference), and when it was kept.
  ref: string
  title: string
  text: string
  at: number
}

let items: readonly RescuedText[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function rescueText(item: Omit<RescuedText, 'at'>): void {
  // One entry per page, the newest: the text of a page is its latest state, and an older one only hides it.
  if (items.some((x) => x.ref === item.ref && x.text === item.text && x.title === item.title)) return
  items = [...items.filter((x) => x.ref !== item.ref), { ...item, at: Date.now() }]
  emit()
}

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
