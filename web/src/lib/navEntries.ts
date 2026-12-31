// The five entries of the bar at the bottom of a phone (docs/design/apps.md §7.6): one list for the web's own bar and for
// a shell that draws it. The apps read the same file, so the entries, their order, words and icons are written once.
import { Bell, CircleUserRound, House, Plus, Search, type LucideIcon } from 'lucide-react'
import { pick, type ByContent } from '@/i18n/current'
import list from './navEntries.json'

export type NavId = 'home' | 'search' | 'new' | 'notifications' | 'me'
// The entries that are places, each with a root and a place of its own to come back to; the others are actions.
export type NavPlace = 'home' | 'notifications' | 'me'

export interface NavEntry {
  id: NavId
  order: number
  // The root of a place. Home's is the home of the space in use, where there is one.
  path?: string
  action?: 'search' | 'new'
  icon: { web: string; ios: string; android: string }
  label: ByContent<string>
}

export const NAV_ENTRIES: readonly NavEntry[] = [...(list as NavEntry[])].sort((a, b) => a.order - b.order)
export const NAV_ICONS: Record<string, LucideIcon> = { Bell, CircleUserRound, House, Plus, Search }
export const navLabel = (id: NavId): string => pick(NAV_ENTRIES.find((e) => e.id === id)!.label)
export const isNavId = (id: string): id is NavId => NAV_ENTRIES.some((e) => e.id === id)

export const NOTIFICATIONS_PATH = '/notifications'
export const ME_PATH = '/me'

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`)

// The entry an address of the app belongs to: whatever is not another's is Home's.
export function activeEntry(pathname: string): NavId {
  if (under(pathname, NOTIFICATIONS_PATH)) return 'notifications'
  if (under(pathname, ME_PATH) || under(pathname, '/settings') || under(pathname, '/admin')) return 'me'
  if (/^\/s\/[^/]+\/search\/?$/.test(pathname)) return 'search'
  return 'home'
}

// A document's own address, reading or editing (not its print view). On a phone such a page has Back and nothing else at
// the top left, and no bar at the bottom.
export const isDocumentPath = (pathname: string) => /^\/s\/[^/]+\/p\/[^/]+\/?$/.test(pathname)
// A folder's list, the top one too: Back alone on a phone as well, and the bar at the bottom stays.
export const isFolderPath = (pathname: string) => /^\/s\/[^/]+\/f(\/.*)?$/.test(pathname)
export const isHomePath = (pathname: string) => pathname === '/' || /^\/s\/[^/]+\/?$/.test(pathname)
// Where a phone's places begin: the gesture back leads to no page before them.
export const isFirstPath = (pathname: string) => isHomePath(pathname) || /^\/(notifications|me)\/?$/.test(pathname)
// A page with a way back in its bar on a phone: every one that no button of the bar at the bottom leads to.
export const isInnerPath = (pathname: string) =>
  !isFirstPath(pathname) && !/^(\/s\/[^/]+)?\/search\/?$/.test(pathname) && !/^\/admin(\/|$)/.test(pathname)
// These and the list of the settings: where Android's own back leads is said, whatever was pressed before.
export const isRootPath = (pathname: string) => isFirstPath(pathname) || /^\/settings\/?$/.test(pathname)
