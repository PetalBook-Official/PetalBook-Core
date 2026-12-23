// The announcement whose text is open, asked for by the bar or a row of the notification center and drawn once, above
// the whole app (Announcements).
import { useSyncExternalStore } from 'react'

let open: string | null = null
const listeners = new Set<() => void>()
const set = (id: string | null) => {
  open = id
  listeners.forEach((l) => l())
}

export const openAnnouncement = (id: string) => set(id)
export const closeAnnouncement = () => set(null)
export const useOpenAnnouncement = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => open,
  )
