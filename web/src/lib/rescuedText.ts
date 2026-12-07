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
  // The same text of the same page twice is one.
  if (items.some((x) => x.ref === item.ref && x.text === item.text)) return
  items = [...items, { ...item, at: Date.now() }]
  emit()
}

export function dismissRescued(item: RescuedText): void {
  items = items.filter((x) => x !== item)
  emit()
}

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
