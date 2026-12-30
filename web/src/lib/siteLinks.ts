// The links of the site (docs/api.md, "Links"): what one is called in the language of the page, where it leads, and what
// the device remembers of them until the server has answered.

import type { SiteLink, SiteLinkPlaces } from '@/api/types'
import { content } from '@/i18n/current'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { lastingStorage } from './lastingStorage'
import { isLeaving } from './leftBehind'
import { isLinkAddress, isPage } from './linkAddress'
import { firstLook, isLook, LINK_PLACES } from './linkPlaces'
import { rulesHref } from './rulesHref'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

type Named = Pick<SiteLink, 'kind' | 'names'>

/** What a built-in link is called while the administrators gave it no name; '' for one of their own. */
export const builtInName = (kind: SiteLink['kind']): string =>
  ({ help: to.help.center, rules: tmo.rules.title, apps: to.help.apps, own: '' })[kind]

/** Its name in the language of the page; one of the administrators' own that has none there goes by its other name. */
export const linkName = ({ kind, names }: Named): string =>
  names[content] || builtInName(kind) || Object.values(names).find((n) => n !== '') || ''

/** Where it leads. The content rules without an address are the page the app brings, for the organization `tenant`. */
export const linkHref = ({ kind, url }: Pick<SiteLink, 'kind' | 'url'>, tenant?: string): string =>
  kind === 'rules' ? rulesHref(tenant, url) : url

// The link to download the apps would offer an app the one it is in: no app shows it anywhere, whatever it was told.
export const linksHere = <T extends readonly SiteLink[]>(links: T): T | SiteLink[] =>
  inShell() ? links.filter((l) => l.kind !== 'apps') : links

/** The links as something kept them, or null where they do not read: they become links, so only what the server takes. */
export function readLinks(kept: unknown): SiteLink[] | null {
  if (!Array.isArray(kept)) return null
  const out: SiteLink[] = []
  for (const l of kept as Partial<SiteLink>[]) {
    if (typeof l?.id !== 'string' || typeof l.url !== 'string' || typeof l.icon !== 'string') return null
    const names = { 'zh-CN': l.names?.['zh-CN'], 'en-US': l.names?.['en-US'] }
    if (typeof names['zh-CN'] !== 'string' || typeof names['en-US'] !== 'string') return null
    const { id, kind, icon, url } = l
    if (kind !== 'help' && kind !== 'rules' && kind !== 'apps' && kind !== 'own') return null
    if (kind === 'rules' ? url !== '' && !isPage(url) : !(kind === 'apps' ? isPage : isLinkAddress)(url)) return null
    if (typeof l.places !== 'object' || l.places === null || Array.isArray(l.places)) return null
    const places: SiteLinkPlaces = {}
    // A look this build does not know is the place's own.
    for (const p of LINK_PLACES) {
      const look = l.places[p]
      if (look !== undefined) places[p] = isLook(p, look) ? look : firstLook(p)
    }
    out.push({ id, kind, names: names as SiteLink['names'], icon, url, places })
  }
  return out
}

// Those of the signed-in app. They go at a sign-out: what stands only behind the sign-in is not left on the device.
const KEY = 'pb.links'

/** The links of the app as the server said them last; null: nothing is known. */
export function lastLinks(): SiteLink[] | null {
  if (viewAsId() !== null) return null
  try {
    return readLinks(JSON.parse(lastingStorage()?.getItem(KEY) ?? 'null'))
  } catch {
    return null
  }
}

export function keepLinks(links: readonly SiteLink[]): void {
  if (viewAsId() !== null || isLeaving()) return
  try {
    const text = JSON.stringify(links)
    const storage = lastingStorage()
    if (storage && storage.getItem(KEY) !== text) storage.setItem(KEY, text)
  } catch {
    // No room: they come with the answer the next time.
  }
}
