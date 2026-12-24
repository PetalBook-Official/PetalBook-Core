// The announcement whose text is open, asked for by the bar or a row of the notification center and drawn once, above
// the whole app (Announcements).
import { useSyncExternalStore } from 'react'
import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'

// What the bar or the row already knows of it: the dialog opens with this, not with a stand-in that changes.
export interface Asked {
  id: string
  title: string
  level: AnnouncementKind
  color: AnnouncementColor
  at?: string
}

let open: Asked | null = null
const listeners = new Set<() => void>()
const set = (next: Asked | null) => {
  open = next
  listeners.forEach((l) => l())
}

export const openAnnouncement = (asked: Asked) => set(asked)
export const closeAnnouncement = () => set(null)
export const useOpenAnnouncement = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => open,
  )
