import { isAdminSection, type AdminSection } from '@/lib/urls'

// What a console page looks like before it is there: whether it has a strip of tabs, what fills it, and whether its
// content uses the room. The frame itself is one width for every page; `wide` says whether the content fills it or keeps the
// readable width (a form, a detail). The loading shape of a page that is
// not there yet (AdminPagePlaceholder) takes the whole shape from `shapeOfPath`, which reads the address alone. Kept out
// of adminNav, whose pages are a chunk of their own, so the gate in front of the console can read it. A test holds the
// table below to the navigation.
export interface AdminShape {
  tabs: boolean
  // The overview's figures, a list or table with its filters, a form of rows of settings, the settings in groups, or a card of steps.
  content: 'cards' | 'table' | 'form' | 'settings' | 'steps'
  wide: boolean
  // The first page has a primary action at the end of the header (a button to add what the page lists).
  actions: boolean
  // The page of one person or one tenant: a way back above the header, and a picture before the title.
  detail: boolean
  // The bar saying that the console acts beyond the person's own rights (a site administrator in one tenant's console,
  // `/admin/t/<tenant>/…`) sits above everything. The address does not say it (the list of scopes does): the shape of an address has none, and
  // AdminRoute sets it only once the list is known, so a bar is never drawn and then taken away.
  scoped?: boolean
}

// The pages of the section of organizations; any other word after it is an organization's id.
export const TENANTS_TABS: readonly string[] = ['tenants', 'plans', 'domains', 'settings']

export const SECTION_SHAPE: Record<AdminSection, AdminShape> = {
  home: { tabs: false, content: 'cards', wide: true, actions: false, detail: false },
  statistics: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
  users: { tabs: true, content: 'table', wide: true, actions: true, detail: false },
  groups: { tabs: false, content: 'table', wide: true, actions: true, detail: false },
  roles: { tabs: false, content: 'table', wide: false, actions: false, detail: false },
  spaces: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
  storage: { tabs: true, content: 'form', wide: true, actions: false, detail: false },
  exports: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
  security: { tabs: true, content: 'form', wide: false, actions: false, detail: false },
  mail: { tabs: true, content: 'steps', wide: false, actions: false, detail: false },
  push: { tabs: false, content: 'form', wide: false, actions: false, detail: false },
  daily: { tabs: true, content: 'form', wide: true, actions: false, detail: false },
  links: { tabs: true, content: 'table', wide: true, actions: true, detail: false },
  settings: { tabs: true, content: 'settings', wide: true, actions: false, detail: false },
  tenants: { tabs: true, content: 'table', wide: true, actions: true, detail: false },
  audit: { tabs: true, content: 'table', wide: true, actions: true, detail: false },
  reports: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
  announcements: { tabs: false, content: 'table', wide: true, actions: true, detail: false },
  feedback: { tabs: true, content: 'table', wide: true, actions: false, detail: false },
  status: { tabs: true, content: 'form', wide: true, actions: false, detail: false },
}

// The page of one person or one tenant: its own header and tabs, then what it shows, in the readable width.
export const DETAIL_SHAPE: AdminShape = { tabs: true, content: 'cards', wide: false, actions: true, detail: true }

// A page of a section that is not what its section's other pages are (the daily text's sources are a table, its settings
// a form), by `section/page` in the address.
const PAGE_CONTENT: Record<string, AdminShape['content']> = {
  'users/settings': 'form',
  'spaces/settings': 'form',
  'storage/settings': 'form',
  'exports/settings': 'form',
  'statistics/settings': 'form',
  'security/settings': 'form',
  'mail/settings': 'form',
  'links/settings': 'form',
  'audit/settings': 'form',
  'reports/settings': 'form',
  'feedback/settings': 'form',
  'tenants/settings': 'form',
  'daily/sources': 'table',
  'audit/places': 'form',
  'status/jobs': 'table',
}

// A section as the console draws it: the strip shows when it has more than one page, and the frame is as wide as its
// widest page needs.
export function shapeOfSection(key: AdminSection, tabs: readonly { wide?: boolean }[]): AdminShape {
  return { ...SECTION_SHAPE[key], tabs: tabs.length > 1, wide: tabs.some((t) => t.wide) }
}

// The shape of `/admin/[t/<tenant>/]<section>/<page>`; an address that is no section is the overview.
export function shapeOfPath(pathname: string): AdminShape {
  const parts = pathname
    .split('/')
    .filter(Boolean)
    .slice(1)
    .map((s) => decodeURIComponent(s))
  const scoped = parts[0] === 't' && parts[1] !== undefined
  const [first, second] = scoped ? parts.slice(2) : parts
  const shape =
    (first === 'user' && second !== undefined) ||
    (first === 'tenants' && second !== undefined && !TENANTS_TABS.includes(second))
      ? DETAIL_SHAPE
      : SECTION_SHAPE[isAdminSection(first) ? first : 'home']
  const content = first !== undefined && second !== undefined ? PAGE_CONTENT[`${first}/${second}`] : undefined
  if (content !== undefined) return { ...shape, content }
  // Whether the bar of a scope is there is not in the address (the list of scopes says it): the shape has none, and the
  // console adds it only once it is known.
  return shape
}
