// What the server said last to the pages before the app: `legal.contact`, the site's links and the ways to sign in. They
// are there from the first frame, and do not come late each time. Everybody who opens such a page is told the same, so
// it is the device's and nobody's. Only the last organization's is kept, or the site's. It is read by lib/beforeAnswer.

import type { AuthProviders, SiteLink } from '@/api/types'
import { lastingStorage } from './lastingStorage'
import { retirePageData } from './pageData'
import { readWays, type Ways } from './publicAnswer'
import { readLinks } from './siteLinks'

const KEY = 'pb.help'

export interface Help {
  contact: string
  links: SiteLink[]
  ways?: Ways
}

/**
 * What was said last for this organization (none: the site's, or that of the address); null: nothing is known. `any`:
 * whose page it is is not known yet, so what was said last on this address stands.
 */
export function lastHelp(tenant = '', any = false): Help | null {
  try {
    const kept = JSON.parse(lastingStorage()?.getItem(KEY) ?? 'null') as ({ tenant: string } & Help) | null
    if (!kept || (!any && kept.tenant !== tenant) || typeof kept.contact !== 'string') return null
    const links = readLinks(kept.links)
    const ways = readWays(kept.ways)
    return links && { contact: kept.contact, links, ...(ways ? { ways } : {}) }
  } catch {
    return null
  }
}

/** Keeps an answer of the server's; what the page brought is older than it. */
export function keepHelp(tenant = '', answer: Help | AuthProviders): void {
  retirePageData()
  try {
    const { contact, links } = answer
    const ways = readWays('providers' in answer ? answer : answer.ways)
    const text = JSON.stringify({ tenant, contact, links, ...(ways ? { ways } : {}) })
    const storage = lastingStorage()
    if (storage && storage.getItem(KEY) !== text) storage.setItem(KEY, text)
  } catch {
    // No room: it comes with the answer the next time.
  }
}
