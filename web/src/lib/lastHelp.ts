// The help of the pages before the app (`legal.helpUrl` and `legal.contact`), as the server said it last: the "?" at their
// foot is there from the first frame, and does not come late each time. Everybody who opens such a page is told the same,
// so it is the device's and nobody's. Only the last organization's is kept, or the site's.

import { lastingStorage } from './lastingStorage'

const KEY = 'pb.help'

export interface Help {
  contact: string
  helpUrl: string
}

/** What was said last for this organization (none: the site's, or that of the address); null: nothing is known. */
export function lastHelp(tenant = ''): Help | null {
  try {
    const kept = JSON.parse(lastingStorage()?.getItem(KEY) ?? 'null') as ({ tenant: string } & Help) | null
    if (kept?.tenant !== tenant || typeof kept.contact !== 'string' || typeof kept.helpUrl !== 'string') return null
    // It becomes a link: nothing else than what the server lets an administrator set.
    if (kept.helpUrl && !kept.helpUrl.startsWith('https://')) return null
    return { contact: kept.contact, helpUrl: kept.helpUrl }
  } catch {
    return null
  }
}

export function keepHelp(tenant = '', { contact, helpUrl }: Help): void {
  try {
    const text = JSON.stringify({ tenant, contact, helpUrl })
    const storage = lastingStorage()
    if (storage && storage.getItem(KEY) !== text) storage.setItem(KEY, text)
  } catch {
    // No room: it comes with the answer the next time.
  }
}
