import type { AdminSection } from '@/lib/urls'

// Where the console's former addresses lead. Settings were a section of their own, in groups, and sign-in's settings were a
// page; links, bookmarks and one address the server writes (`/admin/settings/signin`, after a test
// of a sign-in provider) still name them. The rest of the query is kept.

type To = readonly [section: AdminSection, tab: string]

// The old page of a group: at the site, and in an organization's console.
const PAGES: Record<string, readonly [To, To]> = {
  features: [
    ['tenants', 'settings'],
    ['spaces', 'settings'],
  ],
  limits: [
    ['users', 'settings'],
    ['users', 'settings'],
  ],
  login: [
    ['security', 'settings'],
    ['security', 'settings'],
  ],
  storage: [
    ['storage', 'settings'],
    ['storage', 'settings'],
  ],
  people: [
    ['users', 'settings'],
    ['users', 'settings'],
  ],
  records: [
    ['audit', 'settings'],
    ['audit', 'settings'],
  ],
  signin: [
    ['security', 'providers'],
    ['security', 'sso'],
  ],
  scim: [
    ['tenants', 'settings'],
    ['security', 'scim'],
  ],
  captcha: [
    ['security', 'captcha'],
    ['security', 'captcha'],
  ],
  welcome: [
    ['users', 'welcome'],
    ['users', 'welcome'],
  ],
  hosts: [
    ['tenants', 'settings'],
    ['settings', 'hosts'],
  ],
  mail: [
    ['mail', 'settings'],
    ['settings', 'mail'],
  ],
  daily: [
    ['daily', 'settings'],
    ['settings', 'daily'],
  ],
  secrets: [
    ['status', 'secrets'],
    ['settings', 'secrets'],
  ],
}

// A link that named a category of the settings.
const CATEGORIES: Record<string, readonly [To, To]> = {}
const group = (site: To, org: To, names: string) => {
  for (const name of names.split(' ')) CATEGORIES[name] = [site, org]
}
const same = (to: To, names: string) => group(to, to, names)
same(['users', 'settings'], 'registration users people admin language accounts groups quota')
group(['tenants', 'settings'], ['users', 'settings'], 'orgCreation tenants')
group(['tenants', 'settings'], ['security', 'sso'], 'domains')
group(['tenants', 'settings'], ['spaces', 'settings'], 'features')
same(['spaces', 'settings'], 'publishing sharing recycle offline')
same(['storage', 'settings'], 'storage cache files attachments drop connections')
same(['exports', 'settings'], 'exports')
same(['security', 'settings'], 'signin sessions apps captcha thirdParty tokens')
group(['status', 'settings'], ['security', 'settings'], 'rate limits outbound jobs')
group(['mail', 'settings'], ['settings', 'mail'], 'mail todos')
group(['daily', 'settings'], ['settings', 'daily'], 'daily')
group(['links', 'settings'], ['settings', 'general'], 'legal')
same(['reports', 'settings'], 'moderation')
group(['feedback', 'settings'], ['feedback', 'settings'], 'feedback')
group(['statistics', 'settings'], ['settings', 'general'], 'usage')
same(['audit', 'settings'], 'audit')
same(['users', 'welcome'], 'welcome')

// Where a former page of the storage section is now, and what opens its part there.
const STORAGE: Record<string, readonly [tab: string, name: string, value: string]> = {
  rules: ['settings', 'setting', 'storage.remotes.scope'],
  budget: ['usage', 'open', 'budget'],
  site: ['connections', 'open', 'site'],
  bucket: ['connections', 'open', 'bucket'],
}

// An organization's storage pages that are parts of the ones the site has too.
const ORG_STORAGE: Readonly<Record<string, string>> = {
  waits: 'usage',
  moves: 'pending',
  github: 'connections',
  target: 'connections',
}

const UNKNOWN: readonly [To, To] = [
  ['users', 'settings'],
  ['settings', 'general'],
]

export interface NewAddress {
  section: AdminSection
  tab: string
  // With its `?`, or empty.
  search: string
  // One organization's page at the site (`/admin/tenants/<id>/settings`), in place of `section` and `tab`.
  tenant?: string
}

// The tab of an organization's page at the site, and the part of its settings, that hold what a page of its console
// does: its mail (to-dos' messages among it), daily text, sign-in by domain and captcha have tabs of their own.
const OWN_TABS: Readonly<Record<string, string>> = {
  'settings/mail': 'mail',
  'settings/daily': 'daily',
  'security/sso': 'signin',
  'security/captcha': 'captcha',
}
function onOrganization([section, tab]: To, q: URLSearchParams): string {
  const own = OWN_TABS[`${section}/${tab}`]
  if (own) {
    q.delete('group')
    return own
  }
  q.set('group', tab === 'secrets' ? 'secrets' : section === 'settings' || section === 'status' ? 'general' : section)
  return 'settings'
}

const written = (q: URLSearchParams) => (q.size > 0 ? `?${q.toString()}` : '')

// The new address of an old one, or null where the address is not an old one. `site`: the console is the whole site's.
// `asDefault`: the default organization's, whose section of settings is the one page.
export function newAddress(
  section: string | undefined,
  tab: string | undefined,
  search: string,
  { site, asDefault = false }: { site: boolean; asDefault?: boolean },
): NewAddress | null {
  const q = new URLSearchParams(search)
  if (section === 'security' && tab === 'signin')
    return { section: 'security', tab: site ? 'settings' : 'sso', search: written(q) }
  // Pages of the storage section that are now parts of other pages. (An organization never had them.)
  if (section === 'storage' && site && tab !== undefined && Object.hasOwn(STORAGE, tab)) {
    const [to, name, value] = STORAGE[tab]!
    q.set(name, value)
    return { section: 'storage', tab: to, search: written(q) }
  }
  if (section === 'storage' && !site && tab !== undefined && Object.hasOwn(ORG_STORAGE, tab))
    return { section: 'storage', tab: ORG_STORAGE[tab]!, search: written(q) }
  if (section !== 'settings' || asDefault) return null
  const category = q.get('category') ?? q.get('tenantCategory')
  const organization = site ? q.get('tenant') : null
  const old = tab === undefined || tab === 'settings' || Object.hasOwn(PAGES, tab)
  // In an organization's console four of the pages keep their addresses.
  const stands = !site && (tab === 'hosts' || tab === 'mail' || tab === 'daily' || tab === 'secrets')
  if (!old || (stands && category === null)) return null
  const pair =
    category !== null
      ? Object.hasOwn(CATEGORIES, category)
        ? CATEGORIES[category]!
        : UNKNOWN
      : tab !== undefined && tab !== 'settings'
        ? PAGES[tab]!
        : UNKNOWN
  const to = pair[site ? 0 : 1]
  for (const name of ['category', 'tenantCategory', 'tenant']) q.delete(name)
  if (organization) {
    const part = onOrganization(pair[1], q)
    return { section: 'tenants', tab: part, search: written(q), tenant: organization }
  }
  return { section: to[0], tab: to[1], search: written(q) }
}

// The same for an organization's page at the site, whose strip was by the old groups.
export function newTenantAddress(search: string): { tab: string; search: string } | null {
  const q = new URLSearchParams(search)
  const category = q.get('tenantCategory') ?? q.get('category')
  const asked = q.get('group')
  const old = asked !== null && ['features', 'limits', 'login', 'people', 'records'].includes(asked)
  if (category === null && !old) return null
  const pair =
    category !== null ? (Object.hasOwn(CATEGORIES, category) ? CATEGORIES[category]! : UNKNOWN) : PAGES[asked!]!
  q.delete('category')
  q.delete('tenantCategory')
  const part = onOrganization(pair[1], q)
  return { tab: part, search: written(q) }
}
