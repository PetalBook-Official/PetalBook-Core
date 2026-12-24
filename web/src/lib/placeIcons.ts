import { BookMarked, Building, Database, Server, type LucideIcon } from 'lucide-react'
import type { StorageMode } from '@/api/types'

// A repository of the person's own, wherever the app shows one: the settings' entry for syncing, the tour, the help menu
// and the place a space is stored at.
export const RepositoryIcon: LucideIcon = BookMarked

export const PLACE_ICON: Record<StorageMode, LucideIcon> = {
  server: Server,
  own: RepositoryIcon,
  tenant: Building,
  site: Database,
}
