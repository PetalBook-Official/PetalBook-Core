// What the pages before the app draw while the server has not answered: what the page brought (lib/pageData), else what
// this device was told last (lib/lastHelp), else, in an official build, the official server's defaults
// (lib/officialDefaults). The answer takes the place of whichever it was.
//
// `tenant` is the organization the page is asked for (undefined: none), `host` the one whose own host this is, as far as
// the session has said. `anyKept`: whose page it is is not known yet, so what was said last on this address stands.

import type { AuthProviders } from '@/api/types'
import { lastHelp, type Help } from './lastHelp'
import { officialDefaults } from './officialDefaults'
import { pageData, type PageData } from './pageData'

function ofPage(tenant: string | undefined, host: string | undefined): PageData | null {
  const data = pageData()
  if (!data) return null
  const asked = tenant ?? ''
  // On an organization's host, no name and its own name are the same page.
  const same = asked === data.tenant || (data.hosted && data.tenant === '' && asked === host)
  return same ? data : null
}

export function helpBeforeAnswer(tenant?: string, host?: string, anyKept = false): Help | null {
  const official = tenant ? null : officialDefaults()
  return ofPage(tenant, host)?.answer ?? lastHelp(tenant, anyKept) ?? official
}

export interface Before {
  answer: AuthProviders
  // Whether the server wrote it for this very page: it is as good as its answer, and there is no session here.
  fromPage: boolean
  // The page is on an organization's own host, whose name only the session says.
  hosted: boolean
}

export function waysBeforeAnswer(tenant?: string, host?: string, anyKept = false): Before | null {
  const page = ofPage(tenant, host)
  if (page) return { answer: page.answer, fromPage: true, hosted: page.hosted }
  const kept = lastHelp(tenant, anyKept)
  const official = tenant ? null : officialDefaults()
  const answer = kept?.ways ? { ...kept.ways, contact: kept.contact, links: kept.links } : official
  return answer && { answer, fromPage: false, hosted: false }
}
