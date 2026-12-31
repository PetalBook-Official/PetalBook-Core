import type { AdminSiteLink } from '@/api/types'
import { addressShown, addressTyped, isLinkAddress, isPage } from '@/lib/linkAddress'
import { tsl } from '@/i18n/siteLinks'

// What the dialog of a link holds, and what is wrong with it. The limits are the server's (docs/api.md, "Links").

export const LINK_NAME_MAX = 60

export const newLink = (): AdminSiteLink => ({
  id: '',
  kind: 'own',
  names: { 'zh-CN': '', 'en-US': '' },
  icon: '',
  url: '',
  on: true,
  places: { menu: 'label' },
})

/** The link with the address as it is typed. */
export const toForm = (l: AdminSiteLink): AdminSiteLink => ({ ...l, url: addressShown(l.url) })

/** The link as it is sent. */
export const fromForm = (l: AdminSiteLink): AdminSiteLink => ({
  ...l,
  names: { ...l.names, 'zh-CN': l.names['zh-CN'].trim(), 'en-US': l.names['en-US'].trim() },
  url: addressTyped(l.url),
})

export interface Problems {
  zh?: string
  en?: string
  address?: string
  places?: string
}

export function problemsOf(form: AdminSiteLink): Problems {
  const { kind, names, url, places } = fromForm(form)
  const p = tsl.problems
  const out: Problems = {}
  const long = (name: string) => ([...name].length > LINK_NAME_MAX ? p.long(LINK_NAME_MAX) : undefined)
  out.zh = long(names['zh-CN'])
  out.en = long(names['en-US'])
  if (kind === 'own' && !names['zh-CN'] && !names['en-US']) out.zh = p.name
  if (url === '') out.address = kind === 'own' ? p.noAddress : undefined
  else if (kind === 'rules' || kind === 'apps') out.address = isPage(url) ? undefined : p.page
  else out.address = isLinkAddress(url) ? undefined : p.address
  if (kind === 'own' && Object.keys(places).length === 0) out.places = p.places
  return out
}

export const isSound = (p: Problems): boolean => Object.values(p).every((x) => !x)
