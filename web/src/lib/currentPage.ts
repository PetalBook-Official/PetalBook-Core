// The page being read, as its editor holds it right now (its folder and the title as typed): the sidebar follows a
// move or a rename at once, without a read of the page, which the cache keeps as it was loaded.
import { useSyncExternalStore } from 'react'

export interface CurrentPage {
  id: string
  folder: string
  label: string
  icon?: string
  color?: string
  // From the editor of the page (what is typed), not from the page as it was loaded.
  live?: boolean
}

let current: CurrentPage | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const same = (a: CurrentPage, b: CurrentPage) =>
  a.id === b.id && a.folder === b.folder && a.label === b.label && a.icon === b.icon && a.color === b.color

export function publishCurrentPage(page: CurrentPage): void {
  if (current && same(current, page)) return
  current = page
  emit()
}

export function clearCurrentPage(id: string): void {
  if (current?.id !== id) return
  current = null
  emit()
}

export function useEditorPage(): CurrentPage | null {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => void listeners.delete(notify)
    },
    () => current,
  )
}
