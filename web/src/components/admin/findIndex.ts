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
import { categoryOf, groupOfKey } from './settings/categories'

export interface AdminIndexContext extends AnchorContext {
  sections: readonly NavSection[]
  path: (section?: AdminSection, tab?: string) => string
  // The keys of the settings that have a row in the layer of the scope; none while they are not read.
  keys: readonly string[]
  // The organization whose layer it is; undefined for the whole site's.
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
      to: c.path(s.key),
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
  const settings = c.sections.find((s) => s.key === 'settings')
  if (settings) {
    const categories = new Set<string>()
    const place = (key: string) => {
      const tab = settings.tabs.find((x) => x.key === groupOfKey(key))
      return tab && { to: c.path('settings', tab.key), where: `${settings.label}${tfd.sep}${tab.label}` }
    }
    for (const key of c.keys) {
      const at = place(key)
      if (!at) continue
      const category = categoryOf(key)
      if (!categories.has(category)) {
        categories.add(category)
        const title = tt.settings.groups[category]
        if (title)
          parts.push({
            id: `group:${category}`,
            title,
            ...at,
            spot: { selector: `[data-group="${category}"]` },
            titles: [title],
            words: [],
            descriptions: [],
          })
      }
      const name = tt.settings.names[key] ?? key
      parts.push({
        id: `setting:${key}`,
        title: name,
        ...at,
        spot: { selector: `[data-key="${key}"]` },
        titles: [name],
        words: [key],
        descriptions: [tt.settings.helps[key] ?? ''],
      })
    }
    // What stands on a tab of the settings beside the rows: the secrets, and an organization's logo.
    const beside = (group: string, id: string, title: string) => {
      const tab = settings.tabs.find((x) => x.key === group)
      if (tab)
        parts.push({
          id,
          title,
          where: `${settings.label}${tfd.sep}${tab.label}`,
          to: c.path('settings', tab.key),
          spot: { text: title },
          titles: [title],
          words: [],
          descriptions: [],
        })
    }
    if (c.keys.length > 0) {
      const org = c.organization
      beside('records', 'secrets', org ? tt.secrets.tenantTitle(org.name) : tt.secrets.title)
      if (org) beside('people', 'logo', tp.logo.title)
    }
  }
  return once([...sections, ...tabs], parts)
}

export { search }
export { showSpot } from '@/components/find/spot'
