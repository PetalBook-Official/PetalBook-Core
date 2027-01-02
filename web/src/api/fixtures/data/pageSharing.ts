// One page open to more people than its space's (docs/api.md, "Sharing one page, and links"): the choice kept for the
// page, what the settings make of it, and what the manager's routes and a reader who has only the page are told.

import type { GeneralAccess, GeneralWho, PageLevel, PageSharing, SharedPage } from '../../types.ts'
import { isNewerFormat } from '../../../lib/pageFormat.ts'
import { hash, newId, rfc3339 } from '../kit.ts'
import { attachmentTypesOf } from './attachmentTypes.ts'
import { HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import type { FixtureData, PageSharingRec, SpaceData, StoredPage } from './model.ts'
import { blockedBy } from './blocks.ts'
import {
  accessOf,
  effectOf,
  byLink,
  generalOf,
  isMember,
  linkGives,
  maxEditOf,
  maxOpenOf,
  numberOf,
  settingOf,
} from './sharing.ts'
import { pageTexts, refusedIn } from './words.ts'

export const STEPS: GeneralWho[] = ['members', 'organization', 'signedIn', 'anyone']
export const rankOf = (w: GeneralWho) => STEPS.indexOf(w)
export const isLinkStep = (w: GeneralWho) => w === 'signedIn' || w === 'anyone'
// Editing can be given at every step but the first.
export const pairOf = (who: GeneralWho, access: PageLevel = 'read'): GeneralAccess => ({
  who,
  access: who === 'members' ? '' : access,
})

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

// Whether the settings let somebody of the organization, or from outside, edit; and open a page by their name.
export const mayEdit = (d: FixtureData, s: SpaceData, insider: boolean) => {
  const max = maxEditOf(d, tenantOfSpace(s)).value
  return insider ? max !== 'members' : max === 'signedIn'
}
export const mayOpen = (d: FixtureData, s: SpaceData, insider: boolean) => {
  const max = rankOf(maxOpenOf(d, tenantOfSpace(s)).value as GeneralWho)
  return max >= rankOf(insider ? 'organization' : 'signedIn')
}
export const guestsMayEdit = (d: FixtureData, s: SpaceData) =>
  settingOf(d, tenantOfSpace(s), 'sharing.guestEdit').value === 'true' && mayEdit(d, s, false)
// What a step can give now.
const levelsAt = (d: FixtureData, s: SpaceData, who: GeneralWho): PageLevel[] =>
  who === 'members' || (who === 'anyone' && !guestsMayEdit(d, s)) || !mayEdit(d, s, who === 'organization')
    ? ['read']
    : ['read', 'edit']
export const pairAllowed = (d: FixtureData, s: SpaceData, g: GeneralAccess) =>
  allowed(d, s).includes(g.who) && (g.access === '' || levelsAt(d, s, g.who).includes(g.access))

export const isInsider = (d: FixtureData, s: SpaceData, user: string) =>
  hasOrganization(s) && membershipsOf(d, user).some((m) => m.id === tenantOfSpace(s) && m.state === 'active')
// The address the people of the organization know a colleague by.
export const shownEmail = (d: FixtureData, s: SpaceData, user: string) => {
  const u = d.auth.users.find((x) => x.id === user)
  return isInsider(d, s, user) && u?.emailVerified ? (u.email ?? '') : ''
}

export function inEffect(d: FixtureData, s: SpaceData, rec: PageSharingRec): GeneralWho {
  const can = allowed(d, s).filter((w) => !s.publishing.takenDown || !isLinkStep(w))
  return can.filter((w) => rankOf(w) <= rankOf(rec.who)).at(-1) ?? 'members'
}

export const newLink = (d: FixtureData, ends: number | null = null): NonNullable<PageSharingRec['link']> => {
  const id = newId(d, '01FL')
  return { id, key: hash(`key ${id}`).slice(0, 22), ends }
}

// Stores a step: a link step makes the link, leaving them deletes it.
export function setStep(d: FixtureData, s: SpaceData, page: string, who: GeneralWho, access: PageLevel = 'read'): void {
  const rec = recOf(s, page)
  rec.who = who
  rec.access = access
  rec.link = isLinkStep(who) ? (rec.link ?? newLink(d)) : null
}
// A page put on the public site is open to anyone.
export const openWithSite = (d: FixtureData, s: SpaceData, page: string) => setStep(d, s, page, 'anyone')

export function pageSharingOf(
  d: FixtureData,
  s: SpaceData,
  p: StoredPage,
  site: Omit<PageSharing['site'], 'withheld'>,
  t: number,
): PageSharing {
  const rec = recOf(s, p.id)
  const max = maxOpenOf(d, tenantOfSpace(s))
  const edit = maxEditOf(d, tenantOfSpace(s))
  const now = inEffect(d, s, rec)
  const tenant = d.admin.tenants.find((t) => t.id === tenantOfSpace(s))
  const may = (x: 'members' | 'manage') => s.info.permissions.includes(x)
  const link = isMember(s) && may('members') && may('manage')
  return {
    organization: hasOrganization(s) && tenant ? { id: tenant.id, name: tenant.name } : null,
    general: pairOf(rec.who, rec.access),
    inEffect: pairOf(now, rec.access === 'edit' && levelsAt(d, s, now).includes('edit') ? 'edit' : 'read'),
    choices: allowed(d, s).map((who) => ({ who, access: who === 'members' ? [''] : levelsAt(d, s, who) })),
    reason:
      max.value !== 'anyone'
        ? { key: 'sharing.maxOpen', by: max.by, mode: 'tighten', note: '' }
        : edit.value !== 'signedIn'
          ? { key: 'sharing.maxEdit', by: edit.by, mode: 'tighten', note: '' }
          : null,
    people: (rec.people ?? []).map((x) => {
      const u = d.auth.users.find((y) => y.id === x.user)!
      const insider = isInsider(d, s, x.user)
      const email = shownEmail(d, s, x.user)
      const level = x.access === 'edit' && mayEdit(d, s, insider) ? 'edit' : 'read'
      return {
        id: u.id,
        username: u.username,
        name: u.name,
        ...(email ? { email } : {}),
        access: x.access,
        inEffect: mayOpen(d, s, insider) && !u.disabled ? level : '',
        outside: !insider,
      }
    }),
    invited: may('members')
      ? (rec.invited ?? []).map((x) => ({
          id: x.id,
          email: x.email,
          access: x.access,
          state: x.expires > t ? 'waiting' : 'ended',
          expires: rfc3339(x.expires),
          resend: x.expires > t && x.sent < 5 ? rfc3339(x.at + 600_000) : null,
        }))
      : [],
    adding: {
      access: hasOrganization(s) && mayOpen(d, s, true) ? (mayEdit(d, s, true) ? ['read', 'edit'] : ['read']) : [],
      outside: mayOpen(d, s, false) ? (mayEdit(d, s, false) ? ['read', 'edit'] : ['read']) : [],
      mail: true,
      registration: true,
      max: numberOf(d, tenantOfSpace(s), 'sharing.peoplePerPage'),
    },
    takenDown: s.publishing.takenDown !== null,
    link: rec.link && {
      url: link ? `${d.auth.publicUrl}/l/${rec.link.id}#${rec.link.key}` : '',
      ends: rec.link.ends === null ? null : rfc3339(rec.link.ends),
      opened: rec.openers.filter((o) => o.link === rec.link!.id && !o.blocked).length,
    },
    // The words that keep the public version from being served.
    site: { ...site, withheld: site.on ? (refusedIn(d, tenantOfSpace(s), pageTexts(s, p))?.words ?? []) : [] },
    space: { members: Math.max(1, d.area.members[s.info.id]?.length ?? 1), general: generalOf(effectOf(d, s)) },
    can: { people: may('members'), link },
    narrowOnly: !isMember(s) && may('members'),
  }
}

// --- a reader who has only the page -----------------------------------------------------------------------------------

export type Reading = 'space' | 'name' | 'organization' | 'link' | 'guest' | null
const linkOpens = (rec: PageSharingRec, now: number) => rec.link && (rec.link.ends === null || rec.link.ends > now)

export function standsIn(d: FixtureData, s: SpaceData): 'active' | 'suspended' | null {
  const who = d.auth.signedIn
  const m = who && hasOrganization(s) ? membershipsOf(d, who).find((x) => x.id === tenantOfSpace(s)) : undefined
  return !m ? null : m.state === 'active' ? 'active' : 'suspended'
}
export const readsSpace = (d: FixtureData, s: SpaceData) =>
  !!d.auth.signedIn &&
  (isMember(s) || (standsIn(d, s) === 'active' && accessOf(d, s) !== 'none') || linkGives(d, s) !== 'none')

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
  if (who && rec.people?.some((x) => x.user === who) && mayOpen(d, s, stands === 'active')) return 'name'
  if (stands === 'active' && step !== 'members') return 'organization'
  if (!isLinkStep(step) || !linkOpens(rec, now)) return null
  const opener = who ? rec.openers.find((o) => o.user === who) : undefined
  if (who) return opener && !opener.blocked && opener.link === rec.link!.id ? 'link' : null
  return step === 'anyone' && d.passes.includes(rec.link!.id) ? 'guest' : null
}

// Whether they may edit it too, and the title with it (only by name).
export function editingOf(
  d: FixtureData,
  s: SpaceData,
  page: string,
  reading: Reading,
): { edit: boolean; title: boolean } {
  const rec = s.pageSharing?.[page]
  const insider = standsIn(d, s) === 'active'
  if (rec && reading === 'guest') return { edit: rec.access === 'edit' && guestsMayEdit(d, s), title: false }
  if (!rec || !reading || !mayEdit(d, s, insider)) return { edit: false, title: false }
  const named = rec.people?.some((x) => x.user === d.auth.signedIn && x.access === 'edit') ?? false
  const step = inEffect(d, s, rec)
  const open = rec.access === 'edit' && step !== 'members' && (insider || reading === 'link')
  return { edit: named || open, title: named }
}

// The invitation that waits for an address of the one who asks.
export const inviteOf = (d: FixtureData, s: SpaceData, page: string, now: number) => {
  const u = d.auth.users.find((x) => x.id === d.auth.signedIn)
  // One the holder blocked is not shown to them, unless they are a member of the space's organization.
  return u?.emailVerified
    ? s.pageSharing?.[page]?.invited?.find(
        (x) =>
          x.email === u.email && x.expires > now && !x.declined && (!blockedBy(d, u.id, x.by) || isInsider(d, s, u.id)),
      )
    : undefined
}

// What opening the link by its key does: how the page is read then, that an account is needed, or nothing.
export function openByLink(d: FixtureData, link: string, key: string, now: number) {
  for (const s of [...d.spaces, ...d.admin.otherSpaces]) {
    if (s.sharing?.link?.id === link) return openSpaceByLink(d, s, key, now)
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
  }
  return null
}

// The same for the link of a whole space, which is never read without an account.
function openSpaceByLink(d: FixtureData, s: SpaceData, key: string, now: number) {
  const { link, openers } = s.sharing!
  const who = d.auth.signedIn
  if (link!.key !== key || !(link!.ends === null || link!.ends > now) || !byLink(effectOf(d, s)) || s.info.disabled)
    return null
  if (!who) return 'sign_in' as const
  const stands = standsIn(d, s)
  const was = openers.find((o) => o.user === who)
  if (stands === 'suspended' || (!stands && was?.blocked && !isMember(s))) return null
  if (!stands && !was?.blocked) {
    if (was) Object.assign(was, { link: link!.id, at: now })
    else openers.unshift({ user: who, at: now, link: link!.id, blocked: false })
  }
  return { space: s.info.id, page: '', guest: false }
}

const codeOf = (s: SpaceData, dest: string) => `hidden:${hash(`${s.info.id} ${dest}`).slice(0, 22)}`
const DEST = /\]\(([^)\s]+)(?: "[^"]*")?\)/g

const codesOf = (s: SpaceData, body: string) =>
  [...body.matchAll(DEST)].map((m): [string, string] => [codeOf(s, m[1]), m[0].slice(1)])

// A text typed on the shared page, with what each code stood for in the page, or in what `who` was shown of it before,
// put back; null: a code that is in neither.
export function putBack(s: SpaceData, p: StoredPage, who: string | null, typed: string): string | null {
  const known = new Map([...(s.given?.[`${who}/${p.id}`] ?? []), ...codesOf(s, p.body)])
  let lost = false
  const body = typed.replace(DEST, (all: string, dest: string) => {
    if (!dest.startsWith('hidden:')) return all
    const was = known.get(dest)
    if (!was) lost = true
    return `]${was}`
  })
  return lost ? null : body
}

// The page's text without anything of its space: the server reads the Markdown, the fixtures know its plain links.
export function sharedPageOf(d: FixtureData, s: SpaceData, p: StoredPage, reading: Reading, now: number): SharedPage {
  const openLinks: string[] = []
  const hide = (dest: string) => {
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(dest)) return dest
    const file = /^(?:\.{0,2}\/)*(assets\/.+)$/.exec(dest)
    if (file) return `/${file[1]}`
    const id = /[0-9A-Z]{10}/.exec(dest)?.[0]
    const code = codeOf(s, dest)
    if (!id || !readingOf(d, s, id, now)) return code
    if (!openLinks.includes(id)) openLinks.push(id)
    return `${code} "${id}"`
  }
  const cover = typeof p.meta.cover === 'string' ? p.meta.cover : ''
  const named = reading !== 'guest' && standsIn(d, s) === 'active'
  const { edit: may, title } = editingOf(d, s, p.id, reading)
  const newerFormat = isNewerFormat(p)
  const paused = reading === 'guest' && may && d.guests.refuses === 'full'
  const edit = may && !newerFormat && !paused
  const hidden = (body: string) => body.replace(DEST, (_, dest: string) => `](${hide(dest)})`)
  const rev = hash(JSON.stringify([p.meta, p.body]))
  const draft = s.drafts[p.id]
  const swept = s.swept[p.id]
  if (edit) {
    const key = `${d.auth.signedIn}/${p.id}`
    s.given = { ...s.given, [key]: new Map([...(s.given?.[key] ?? []), ...codesOf(s, p.body)]) }
  }
  return {
    id: p.id,
    space: named ? { id: s.info.id, name: s.info.name } : null,
    title: typeof p.meta.title === 'string' ? p.meta.title : '',
    body: hidden(p.body),
    cover: cover && hide(cover),
    updated: rfc3339(p.updated),
    rev,
    access: edit ? 'edit' : 'read',
    ...(newerFormat && { newerFormat }),
    ...(edit
      ? {
          editTitle: title,
          storeAfter: reading === 'link' && !named ? 6 : 2,
          ...(reading === 'guest'
            ? { guestEdit: 'on' as const }
            : { maxUpload: s.maxUpload ?? 10 << 20, attachmentTypes: attachmentTypesOf(d, tenantOfSpace(s)) }),
          ...(!draft && swept ? { committed: { version: swept.version, rev: swept.rev, textRev: swept.rev } } : {}),
        }
      : {}),
    ...(paused ? { guestEdit: 'full' as const } : {}),
    // (A guest has theirs also when they can only read by now.)
    ...(draft && (edit || reading === 'guest')
      ? {
          draft: {
            version: draft.version,
            baseRev: draft.baseRev,
            title: String(draft.meta.title ?? ''),
            body: hidden(draft.body),
            updated: rfc3339(draft.updated),
            stale: draft.baseRev !== rev,
          },
        }
      : {}),
    guest: reading === 'guest',
    openLinks,
    canExport: s.info.canExport !== false,
  }
}
