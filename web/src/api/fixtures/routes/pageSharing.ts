// The routes of one page's sharing, of its link, and of a reader who has only the page (docs/api.md, "Sharing one page,
// and links"). The refusals are those a page of the app has to show.

import type { GeneralWho, OpenedLink, PageOpeners, PageSharing, SharedList } from '../../types.ts'
import {
  isLinkStep,
  newLink,
  openByLink,
  pageSharingOf,
  pairOf,
  rankOf,
  readingOf,
  recOf,
  setStep,
  sharedPageOf,
  stepAllowed,
  STEPS,
  hasOrganization,
} from '../data/pageSharing.ts'
import { isMember, withSharing } from '../data/sharing.ts'
import type { SpaceData, StoredPage } from '../data/model.ts'
import { find, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { pageOf, spaceOf } from './files.ts'
import { addressOf, checkSlug, publicOf, pushing, putOnSite, serving, slugsOf, takeOffSite } from './publish.ts'

const TEN_YEARS = 10 * 366 * 24 * 3600_000
const NOTHING = 'There is nothing here, or it is not shared with you.'

function accountsOnly(c: Ctx) {
  if (c.data.auth.mode === 'single' || c.data.auth.local) throw new Refusal(404, 'not_found', 'No such endpoint.')
}

function target(c: Ctx): { s: SpaceData; p: StoredPage } {
  accountsOnly(c)
  const s = spaceOf(c)
  if (!withSharing(c.data, s, s.info).permissions.length) throw new Refusal(404, 'not_found', 'No such space.')
  return { s, p: pageOf(s, c.params.id) }
}

function answer(c: Ctx, s: SpaceData, p: StoredPage): PageSharing {
  const on = publicOf(s, p) !== null
  const slug = on ? (slugsOf(s).get(p.id) ?? '') : ''
  const offered = on || ((serving(s) || pushing(s)) && stepAllowed(c.data, s, 'anyone'))
  return pageSharingOf(c.data, s, p, { offered, on, url: on ? addressOf(s, slug) : '', slug })
}

// One of the routes of the link: who manages the space, and an administrator only where it takes access away.
function ofLink(c: Ctx, narrows: boolean) {
  const t = target(c)
  if (!t.s.info.permissions.includes('manage'))
    throw new Refusal(403, 'no_permission', 'You need the manage permission for this.')
  if (!isMember(t.s) && !narrows)
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
  return { ...t, rec: recOf(t.s, t.p.id) }
}
function linkIn(rec: ReturnType<typeof recOf>) {
  if (!rec.link) throw new Refusal(404, 'not_found', 'The page has no link.')
  return rec.link
}

function save(c: Ctx): PageSharing {
  const { s, p } = target(c)
  const { who, access, site, slug } = c.body as { who: GeneralWho; access: string; site?: boolean; slug?: string }
  const known = STEPS.includes(who) && pairOf(who).access === access
  if (!known || (site && who !== 'anyone') || (slug !== undefined && !site))
    throw new Refusal(400, 'invalid', 'who and access are not a general access.')
  checkSlug(slug)
  if (who === 'organization' && !hasOrganization(s))
    throw new Refusal(409, 'no_organization', 'The space belongs to no organization.')
  const now = answer(c, s, p)
  const was = now.general.who
  const wantSite = who === 'anyone' ? (site ?? now.site.on) : false
  if (who === was && wantSite === now.site.on && (slug === undefined || slug === now.site.slug)) return now
  const current = { current: now }
  if (now.narrowOnly && (rankOf(who) > rankOf(was) || (wantSite && !now.site.on)))
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.', current)
  const ofLinkStep = isLinkStep(who) || isLinkStep(was) || wantSite !== now.site.on
  if (!now.can.people || (ofLinkStep && !now.can.link && !now.narrowOnly))
    throw new Refusal(403, 'no_permission', 'You need the manage permission for this.', current)
  if (!stepAllowed(c.data, s, who))
    throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.', current)
  try {
    if (wantSite) putOnSite(s, p, slug)
    else if (now.site.on) takeOffSite(s, p)
  } catch (e) {
    if (e instanceof Refusal) Object.assign(e.extra, current)
    throw e
  }
  setStep(c.data, s, p.id, who)
  return answer(c, s, p)
}

function setEnds(c: Ctx): PageSharing {
  const { s, p, rec } = ofLink(c, true)
  const { ends } = c.body as { ends?: string | null }
  const at = ends === null ? null : Date.parse(String(ends))
  if (at !== null && !(at > c.now() && at < c.now() + TEN_YEARS))
    throw new Refusal(400, 'invalid', 'ends is a moment to come within ten years, or null.')
  const link = linkIn(rec)
  if (!isMember(s) && (at === null || (link.ends !== null && at > link.ends)))
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
  link.ends = at
  return answer(c, s, p)
}

// The page for the one who asks, or the address in the space for a person who reads that.
function shared<T>(c: Ctx, then: (s: SpaceData, p: StoredPage) => T): T | { redirect: string } {
  accountsOnly(c)
  const all = [...c.data.spaces, ...c.data.admin.otherSpaces]
  const s = all.find((x) => x.info.id === c.params.space)
  const reading = s && readingOf(c.data, s, c.params.id, c.now())
  if (!s || !reading) throw new Refusal(404, 'not_found', NOTHING)
  if (reading === 'space') return { redirect: `/s/${s.info.id}/p/${c.params.id}` }
  return then(s, pageOf(s, c.params.id))
}
const pageFor = (c: Ctx) =>
  shared(c, (s, p) => sharedPageOf(c.data, s, p, readingOf(c.data, s, p.id, c.now()), c.now()))
const signedIn = (c: Ctx): string => {
  accountsOnly(c)
  if (!c.data.auth.signedIn) throw new Refusal(401, 'unauthenticated', 'Sign in first.')
  return c.data.auth.signedIn
}

const AT = '/api/spaces/:space/pages/:id/sharing'
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#8aa"/></svg>'

export const pageSharingRoutes: Route[] = [
  [
    'GET',
    AT,
    (c) => {
      const { s, p } = target(c)
      return answer(c, s, p)
    },
  ],
  ['PUT', AT, save],
  ['PATCH', `${AT}/link`, setEnds],
  [
    'POST',
    `${AT}/link/renew`,
    (c) => {
      const { s, p, rec } = ofLink(c, false)
      const { ends } = linkIn(rec)
      rec.link = newLink(c.data, ends !== null && ends > c.now() ? ends : null)
      return answer(c, s, p)
    },
  ],
  [
    'GET',
    `${AT}/opened`,
    (c): PageOpeners => {
      const { rec } = ofLink(c, true)
      const rows = rec.openers.filter((o) => o.blocked || o.link === rec.link?.id).sort((a, b) => b.at - a.at)
      const { items, next } = paged(rows, c.query)
      const people = items.map((o) => {
        const u = find(c.data.auth.users, (x) => x.id === o.user, 'the person')
        return { id: u.id, username: u.username, name: u.name, at: rfc3339(o.at), blocked: o.blocked }
      })
      return { people, next }
    },
  ],
  [
    'PUT',
    `${AT}/blocked/:user`,
    (c) => {
      const { rec } = ofLink(c, true)
      const o = rec.openers.find((x) => x.user === c.params.user)
      if (!o) throw new Refusal(404, 'user_not_found', 'That person did not open the page.')
      o.blocked = true
      return reply(204)
    },
  ],
  [
    'DELETE',
    `${AT}/blocked/:user`,
    (c) => {
      const { rec } = ofLink(c, false)
      rec.openers = rec.openers.filter((x) => x.user !== c.params.user || !x.blocked)
      return reply(204)
    },
  ],
  [
    'POST',
    '/api/links/:link/open',
    (c): OpenedLink => {
      accountsOnly(c)
      if (typeof c.body.key !== 'string') throw new Refusal(400, 'invalid', 'Key is what follows the #.')
      const o = openByLink(c.data, c.params.link, c.body.key, c.now())
      if (o === 'sign_in') throw new Refusal(401, 'sign_in_required', 'This page is for people with an account.')
      if (!o) throw new Refusal(404, 'not_found', NOTHING)
      return { kind: 'page', space: o.space, page: o.page, access: 'read', guest: o.guest }
    },
  ],
  [
    'GET',
    '/api/shared',
    (c): SharedList => {
      const who = signedIn(c)
      const rows = [...c.data.spaces, ...c.data.admin.otherSpaces]
        .flatMap((s) =>
          Object.entries(s.pageSharing ?? {}).flatMap(([page, rec]) => {
            const o = rec.openers.find((x) => x.user === who && x.link === rec.link?.id)
            const reading = readingOf(c.data, s, page, c.now())
            if (!o || o.blocked || !reading) return []
            const title = s.pages.find((p) => p.id === page)?.meta.title
            return [{ s, page, title: typeof title === 'string' ? title : '', at: o.at }]
          }),
        )
        .sort((a, b) => b.at - a.at)
      const { items, next } = paged(rows, c.query)
      return {
        items: items.map((x) => ({
          kind: 'page',
          space: x.s.info.id,
          page: x.page,
          title: x.title,
          at: rfc3339(x.at),
          access: 'read',
        })),
        next,
      }
    },
  ],
  ['GET', '/api/shared/:space/:id', pageFor],
  [
    'GET',
    '/api/shared/:space/:id/state',
    (c) => {
      const p = pageFor(c)
      return 'redirect' in p ? p : { rev: p.rev, access: p.access, pollAfter: 30 }
    },
  ],
  [
    'GET',
    '/api/shared/:space/:id/files/*',
    (c) => {
      const p = pageFor(c)
      if ('redirect' in p) return p
      const file = decodeURIComponent(c.path.slice(c.path.indexOf('/files/') + '/files'.length))
      if (p.cover !== file && !p.body.includes(`](${file})`)) throw new Refusal(404, 'not_found', NOTHING)
      return { ...reply(200, undefined, { 'Content-Type': 'image/svg+xml' }), bytes: new TextEncoder().encode(PICTURE) }
    },
  ],
  [
    'DELETE',
    '/api/shared/:space/:id/me',
    (c) => {
      const who = signedIn(c)
      const s = spaceOf(c)
      const rec = s.pageSharing?.[c.params.id]
      const o = rec?.openers.find((x) => x.user === who)
      if (o?.blocked) throw new Refusal(404, 'not_found', NOTHING)
      if (rec && o) rec.openers = rec.openers.filter((x) => x !== o)
      return reply(204)
    },
  ],
]
