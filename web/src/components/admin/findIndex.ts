// The index of the administration, within the scope that is shown: the sections and tabs as they are listed for this
// administrator (adminNav through AdminRoute), the settings the server lists for the layer of the scope, and what is
// kept of the other pages (findAnchors). Read at the first use of the search.

import { search } from '@/components/find/match'
import { once, type Entry } from '@/components/find/types'
import { texts } from '@/components/find/texts'
import { synonyms } from '@/components/find/words'
import { tc } from '@/i18n/console'
import { tfd } from '@/i18n/find'
import { tp } from '@/i18n/people'
import { tt } from '@/i18n/tenants'
import type { AdminSection } from '@/lib/urls'
import type { NavSection } from './adminNav'
import { ADMIN_ANCHORS, type AnchorContext } from './findAnchors'
import { orgPlace, sitePlace } from './settings/places'

export interface AdminIndexContext extends AnchorContext {
  sections: readonly NavSection[]
  path: (section?: AdminSection, tab?: string) => string
  // The keys of the settings that have a row in the layer of the scope; none while they are not read.
  keys: readonly string[]
  // Whether an emergency proof holds the console.
  emergency?: boolean
  // The organization whose layer it is; undefined for the whole site's and the default organization's.
  organization?: { name: string }
}

export function build(c: AdminIndexContext): Entry[] {
  const sections: Entry[] = []
  const tabs: Entry[] = []
  const parts: Entry[] = []
  for (const s of c.sections) {
    const group = s.group ? tc.groups[s.group] : ''
    const single = s.tabs.length === 1
    const own = single ? synonyms(`${s.key}/${s.tabs[0]!.key}`) : []
    sections.push({
      id: s.key,
      title: s.label,
      where: group,
      to: s.to ?? c.path(s.key),
      titles: [s.label],
      words: own,
      descriptions: [],
    })
    for (const tab of s.tabs) {
      const key = `${s.key}/${tab.key}`
      // (The number waiting is no part of its name.)
      const label = tab.label.replace(/ \(\d+\)$/, '')
      const to = c.path(s.key, tab.key)
      const where = single ? s.label : `${s.label}${tfd.sep}${label}`
      if (!single)
        tabs.push({
          id: key,
          title: label,
          where: s.label,
          to,
          titles: [label],
          words: synonyms(key),
          descriptions: [],
        })
      ;(ADMIN_ANCHORS[key] ?? []).forEach((a, i) => {
        if (a.when && !a.when(c)) return
        const [text, help] = texts.admin[key]![i]!
        parts.push({
          id: `${key}:${i}`,
          title: text,
          where,
          to,
          spot: { text },
          titles: [text],
          words: [],
          descriptions: help ? [help] : [],
        })
      })
    }
  }
  // A setting is found on the tab it stands on, and its address opens it there (`?setting=`).
  const tabAt = (section: AdminSection, tab: string) => {
    const s = c.sections.find((x) => x.key === section)
    const t = s?.tabs.find((x) => x.key === tab)
    if (!s || !t) return undefined
    return { to: c.path(section, tab), where: s.tabs.length === 1 ? s.label : `${s.label}${tfd.sep}${t.label}` }
  }
  for (const key of c.keys) {
    const place = (c.site ?? !c.organization) ? sitePlace(key) : orgPlace(key, { emergency: c.emergency })
    const at = place && tabAt(place.section, place.tab)
    if (!at) continue
    const name = tt.settings.names[key] ?? key
    parts.push({
      id: `setting:${key}`,
      title: name,
      where: at.where,
      to: `${at.to}?setting=${key}`,
      spot: { selector: `[data-key="${key}"], [data-edits~="${key}"]` },
      titles: [name],
      words: [key, tfd.formerly[key] ?? ''],
      descriptions: [tt.settings.helps[key] ?? ''],
    })
  }
  // What stands on a tab beside the lines: the secrets, and an organization's logo.
  const beside = (section: AdminSection, tab: string, id: string, title: string) => {
    const at = tabAt(section, tab)
    if (at) parts.push({ id, title, ...at, spot: { text: title }, titles: [title], words: [], descriptions: [] })
  }
  if (c.keys.length > 0) {
    const org = c.organization
    if (org) {
      beside('settings', 'secrets', 'secrets', tt.secrets.tenantTitle(org.name))
      beside('settings', 'general', 'logo', tp.logo.title)
    } else if (c.site ?? true) beside('status', 'secrets', 'secrets', tt.secrets.title)
  }
  return once([...sections, ...tabs], parts)
}

export { search }
export { showSpot } from '@/components/find/spot'
