// The links of the site (docs/api.md, "Links"): one list, in which the help center, the content rules and the link to
// download the apps always are.

import { addressTyped, isLinkAddress, isPage } from '../../lib/linkAddress.ts'
import { isLook, LINK_PLACES, placesAmong } from '../../lib/linkPlaces.ts'
import type { AdminSiteLink, SiteLink, SiteLinkPlace, SiteLinkPlaces, SiteLinks, SiteLinksInput } from '../types.ts'
import { newId, Refusal, rfc3339, type Ctx, type Route } from './kit.ts'

export const OWN_LINKS_MAX = 20
export const LINK_NAME_MAX = 60
const ALL = { 'zh-CN': '', 'en-US': '' }

export const newSiteLinks = (): SiteLinksInput => ({
  rev: 1,
  links: [
    {
      id: 'help',
      kind: 'help',
      names: { ...ALL },
      icon: '',
      url: '',
      on: true,
      places: { menu: 'label', sidebar: 'icon', signIn: 'icon' },
    },
    {
      id: 'rules',
      kind: 'rules',
      names: { ...ALL },
      icon: '',
      url: '',
      on: true,
      places: { menu: 'label', about: 'label' },
    },
    {
      id: 'apps',
      kind: 'apps',
      names: { ...ALL },
      icon: '',
      url: '',
      on: true,
      places: { menu: 'label', signIn: 'icon' },
    },
  ],
})

// Scenes: the address of a built-in link, and a link of the administrators' own.
export const setLinkAddress = (s: SiteLinksInput, id: 'help' | 'rules' | 'apps', url: string): void => {
  s.links.find((l) => l.id === id)!.url = addressTyped(url)
}
export function addSiteLink(s: SiteLinksInput, link: Partial<AdminSiteLink> & { id: string }): AdminSiteLink {
  const made: AdminSiteLink = {
    kind: 'own',
    names: { 'zh-CN': link.id, 'en-US': '' },
    icon: '',
    url: `https://${link.id.toLowerCase()}.example.test/`,
    on: true,
    places: { menu: 'label' },
    ...link,
  }
  s.links.push(made)
  return made
}

const WIDE: SiteLinkPlaces = { menu: 'label', signIn: 'label' }
const SAMPLES: [zh: string, en: string, icon: string, url: string, places: SiteLinkPlaces][] = [
  ['服务状态', 'Service status', 'activity', 'https://status.example.test/', { menu: 'label', signIn: 'icon', shared: 'icon' }],
  ['信息技术服务台', 'IT service desk', '🛠️', 'mailto:it@example.test', WIDE],
  ['员工手册', 'Staff handbook', 'notebook', 'https://handbook.example.test/', { menu: 'label', about: 'label' }],
  ['申请访问权限与开通新系统账号的办理流程及常见问题', 'How to request access and have an account opened in a new system', 'key-round', 'https://intranet.example.test/services/accounts/requests/new-system-access?from=notes', WIDE],
  ['培训课程', 'Training', 'graduation-cap', 'https://learn.example.test/', { menu: 'label', sidebar: 'icon' }],
] // prettier-ignore

/** `own` links beside the built-in three; the third is switched off once there are more than three. */
export function seedSiteLinks(s: SiteLinksInput, help: string, own: number): void {
  setLinkAddress(s, 'help', help)
  for (let i = 0; i < own; i++) {
    const [zh, en, icon, url, places] = SAMPLES[i % SAMPLES.length]!
    const again = i >= SAMPLES.length ? ` ${Math.floor(i / SAMPLES.length) + 1}` : ''
    addSiteLink(s, {
      id: `01LKSAMPLE${String(i + 1).padStart(2, '0')}`,
      names: { 'zh-CN': `${zh}${again}`, 'en-US': `${en}${again}` },
      icon,
      url,
      places,
      on: own <= 3 || i !== 2,
    })
  }
}

/**
 * What a reader gets who sees these places: the signed-in app, or the pages before it. The content rules are always
 * among them, the help center while it has an address, and the link to the apps while it has an address and one of
 * these places; each is told with those of its places that the reader has.
 */
export const linksFor = (c: Ctx, seen: readonly SiteLinkPlace[]): SiteLink[] =>
  c.data.admin.links.links
    .filter((l) => {
      if (l.kind === 'help') return l.url !== ''
      if (l.kind === 'rules') return true
      return l.on && (l.kind !== 'apps' || l.url !== '') && seen.some((p) => l.places[p] !== undefined)
    })
    .map(({ id, kind, names, icon, url, places }) => ({
      id,
      kind,
      names: { ...names },
      icon,
      url,
      places: placesAmong(places, seen),
    }))

export const APP_PLACES: readonly SiteLinkPlace[] = ['menu', 'sidebar', 'about']
export const PUBLIC_PLACES: readonly SiteLinkPlace[] = ['signIn', 'shared']

const answer = (c: Ctx): SiteLinks => ({ ...structuredClone(c.data.admin.links), max: OWN_LINKS_MAX })

const invalid = (field: string) => new Refusal(400, 'invalid', `${field} is not valid.`, { field })

function checked(c: Ctx, l: AdminSiteLink, i: number): AdminSiteLink {
  // A kind these fixtures do not know stands for a newer server's: it is kept as it was sent.
  if (!['help', 'rules', 'apps', 'own'].includes(l.kind)) return l
  const at = `links[${i}]`
  const names = { 'zh-CN': '', 'en-US': '' }
  for (const tag of ['zh-CN', 'en-US'] as const) {
    names[tag] = String(l.names?.[tag] ?? '').trim()
    if ([...names[tag]].length > LINK_NAME_MAX) throw invalid(`${at}.names.${tag}`)
  }
  const { kind, icon = '', url = '' } = l
  if (icon.length > 64) throw invalid(`${at}.icon`)
  const mail = kind === 'help' || kind === 'own'
  const address = (url === '' && kind !== 'own') || (mail ? isLinkAddress(url) : isPage(url))
  if (!address) throw invalid(`${at}.url`)
  const sent: Record<string, unknown> = l.places ?? {}
  const places = placesAmong(sent as SiteLinkPlaces)
  if (Object.entries(sent).some(([p, look]) => !LINK_PLACES.some((x) => x === p && isLook(x, look))))
    throw invalid(`${at}.places`)
  const { id: builtIn, on } = newSiteLinks().links.find((x) => x.kind === kind) ?? { id: '', on: true }
  if (kind !== 'own') return { id: builtIn, kind, names, icon, url, on, places }
  if (!names['zh-CN'] && !names['en-US']) throw invalid(`${at}.names`)
  if (Object.keys(places).length === 0) throw invalid(`${at}.places`)
  return { id: l.id || newId(c.data, '01LK'), kind, names, icon, url, on: l.on === true, places }
}

function put(c: Ctx): SiteLinks {
  const now = c.data.admin.links
  const { rev, links } = c.body as SiteLinksInput
  if (rev !== now.rev) throw new Refusal(409, 'conflict', 'It was changed.', { current: answer(c) })
  if (!Array.isArray(links)) throw invalid('links')
  const ids = links.map((l) => l.id).filter((id) => id !== '')
  const known = links.every((l) =>
    l.id === '' ? l.kind === 'own' : now.links.some((x) => x.id === l.id && x.kind === l.kind),
  )
  const whole = ['help', 'rules', 'apps'].every((id) => ids.includes(id)) && new Set(ids).size === ids.length
  if (!known || !whole || links.length > OWN_LINKS_MAX + 3) throw invalid('links')
  const next = links.map((l, i) => checked(c, l, i))
  if (JSON.stringify(next) === JSON.stringify(now.links)) return answer(c)
  c.data.admin.audit.unshift({
    id: newId(c.data, '01AU'),
    at: rfc3339(c.now()),
    kind: 'links_changed',
    category: 'admin',
    capacity: 'site_admin',
    actor: c.data.auth.signedIn,
    user: null,
    username: null,
    ip: '203.0.113.7',
    sensitive: false,
    detail: changesOf(now.links, next),
  })
  c.data.admin.links = { rev: now.rev + 1, links: next }
  return answer(c)
}

const nameIn = (l: AdminSiteLink) => l.names['en-US'] || l.names['zh-CN'] || l.kind
const hostOf = (l: AdminSiteLink) =>
  l.url === '' ? '' : l.url.startsWith('mailto:') ? addressHost(l.url) : new URL(l.url).host
const addressHost = (url: string) => url.slice(url.lastIndexOf('@') + 1)

// What the audit log says: names and hosts, never a whole address.
function changesOf(before: AdminSiteLink[], after: AdminSiteLink[]): Record<string, unknown> {
  const said = (l: AdminSiteLink) => ({ name: nameIn(l), host: hostOf(l) })
  const added = after.filter((l) => !before.some((x) => x.id === l.id)).map(said)
  const removed = before.filter((l) => !after.some((x) => x.id === l.id)).map(said)
  const changed = after.flatMap((l) => {
    const old = before.find((x) => x.id === l.id)
    const fields = (['names', 'icon', 'url', 'on', 'places'] as const).filter(
      (k) => old && JSON.stringify(old[k]) !== JSON.stringify(l[k]),
    )
    return fields.length ? [{ ...said(l), fields }] : []
  })
  const order = (xs: AdminSiteLink[], ys: AdminSiteLink[]) =>
    xs.filter((l) => ys.some((y) => y.id === l.id)).map((l) => l.id).join() // prettier-ignore
  return {
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
    ...(changed.length ? { changed } : {}),
    ...(order(before, after) !== order(after, before) ? { moved: true } : {}),
  }
}

export const siteLinkRoutes: Route[] = [
  ['GET', '/api/admin/links', answer],
  ['PUT', '/api/admin/links', put],
]
