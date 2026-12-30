// The help and the links of the pages before the app (`legal.contact` and the site's links), as the server said them last:
// they are there from the first frame, and do not come late each time. Everybody who opens such a page is told the same, so
// it is the device's and nobody's. Only the last organization's is kept, or the site's.

import type { SiteLink } from '@/api/types'
import { lastingStorage } from './lastingStorage'
import { readLinks } from './siteLinks'

const KEY = 'pb.help'

export interface Help {
  contact: string
  links: SiteLink[]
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
    return links && { contact: kept.contact, links }
  } catch {
    return null
  }
}

export function keepHelp(tenant = '', { contact, links }: Help): void {
  try {
    const text = JSON.stringify({ tenant, contact, links })
    const storage = lastingStorage()
    if (storage && storage.getItem(KEY) !== text) storage.setItem(KEY, text)
  } catch {
    // No room: it comes with the answer the next time.
  }
}
