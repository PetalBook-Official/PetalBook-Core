// The help of the pages before the app (`legal.helpUrl`, `legal.rulesUrl` and `legal.contact`), as the server said it
// last: the "?" at their foot is there from the first frame, and does not come late each time. Everybody who opens such a page is told the same,
// so it is the device's and nobody's. Only the last organization's is kept, or the site's.

import { lastingStorage } from './lastingStorage'

const KEY = 'pb.help'

export interface Help {
  contact: string
  helpUrl: string
  rulesUrl: string
}

/** What was said last for this organization (none: the site's, or that of the address); null: nothing is known. */
export function lastHelp(tenant = ''): Help | null {
  try {
    const kept = JSON.parse(lastingStorage()?.getItem(KEY) ?? 'null') as ({ tenant: string } & Help) | null
    if (kept?.tenant !== tenant || typeof kept.contact !== 'string' || typeof kept.helpUrl !== 'string') return null
    // It becomes a link: nothing else than what the server lets an administrator set.
    if (kept.helpUrl && !kept.helpUrl.startsWith('https://')) return null
    // Kept before there was such an address: none, and /rules forwards where there is one by now.
    const rulesUrl = typeof kept.rulesUrl === 'string' ? kept.rulesUrl : ''
    if (rulesUrl && !rulesUrl.startsWith('https://')) return null
    return { contact: kept.contact, helpUrl: kept.helpUrl, rulesUrl }
  } catch {
    return null
  }
}

export function keepHelp(tenant = '', { contact, helpUrl, rulesUrl }: Help): void {
  try {
    const text = JSON.stringify({ tenant, contact, helpUrl, rulesUrl })
    const storage = lastingStorage()
    if (storage && storage.getItem(KEY) !== text) storage.setItem(KEY, text)
  } catch {
    // No room: it comes with the answer the next time.
  }
}
