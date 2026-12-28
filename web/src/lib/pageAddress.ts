// The address of a page for another person, one for "Copy link" of the Share dialog and for "Send to another app"
// (docs/design/apps.md §7.11): the public one while the page is on the site, the link's where the page is open by link
// and the person may see that link, else the page's own.

import type { GeneralWho, PageSharing } from '@/api/types'
import { isSendable } from './sendableAddress'

export const isLinkStep = (w: GeneralWho) => w === 'signedIn' || w === 'anyone'

const onSite = (v: PageSharing) => v.site.on && v.site.withheld.length === 0

// What "Copy link" copies; `own` is the page's own address, null where there is none for others. Null too at a link
// step for who may not see the link.
export function linkToCopy(v: PageSharing, own: string | null): string | null {
  if (onSite(v)) return v.site.url
  return isLinkStep(v.general.who) ? v.link?.url || null : own
}

export interface SentLink {
  url: string
  // Who can open this address; `unknown` while the sharing was not read.
  reach: GeneralWho | 'unknown'
}
// What "Send to another app" sends as a link: what "Copy link" copies, else the page's own address, which only people
// with access to it open. `published`: the public address of a page of a server without accounts. Null where there is
// no address to give.
export function linkToSend(v: PageSharing | undefined, own: string | null, published?: string): SentLink | null {
  const sent = (url: string | null, reach: SentLink['reach']) => (url && isSendable(url) ? { url, reach } : null)
  if (published) return sent(published, 'anyone')
  if (!v) return sent(own, 'unknown')
  if (onSite(v)) return sent(v.site.url, 'anyone')
  const link = isLinkStep(v.general.who) ? v.link?.url : undefined
  if (link) return sent(link, isLinkStep(v.inEffect.who) ? v.inEffect.who : 'members')
  return sent(own, v.inEffect.who === 'organization' && v.organization ? 'organization' : 'members')
}
