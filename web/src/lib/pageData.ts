// The public answer a server wrote into this page (`<script type="application/json" id="pb-public">`, client/webui):
// it is there in the first frame of a first visit. A server writes it only for a visitor without a session. It says whom
// it is for: `tenant` is the `?tenant=` of the address that was loaded ('' for none), `hosted` that the address is on an
// organization's own host.

import type { AuthProviders } from '@/api/types'
import { readAnswer } from './publicAnswer'

export interface PageData {
  tenant: string
  hosted: boolean
  answer: AuthProviders
}

let read: { node: Element; data: PageData | null } | null = null

/** Null without one, or once the server's answer is in: what was heard since is newer. */
export function pageData(): PageData | null {
  const node = typeof document === 'undefined' ? null : document.getElementById('pb-public')
  if (!node) return null
  if (read?.node !== node) {
    let data: PageData | null = null
    try {
      const v = JSON.parse(node.textContent) as { tenant?: unknown; hosted?: unknown; answer?: unknown }
      const answer = readAnswer(v.answer)
      if (answer && typeof v.tenant === 'string') data = { tenant: v.tenant, hosted: v.hosted === true, answer }
    } catch {
      // Not one that reads: the page does without.
    }
    read = { node, data }
  }
  return read.data
}

export function retirePageData(): void {
  pageData()
  if (read) read.data = null
}
