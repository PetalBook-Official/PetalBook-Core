// The index of the administration, within the scope that is shown: the sections and tabs as they are listed for this
// administrator (adminNav through AdminRoute), the settings the server lists for the layer of the scope, and what is
// kept of the other pages (findAnchors). Read at the first use of the search.

import { search } from '@/components/find/match'
import { once, type Entry } from '@/components/find/types'
import { both, everyWay, here, type Words } from '@/components/find/words'
import type { AdminSection } from '@/lib/urls'
import type { NavSection } from './adminNav'
import { ADMIN_ANCHORS } from './findAnchors'
import { categoryOf, groupOfKey } from './settings/categories'

export interface AdminIndexContext {
  sections: readonly NavSection[]
  path: (section?: AdminSection, tab?: string) => string
  // The keys of the settings that have a row in the layer of the scope; none while they are not read.
  keys: readonly string[]
  // The organization whose layer it is; undefined for the whole site's.
  organization?: { name: string }
}

const synonyms = (w: Words, key: string) => (w.find.words as Record<string, string>)[key] ?? ''

export function build(c: AdminIndexContext): Entry[] {
  const now = here()
  const sections: Entry[] = []
  const tabs: Entry[] = []
  const parts: Entry[] = []
  for (const s of c.sections) {
    const group = s.group ? now.console.groups[s.group] : ''
    const single = s.tabs.length === 1
    const own = single ? both((w) => synonyms(w, `${s.key}/${s.tabs[0]!.key}`)) : []
    sections.push({
      id: s.key,
      title: s.label,
      where: group,
      to: c.path(s.key),
      titles: everyWay(s.label),
      words: own,
      descriptions: [],
    })
    for (const tab of s.tabs) {
      const key = `${s.key}/${tab.key}`
      // (The number waiting is no part of its name.)
      const label = tab.label.replace(/ \(\d+\)$/, '')
      const to = c.path(s.key, tab.key)
      const where = single ? s.label : `${s.label}${now.find.sep}${label}`
      if (!single)
        tabs.push({
          id: key,
          title: label,
          where: s.label,
          to,
          titles: everyWay(label),
          words: both((w) => synonyms(w, key)),
          descriptions: [],
        })
      ;(ADMIN_ANCHORS[key] ?? []).forEach((a, i) => {
        const text = a.at(now)
        parts.push({
          id: `${key}:${i}`,
          title: text,
          where,
          to,
          spot: { text },
          titles: both(a.at),
          words: [],
          descriptions: a.help ? both(a.help) : [],
        })
      })
    }
  }
  const settings = c.sections.find((s) => s.key === 'settings')
  if (settings) {
    const categories = new Set<string>()
    const place = (key: string) => {
      const tab = settings.tabs.find((x) => x.key === groupOfKey(key))
      return tab && { to: c.path('settings', tab.key), where: `${settings.label}${now.find.sep}${tab.label}` }
    }
    for (const key of c.keys) {
      const at = place(key)
      if (!at) continue
      const category = categoryOf(key)
      if (!categories.has(category)) {
        categories.add(category)
        const title = now.tenants.settings.groups[category]
        if (title)
          parts.push({
            id: `group:${category}`,
            title,
            ...at,
            spot: { selector: `[data-group="${category}"]` },
            titles: both((w) => w.tenants.settings.groups[category] ?? ''),
            words: [],
            descriptions: [],
          })
      }
      parts.push({
        id: `setting:${key}`,
        title: now.tenants.settings.names[key] ?? key,
        ...at,
        spot: { selector: `[data-key="${key}"]` },
        titles: both((w) => w.tenants.settings.names[key] ?? key),
        words: [key],
        descriptions: both((w) => w.tenants.settings.helps[key] ?? ''),
      })
    }
    // What stands on a tab of the settings beside the rows: the secrets, and an organization's logo.
    const beside = (group: string, id: string, title: string, titles: string[]) => {
      const tab = settings.tabs.find((x) => x.key === group)
      if (tab)
        parts.push({
          id,
          title,
          where: `${settings.label}${now.find.sep}${tab.label}`,
          to: c.path('settings', tab.key),
          spot: { text: title },
          titles,
          words: [],
          descriptions: [],
        })
    }
    if (c.keys.length > 0) {
      const org = c.organization
      beside(
        'records',
        'secrets',
        org ? now.tenants.secrets.tenantTitle(org.name) : now.tenants.secrets.title,
        both((w) => w.tenants.secrets.title),
      )
      if (org)
        beside(
          'people',
          'logo',
          now.people.logo.title,
          both((w) => w.people.logo.title),
        )
    }
  }
  return once([...sections, ...tabs], parts)
}

export { search }
export { showSpot } from '@/components/find/spot'
