// The links of the site (docs/api.md, "Links"): what one is called in the language of the page, where it leads, and what
// the device remembers of them until the server has answered.

import type { SiteLink, SiteLinkPlaces } from '@/api/types'
import { lang } from '@/i18n/current'
import { contentOf, nextOf } from '@/i18n/languages'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { lastingStorage } from './lastingStorage'
import { isLeaving } from './leftBehind'
import { isLinkAddress, isPage } from './linkAddress'
import { firstLook, isLook, LINK_PLACES } from './linkPlaces'
import { rulesHref } from './rulesHref'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

type Named = Pick<SiteLink, 'kind' | 'names'> & { id?: string }

// A newer server may have kinds of link this build does not know: a page leaves those out, and the administrators' list
// shows them by their name or id and sends them back as they are.
const KINDS: readonly string[] = ['help', 'rules', 'apps', 'own'] satisfies SiteLink['kind'][]
export const isKnownKind = (kind: string): boolean => KINDS.includes(kind)

/** What a built-in link is called while the administrators gave it no name; '' for one of their own. */
export const builtInName = (kind: SiteLink['kind']): string =>
  ({ help: to.help.center, rules: tmo.rules.title, apps: to.help.apps, own: '' })[kind]

// The name written for this language, or for the one a reader of it reads next (zh-CN for zh-TW).
const written = (names: Named['names']) =>
  [contentOf(lang), nextOf(lang)].map((tag) => tag && names[tag]).find((name) => name)

/** Its name in the language of the page; one of the administrators' own that has none there goes by its other name. */
export const linkName = ({ kind, names, id }: Named): string =>
  written(names) || builtInName(kind) || Object.values(names).find((n) => n) || id || ''

/** Where it leads. The content rules without an address are the page the app brings, for the organization `tenant`. */
export const linkHref = ({ kind, url }: Pick<SiteLink, 'kind' | 'url'>, tenant?: string): string =>
  kind === 'rules' ? rulesHref(tenant, url) : url

// Those of `links` that are shown here: none of a kind this build does not know, and in an app not the link to download
// the apps, which would offer it the one it is in.
export function linksHere<T extends readonly SiteLink[]>(links: T): T | SiteLink[] {
  const app = inShell()
  const shown = (l: SiteLink) => isKnownKind(l.kind) && !(app && l.kind === 'apps')
  return links.every(shown) ? links : links.filter(shown)
}

/** The links as something kept them, or null where they do not read: they become links, so only what the server takes. */
export function readLinks(kept: unknown): SiteLink[] | null {
  if (!Array.isArray(kept)) return null
  const out: SiteLink[] = []
  for (const l of kept as Partial<SiteLink>[]) {
    if (typeof l?.kind === 'string' && !isKnownKind(l.kind)) continue
    if (typeof l?.id !== 'string' || typeof l.url !== 'string' || typeof l.icon !== 'string') return null
    const taiwan = l.names?.['zh-TW']
    const names = {
      'zh-CN': l.names?.['zh-CN'],
      'en-US': l.names?.['en-US'],
      ...(typeof taiwan === 'string' && { 'zh-TW': taiwan }),
    }
    if (typeof names['zh-CN'] !== 'string' || typeof names['en-US'] !== 'string') return null
    const { id, kind, icon, url } = l
    if (typeof kind !== 'string') return null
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
