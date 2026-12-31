// Addresses inside the app. A space id is the first segment after `/s/`, so a
// link or a reload keeps the space.

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export function spaceUrls(space: string) {
  const base = `/s/${encodeURIComponent(space)}`
  return {
    base,
    // The space's home page.
    home: () => `${base}/`,
    recent: () => `${base}/recent`,
    folder: (path: string) => (path === '' ? `${base}/f` : `${base}/f/${encodePath(path)}`),
    tag: (tag: string) => `${base}/t/${encodePath(tag)}`,
    // Every folder of the space, to find one by its path.
    allFolders: () => `${base}/folders`,
    // Every tag of the space, to find, sort and manage.
    tags: (sort = '') => (sort === '' ? `${base}/tags` : `${base}/tags?sort=${encodeURIComponent(sort)}`),
    // The print view of a page: the page alone, to print it or save it as a PDF.
    print: (id: string) => `${base}/p/${encodeURIComponent(id)}/print`,
    // With an anchor, the heading of the page the address scrolls to.
    page: (id: string, anchor = '') =>
      `${base}/p/${encodeURIComponent(id)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`,
    // The check page: what is wrong with the files of the space.
    check: (kind = '') => (kind === '' ? `${base}/check` : `${base}/check?kind=${encodeURIComponent(kind)}`),
    import: (folder = '') => (folder === '' ? `${base}/import` : `${base}/import?folder=${encodeURIComponent(folder)}`),
    search: (q: string) => `${base}/search?q=${encodeURIComponent(q)}`,
  }
}
export type SpaceUrls = ReturnType<typeof spaceUrls>

// The page that lists every space of the person, to find one and to pin it.
export const ALL_SPACES_PATH = '/spaces'

// The administration (administrators only, accounts mode): its own pages, kept apart from the personal settings. The
// address is `/admin/<section>/<tab>`: a section is an item of the sidebar and a tab one of its pages. A person has a
// page of their own, `/admin/user/<id>/<tab>`.
export const ADMIN_SECTIONS = [
  'home',
  'statistics',
  'users',
  'groups',
  'roles',
  'spaces',
  'storage',
  'exports',
  'security',
  'mail',
  'push',
  'daily',
  'links',
  'settings',
  'tenants',
  'audit',
  'reports',
  'announcements',
  'feedback',
  'status',
] as const
export type AdminSection = (typeof ADMIN_SECTIONS)[number]
export const isAdminSection = (v: unknown): v is AdminSection => ADMIN_SECTIONS.some((s) => s === v)

// With `scope` the address is in the console of that tenant (`/admin/t/<id>/...`, 3.6 step c); without it, the whole
// site's.
const adminBase = (scope?: string | null) => (scope ? `/admin/t/${encodeURIComponent(scope)}` : '/admin')
export function adminPath(section?: AdminSection, tab?: string, scope?: string | null): string {
  const base = adminBase(scope)
  // The home is the console's own address.
  if (!section || section === 'home') return base
  return tab ? `${base}/${section}/${tab}` : `${base}/${section}`
}
export const adminUserPath = (id: string, tab?: string, scope?: string | null): string =>
  `${adminBase(scope)}/user/${encodeURIComponent(id)}${tab ? `/${tab}` : ''}`
// A tenant's own page, in the site's console: `/admin/tenants/<id>/<tab>`.
export const adminTenantPath = (id: string, tab?: string): string =>
  `/admin/tenants/${encodeURIComponent(id)}${tab ? `/${tab}` : ''}`
