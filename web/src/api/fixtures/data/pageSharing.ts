// One page open to more people than its space's (docs/api.md, "Sharing one page, and links"): the choice kept for the
// page, what the settings make of it, and what the manager's routes and a reader who has only the page are told.

import type { GeneralAccess, GeneralWho, PageSharing, SharedPage } from '../../types.ts'
import { hash, newId, rfc3339 } from '../kit.ts'
import { HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import type { FixtureData, PageSharingRec, SpaceData, StoredPage } from './model.ts'
import { accessOf, generalOf, isMember, maxOpenOf } from './sharing.ts'

export const STEPS: GeneralWho[] = ['members', 'organization', 'signedIn', 'anyone']
export const rankOf = (w: GeneralWho) => STEPS.indexOf(w)
export const isLinkStep = (w: GeneralWho) => w === 'signedIn' || w === 'anyone'
export const pairOf = (who: GeneralWho): GeneralAccess => ({ who, access: who === 'members' ? '' : 'read' })

export const hasOrganization = (s: SpaceData) => tenantOfSpace(s) !== HOME_ID && !s.info.personal

export function recOf(s: SpaceData, page: string): PageSharingRec {
  s.pageSharing ??= {}
  return (s.pageSharing[page] ??= { who: 'members', link: null, openers: [] })
}

// The steps the settings leave for a page of the space.
const allowed = (d: FixtureData, s: SpaceData): GeneralWho[] => {
  const max = rankOf(maxOpenOf(d, tenantOfSpace(s)).value as GeneralWho)
  return STEPS.filter((w) => rankOf(w) <= max && (w !== 'organization' || hasOrganization(s)))
}
export const stepAllowed = (d: FixtureData, s: SpaceData, who: GeneralWho) => allowed(d, s).includes(who)

export function inEffect(d: FixtureData, s: SpaceData, rec: PageSharingRec): GeneralWho {
  const can = allowed(d, s).filter((w) => !s.publishing.takenDown || !isLinkStep(w))
  return can.filter((w) => rankOf(w) <= rankOf(rec.who)).at(-1) ?? 'members'
}

export const newLink = (d: FixtureData, ends: number | null = null): NonNullable<PageSharingRec['link']> => {
  const id = newId(d, '01FL')
  return { id, key: hash(`key ${id}`).slice(0, 22), ends }
}

// Stores a step: a link step makes the link, leaving them deletes it.
export function setStep(d: FixtureData, s: SpaceData, page: string, who: GeneralWho): void {
  const rec = recOf(s, page)
  rec.who = who
  rec.link = isLinkStep(who) ? (rec.link ?? newLink(d)) : null
}
// A page put on the public site is open to anyone.
export const openWithSite = (d: FixtureData, s: SpaceData, page: string) => setStep(d, s, page, 'anyone')

export function pageSharingOf(
  d: FixtureData,
  s: SpaceData,
  p: StoredPage,
  site: { offered: boolean; on: boolean; url: string; slug: string },
): PageSharing {
  const rec = recOf(s, p.id)
  const max = maxOpenOf(d, tenantOfSpace(s))
  const tenant = d.admin.tenants.find((t) => t.id === tenantOfSpace(s))
  const may = (x: 'members' | 'manage') => s.info.permissions.includes(x)
  const link = isMember(s) && may('members') && may('manage')
  return {
    organization: hasOrganization(s) && tenant ? { id: tenant.id, name: tenant.name } : null,
    general: pairOf(rec.who),
    inEffect: pairOf(inEffect(d, s, rec)),
    choices: allowed(d, s).map((who) => ({ who, access: [pairOf(who).access] })),
    reason: max.value === 'anyone' ? null : { key: 'sharing.maxOpen', by: max.by, mode: 'tighten', note: '' },
    takenDown: s.publishing.takenDown !== null,
    link: rec.link && {
      url: link ? `${d.auth.publicUrl}/l/${rec.link.id}#${rec.link.key}` : '',
      ends: rec.link.ends === null ? null : rfc3339(rec.link.ends),
      opened: rec.openers.filter((o) => o.link === rec.link!.id && !o.blocked).length,
    },
    site,
    space: { members: Math.max(1, d.area.members[s.info.id]?.length ?? 1), general: generalOf(accessOf(d, s)) },
    can: { people: may('members'), link },
    narrowOnly: !isMember(s) && may('members'),
  }
}

// --- a reader who has only the page -----------------------------------------------------------------------------------

export type Reading = 'space' | 'organization' | 'link' | 'guest' | null
const linkOpens = (rec: PageSharingRec, now: number) => rec.link && (rec.link.ends === null || rec.link.ends > now)

export function standsIn(d: FixtureData, s: SpaceData): 'active' | 'suspended' | null {
  const who = d.auth.signedIn
  const m = who && hasOrganization(s) ? membershipsOf(d, who).find((x) => x.id === tenantOfSpace(s)) : undefined
  return !m ? null : m.state === 'active' ? 'active' : 'suspended'
}
export const readsSpace = (d: FixtureData, s: SpaceData) =>
  !!d.auth.signedIn && (isMember(s) || (standsIn(d, s) === 'active' && accessOf(d, s) !== 'none'))

// What lets the one who asks read the page, if anything does.
export function readingOf(d: FixtureData, s: SpaceData, page: string, now: number): Reading {
  const rec = s.pageSharing?.[page]
  if (s.info.disabled || !s.pages.some((p) => p.id === page)) return null
  if (readsSpace(d, s)) return 'space'
  if (!rec) return null
  const step = inEffect(d, s, rec)
  const who = d.auth.signedIn
  const stands = standsIn(d, s)
  if (stands === 'suspended') return null
  if (stands === 'active' && step !== 'members') return 'organization'
  if (!isLinkStep(step) || !linkOpens(rec, now)) return null
  const opener = who ? rec.openers.find((o) => o.user === who) : undefined
  if (who) return opener && !opener.blocked && opener.link === rec.link!.id ? 'link' : null
  return step === 'anyone' && d.passes.includes(rec.link!.id) ? 'guest' : null
}

// What opening the link by its key does: how the page is read then, that an account is needed, or nothing.
export function openByLink(d: FixtureData, link: string, key: string, now: number) {
  for (const s of [...d.spaces, ...d.admin.otherSpaces])
    for (const [page, rec] of Object.entries(s.pageSharing ?? {})) {
      if (rec.link?.id !== link) continue
      const step = inEffect(d, s, rec)
      const who = d.auth.signedIn
      const there = !s.info.disabled && s.pages.some((p) => p.id === page)
      if (rec.link.key !== key || !linkOpens(rec, now) || !isLinkStep(step) || !there) return null
      if (!who) {
        if (step === 'signedIn') return 'sign_in' as const
        if (!d.passes.includes(link)) d.passes.push(link)
        return { space: s.info.id, page, guest: true }
      }
      if (readingOf(d, s, page, now)) return { space: s.info.id, page, guest: false }
      const was = rec.openers.find((o) => o.user === who)
      if (was?.blocked || standsIn(d, s) === 'suspended') return null
      if (was) Object.assign(was, { link, at: now })
      else rec.openers.unshift({ user: who, at: now, link, blocked: false })
      return { space: s.info.id, page, guest: false }
    }
  return null
}

// The page's text without anything of its space: the server reads the Markdown, the fixtures know its plain links.
export function sharedPageOf(d: FixtureData, s: SpaceData, p: StoredPage, reading: Reading, now: number): SharedPage {
  const openLinks: string[] = []
  const hide = (dest: string) => {
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(dest)) return dest
    const file = /^(?:\.{0,2}\/)*(assets\/.+)$/.exec(dest)
    if (file) return `/${file[1]}`
    const id = /[0-9A-Z]{10}/.exec(dest)?.[0]
    const code = `hidden:${hash(`${s.info.id} ${dest}`).slice(0, 22)}`
    if (!id || !readingOf(d, s, id, now)) return code
    if (!openLinks.includes(id)) openLinks.push(id)
    return `${code} "${id}"`
  }
  const cover = typeof p.meta.cover === 'string' ? p.meta.cover : ''
  const named = reading === 'organization' || (reading === 'link' && standsIn(d, s) === 'active')
  return {
    id: p.id,
    space: named ? { id: s.info.id, name: s.info.name } : null,
    title: typeof p.meta.title === 'string' ? p.meta.title : '',
    body: p.body.replace(/\]\(([^)\s]+)(?: "[^"]*")?\)/g, (_, dest: string) => `](${hide(dest)})`),
    cover: cover && hide(cover),
    updated: rfc3339(p.updated),
    rev: hash(JSON.stringify([p.meta, p.body])),
    access: 'read',
    guest: reading === 'guest',
    openLinks,
  }
}
