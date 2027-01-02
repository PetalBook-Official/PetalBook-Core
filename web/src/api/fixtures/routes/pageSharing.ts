// The routes of one page's sharing, of its link, and of a reader who has only the page (docs/api.md, "Sharing one page,
// and links"). The refusals are those a page of the app has to show.

import { attachmentTypesOf } from '../data/attachmentTypes.ts'
import { allows, extOf } from '../../../lib/fileTypes.ts'
import type {
  FoundPerson,
  GeneralWho,
  OpenedLink,
  PageLevel,
  PageMeta,
  PageOpeners,
  PageSharing,
  PersonToAdd,
  SharedList,
} from '../../types.ts'
import {
  editingOf,
  inviteOf,
  isInsider,
  isLinkStep,
  mayEdit,
  mayOpen,
  newLink,
  pairAllowed,
  putBack,
  shownEmail,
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
import { blockedBy } from '../data/blocks.ts'
import { isMember, linkGives, numberOf, withSharing } from '../data/sharing.ts'
import type { DraftRec, SpaceData, StoredPage } from '../data/model.ts'
import { find, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { membershipsOf, tenantOfSpace } from '../places.ts'
import { pageTexts, refuseText } from '../data/words.ts'
import { commitDraft, newVersion } from './drafts.ts'
import { assetName, dropSame, pageOf, refuseNewer, revOf, sameParsed, spaceOf, writePage } from './files.ts'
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
  return pageSharingOf(c.data, s, p, { offered, on, url: on ? addressOf(s, slug) : '', slug }, c.now())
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
  const level: PageLevel = access === 'edit' ? 'edit' : 'read'
  const known = STEPS.includes(who) && pairOf(who, level).access === access
  if (!known || (site && who !== 'anyone') || (slug !== undefined && !site))
    throw new Refusal(400, 'invalid', 'who and access are not a general access.')
  checkSlug(slug)
  if (who === 'organization' && !hasOrganization(s))
    throw new Refusal(409, 'no_organization', 'The space belongs to no organization.')
  const now = answer(c, s, p)
  const was = now.general.who
  const wantSite = who === 'anyone' ? (site ?? now.site.on) : false
  const wider = level === 'edit' && now.general.access === 'read'
  if (
    who === was &&
    access === now.general.access &&
    wantSite === now.site.on &&
    (slug === undefined || slug === now.site.slug)
  )
    return now
  const current = { current: now }
  if (now.narrowOnly && (rankOf(who) > rankOf(was) || (wider && who !== 'members') || (wantSite && !now.site.on)))
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.', current)
  const ofLinkStep = isLinkStep(who) || isLinkStep(was) || wantSite !== now.site.on
  if (!now.can.people || (ofLinkStep && !now.can.link && !now.narrowOnly))
    throw new Refusal(403, 'no_permission', 'You need the manage permission for this.', current)
  if (!pairAllowed(c.data, s, pairOf(who, level)))
    throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.', current)
  try {
    if (wantSite && (!now.site.on || (slug !== undefined && slug !== now.site.slug)))
      refuseText(c.data, tenantOfSpace(s), pageTexts(s, p, slug))
    if (wantSite) putOnSite(s, p, slug)
    else if (now.site.on) takeOffSite(s, p)
  } catch (e) {
    if (e instanceof Refusal) Object.assign(e.extra, current)
    throw e
  }
  setStep(c.data, s, p.id, who, level)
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

// Who may change the people of a page; an administrator who is no member only takes away.
function ofPeople(c: Ctx, narrows = false) {
  const t = target(c)
  if (!t.s.info.permissions.includes('members'))
    throw new Refusal(403, 'no_permission', 'You need the members permission for this.')
  if (!isMember(t.s) && !narrows)
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
  const rec = recOf(t.s, t.p.id)
  return { ...t, rec, people: (rec.people ??= []), invited: (rec.invited ??= []) }
}
const levelOf = (v: unknown): PageLevel => {
  if (v !== 'read' && v !== 'edit') throw new Refusal(400, 'invalid', 'access is read or edit.')
  return v
}
function mayGive(c: Ctx, s: SpaceData, insider: boolean, access: PageLevel) {
  if (!mayOpen(c.data, s, insider) || (access === 'edit' && !mayEdit(c.data, s, insider)))
    throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.')
}

function findPeople(c: Ctx): { people: FoundPerson[] } {
  const { s } = ofPeople(c, true)
  const q = (c.query.get('q') ?? '').trim()
  if (q === '' || q.length > 100) throw new Refusal(400, 'invalid', 'q has from 1 to 100 characters.')
  const known = c.data.auth.users.filter((u) => {
    if (u.disabled || u.id === c.data.auth.signedIn) return false
    if (q.startsWith('@'))
      return (
        u.username === q.slice(1).toLowerCase() &&
        mayOpen(c.data, s, isInsider(c.data, s, u.id)) &&
        (isInsider(c.data, s, u.id) || !blockedBy(c.data, u.id, c.data.auth.signedIn ?? ''))
      )
    if (!isInsider(c.data, s, u.id)) return false
    return [u.name, u.username, shownEmail(c.data, s, u.id)].some((x) => x.toLowerCase().includes(q.toLowerCase()))
  })
  return {
    people: known.slice(0, 20).map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      email: shownEmail(c.data, s, u.id),
      outside: !isInsider(c.data, s, u.id),
    })),
  }
}

const INVITE_DAYS = 30 * 24 * 3600_000
function addPeople(c: Ctx): PageSharing {
  const { s, p, people, invited } = ofPeople(c)
  const list = c.body.people as PersonToAdd[]
  const access = levelOf(c.body.access)
  if (!Array.isArray(list) || list.length < 1 || list.length > 20)
    throw new Refusal(400, 'invalid', 'people has from 1 to 20 entries.')
  const d = c.data
  const wanted = list.map((x) => {
    if ('email' in x) {
      const email = x.email.trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Refusal(400, 'invalid', 'That is no email address.')
      const u = d.auth.users.find((y) => shownEmail(d, s, y.id) === email)
      // A holder who blocked the caller is invited like any address: nothing says there is an account.
      const hidden = !!u && !isInsider(d, s, u.id) && blockedBy(d, u.id, d.auth.signedIn ?? '')
      return u && !hidden ? { user: u.id } : { email }
    }
    const u = d.auth.users.find((y) => ('id' in x ? y.id === x.id : y.username === x.username.toLowerCase()))
    return { user: u?.id ?? '' }
  })
  // Someone outside whom the caller blocked is said so, and one who blocked the caller is as nobody; both before what
  // the settings allow, which would tell the two from nobody.
  const me = d.auth.signedIn ?? ''
  wanted.forEach((w, index) => {
    if (!('user' in w) || !w.user || isInsider(d, s, w.user) || people.some((x) => x.user === w.user)) return
    if (blockedBy(d, me, w.user) && !('email' in (list[index] as object)))
      throw new Refusal(409, 'blocked_person', 'You blocked this person.', { index })
    if (blockedBy(d, w.user, me)) throw new Refusal(404, 'user_not_found', 'There is no such person.', { index })
  })
  for (const w of wanted) mayGive(c, s, 'user' in w && (w.user === '' || isInsider(d, s, w.user!)), access)
  wanted.forEach((w, index) => {
    if (!('user' in w)) return
    const u = d.auth.users.find((y) => y.id === w.user)
    const suspended = membershipsOf(d, w.user!).some((m) => m.id === tenantOfSpace(s) && m.state === 'suspended')
    if (!u || u.disabled || suspended) throw new Refusal(404, 'user_not_found', 'There is no such person.', { index })
  })
  const fresh = wanted.filter((w) =>
    'user' in w ? !people.some((x) => x.user === w.user) : !invited.some((x) => x.email === w.email),
  )
  const max = numberOf(d, tenantOfSpace(s), 'sharing.peoplePerPage')
  if (fresh.length > 0 && people.length + invited.length + fresh.length > max)
    throw new Refusal(409, 'page_people_limit', 'The page has as many people as it may.', { current: { max } })
  const by = d.auth.signedIn ?? ''
  const now = c.now()
  for (const w of wanted) {
    const there = 'user' in w ? people.find((x) => x.user === w.user) : invited.find((x) => x.email === w.email)
    if (there) there.access = access
    else if ('user' in w) people.unshift({ user: w.user!, access, at: now, by })
    else
      invited.unshift({
        id: `pi${++d.counter}`,
        email: w.email!,
        access,
        at: now,
        sent: 1,
        expires: now + INVITE_DAYS,
        by,
      })
  }
  return answer(c, s, p)
}

function personAt(c: Ctx) {
  const t = ofPeople(c, true)
  const x = t.people.find((y) => y.user === c.params.user)
  return { ...t, x }
}
function inviteAt(c: Ctx) {
  const t = ofPeople(c, true)
  const x = t.invited.find((y) => y.id === c.params.invitation)
  if (!x) throw new Refusal(404, 'not_found', 'There is no such invitation.')
  return { ...t, x }
}
function setLevel(c: Ctx, s: SpaceData, x: { access: PageLevel }, insider: boolean) {
  const access = levelOf(c.body.access)
  if (access === 'edit' && x.access !== 'edit') {
    if (!isMember(s)) throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
    mayGive(c, s, insider, access)
  }
  x.access = access
}

// The page for the one who asks, or the address in the space for a person who reads that.
function shared<T>(c: Ctx, then: (s: SpaceData, p: StoredPage) => T): T | { redirect: string } {
  accountsOnly(c)
  const s = everySpace(c).find((x) => x.info.id === c.params.space)
  const reading = s && readingOf(c.data, s, c.params.id, c.now())
  if (!s || !reading) throw new Refusal(404, 'not_found', NOTHING)
  if (reading === 'space') return { redirect: `/s/${s.info.id}/p/${c.params.id}` }
  return then(s, pageOf(s, c.params.id))
}
const pageFor = (c: Ctx) =>
  shared(c, (s, p) => sharedPageOf(c.data, s, p, readingOf(c.data, s, p.id, c.now()), c.now()))

// The page for one who may change it, with the title they may give it.
function editable(c: Ctx) {
  accountsOnly(c)
  const s = everySpace(c).find((x) => x.info.id === c.params.space)
  const reading = s && readingOf(c.data, s, c.params.id, c.now())
  if (!s || !reading) throw new Refusal(404, 'not_found', NOTHING)
  const p = pageOf(s, c.params.id)
  const may = editingOf(c.data, s, p.id, reading)
  if (!may.edit) throw new Refusal(403, 'no_permission', 'You can only read this page.')
  refuseNewer(p.meta)
  const guest = reading === 'guest'
  return { s, p, may, guest, view: () => sharedPageOf(c.data, s, p, reading, c.now()) }
}
// The page itself, its versions and its files are for people with an account.
function withAccount(c: Ctx) {
  const e = editable(c)
  if (e.guest) throw new Refusal(403, 'no_permission', 'Without an account only the text can be changed.')
  return e
}
type Editable = ReturnType<typeof editable>
const placeOf = (c: Ctx) => `${c.params.space}/${c.params.id}`
const question = (n: number) =>
  new Refusal(403, 'captcha_required', 'Answer the picture question first.', {
    captcha: {
      required: true,
      provider: 'image',
      siteKey: '',
      id: `q${n}`,
      image: `data:image/svg+xml,${encodeURIComponent(PICTURE)}`,
    },
  })
function typed(c: Ctx, { s, p, may }: Editable): { meta: PageMeta; body: string } {
  const { title, body } = c.body as { title?: string; body: string }
  if (title !== undefined && title !== (p.meta.title ?? '') && !may.title)
    throw new Refusal(403, 'no_permission', 'Only people added by name can change the title.')
  const whole = putBack(s, p, c.data.auth.signedIn, body)
  if (whole === null) throw new Refusal(409, 'share_reference', 'The text refers to something that is not in the page.')
  return { meta: { ...structuredClone(p.meta), ...(title !== undefined ? { title } : {}) }, body: whole }
}
const sharedConflict = ({ view }: Editable) => {
  const { draft = null, committed, ...current } = view()
  return new Refusal(409, 'conflict', 'the page was changed', { current, draft, ...(committed ? { committed } : {}) })
}

const signedIn = (c: Ctx): string => {
  accountsOnly(c)
  if (!c.data.auth.signedIn) throw new Refusal(401, 'unauthenticated', 'Sign in first.')
  return c.data.auth.signedIn
}

const nameOf = (c: Ctx, user: string) => c.data.auth.users.find((x) => x.id === user)?.name ?? ''
const idOf = (c: Ctx, user: string) => (c.data.auth.users.some((x) => x.id === user) ? user : '')
const everySpace = (c: Ctx) => [...c.data.spaces, ...c.data.admin.otherSpaces]
const accessBy = (c: Ctx, space: string, page: string): PageLevel => {
  const s = everySpace(c).find((x) => x.info.id === space)!
  return editingOf(c.data, s, page, readingOf(c.data, s, page, c.now())).edit ? 'edit' : 'read'
}
function invitationOf(c: Ctx) {
  const who = signedIn(c)
  const s = everySpace(c).find((x) => x.info.id === c.params.space)
  const x = s && inviteOf(c.data, s, c.params.id, c.now())
  if (!s || !x) throw new Refusal(404, 'not_found', NOTHING)
  return { who, rec: recOf(s, c.params.id), x }
}
const invitations = (c: Ctx) =>
  everySpace(c).flatMap((s) =>
    Object.keys(s.pageSharing ?? {}).flatMap((page) => {
      const x = readingOf(c.data, s, page, c.now()) ? undefined : inviteOf(c.data, s, page, c.now())
      return x
        ? [
            {
              space: s.info.id,
              page,
              by: nameOf(c, x.by),
              byId: idOf(c, x.by),
              email: x.email,
              access: x.access,
              at: rfc3339(x.at),
            },
          ]
        : []
    }),
  )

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
  ['GET', `${AT}/find`, findPeople],
  ['POST', `${AT}/people`, addPeople],
  [
    'PATCH',
    `${AT}/people/:user`,
    (c) => {
      const { s, p, x } = personAt(c)
      if (!x) throw new Refusal(404, 'user_not_found', 'That person is not on the page.')
      setLevel(c, s, x, isInsider(c.data, s, x.user))
      return answer(c, s, p)
    },
  ],
  [
    'DELETE',
    `${AT}/people/:user`,
    (c) => {
      const { s, p, rec, x } = personAt(c)
      rec.people = rec.people!.filter((y) => y !== x)
      return answer(c, s, p)
    },
  ],
  [
    'PATCH',
    `${AT}/invited/:invitation`,
    (c) => {
      const { s, p, x } = inviteAt(c)
      setLevel(c, s, x, false)
      return answer(c, s, p)
    },
  ],
  [
    'DELETE',
    `${AT}/invited/:invitation`,
    (c) => {
      const { s, p, rec, x } = inviteAt(c)
      rec.invited = rec.invited!.filter((y) => y !== x)
      return answer(c, s, p)
    },
  ],
  [
    'POST',
    `${AT}/invited/:invitation/resend`,
    (c) => {
      const { s, p, x } = inviteAt(c)
      if (!isMember(s)) throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
      const wait = x.at + 600_000 - c.now()
      if (wait > 0) throw new Refusal(429, 'rate_limited', 'The invitation was sent a moment ago.')
      Object.assign(x, { at: c.now(), sent: x.sent + 1 })
      return answer(c, s, p)
    },
  ],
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
      if (!o.page) {
        const s = everySpace(c).find((x) => x.info.id === o.space)!
        const write = withSharing(c.data, s, s.info).permissions.includes('write')
        return { kind: 'space', space: o.space, page: '', access: write ? 'edit' : 'read', guest: false }
      }
      return { kind: 'page', space: o.space, page: o.page, access: accessBy(c, o.space, o.page), guest: o.guest }
    },
  ],
  [
    'GET',
    '/api/shared',
    (c): SharedList => {
      const who = signedIn(c)
      const whole = everySpace(c).flatMap((s) => {
        const access = linkGives(c.data, s, c.now())
        const at = s.sharing?.openers.find((o) => o.user === who)?.at ?? 0
        return access === 'none' ? [] : [{ s, page: '', title: s.info.name, at, by: '' }]
      })
      const rows = everySpace(c)
        .flatMap((s) =>
          Object.entries(s.pageSharing ?? {}).flatMap(([page, rec]) => {
            const o = rec.openers.find((x) => x.user === who && x.link === rec.link?.id && !x.blocked)
            const named = rec.people?.find((x) => x.user === who)
            const reading = readingOf(c.data, s, page, c.now())
            if ((!o && !named) || !reading) return []
            const title = s.pages.find((p) => p.id === page)?.meta.title
            const by = named ? nameOf(c, named.by) : ''
            return [{ s, page, title: typeof title === 'string' ? title : '', at: (named ?? o)!.at, by }]
          }),
        )
        .concat(whole)
        .sort((a, b) => b.at - a.at)
      const { items, next } = paged(rows, c.query)
      return {
        items: items.map((x) => ({
          kind: x.page ? 'page' : 'space',
          space: x.s.info.id,
          page: x.page,
          title: x.title,
          at: rfc3339(x.at),
          access: x.page
            ? accessBy(c, x.s.info.id, x.page)
            : linkGives(c.data, x.s, c.now()) === 'edit'
              ? 'edit'
              : 'read',
          by: x.by,
          ...(!x.page && x.s.info.icon ? { icon: x.s.info.icon } : {}),
        })),
        next,
        ...(c.query.get('cursor') ? {} : { invited: invitations(c) }),
      }
    },
  ],
  [
    'GET',
    '/api/shared/:space/:id',
    (c) => {
      const s = everySpace(c).find((x) => x.info.id === c.params.space)
      const left = s?.orphans?.[c.params.id]
      if (left && signedIn(c) && !s.pages.some((p) => p.id === c.params.id)) {
        const { version, baseRev, meta, body } = left
        throw new Refusal(404, 'not_found', 'No such page.', {
          draft: {
            version,
            baseRev,
            title: typeof meta.title === 'string' ? meta.title : '',
            body,
            updated: rfc3339(left.updated),
            stale: true,
          },
        })
      }
      const x = s && !readingOf(c.data, s, c.params.id, c.now()) && inviteOf(c.data, s, c.params.id, c.now())
      return x
        ? { invited: { by: nameOf(c, x.by), byId: idOf(c, x.by), email: x.email, access: x.access } }
        : pageFor(c)
    },
  ],
  [
    'POST',
    '/api/shared/:space/:id/accept',
    (c) => {
      const { who, rec, x } = invitationOf(c)
      rec.invited = rec.invited!.filter((y) => y !== x)
      const on = rec.people?.find((y) => y.user === who)
      if (on) on.access = x.access
      else rec.people = [{ user: who, access: x.access, at: c.now(), by: x.by }, ...(rec.people ?? [])]
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/shared/:space/:id/accept',
    (c) => {
      const who = signedIn(c)
      const s = everySpace(c).find((x) => x.info.id === c.params.space)
      const x = s && inviteOf(c.data, s, c.params.id, c.now())
      if (who && x) x.declined = true
      return reply(204)
    },
  ],
  [
    'POST',
    '/api/shared/:space/:id/guest',
    (c) => {
      const e = editable(c)
      if (!e.guest) throw new Refusal(404, 'not_found', NOTHING)
      const { guests } = c.data
      if (guests.refuses) throw new Refusal(429, 'guest_limit', 'Nobody more can edit.', { reason: guests.refuses })
      const { captcha } = c.body as { captcha?: { answer?: string } }
      if (guests.asks && captcha?.answer !== 'petal') throw question(c.data.counter++)
      guests.places.push(placeOf(c))
      return { storeAfter: 2 }
    },
  ],
  [
    'PUT',
    '/api/shared/:space/:id',
    (c) => {
      const e = withAccount(c)
      const next = typed(c, e)
      if (c.body.baseRev !== revOf(e.p)) throw sharedConflict(e)
      writePage(c.now(), e.s, e.p, next.meta, next.body)
      dropSame(e.s, e.p)
      return { ...e.view(), textRev: revOf(e.p) }
    },
  ],
  [
    'PUT',
    '/api/shared/:space/:id/draft',
    (c) => {
      const e = editable(c)
      const { s, p } = e
      if (e.guest && !c.data.guests.places.includes(placeOf(c)))
        throw c.data.guests.asks
          ? question(c.data.counter++)
          : new Refusal(429, 'guest_limit', 'Too many people edit.', { reason: 'page' })
      const before = s.drafts[p.id]
      if ((before?.version ?? '') !== (c.body.prev ?? '')) throw sharedConflict(e)
      const next = typed(c, e)
      const t = c.now()
      const d: DraftRec = {
        version: newVersion(c.data) + (c.body.mark ? `.${c.body.mark}` : ''),
        baseRev: c.body.baseRev,
        ...next,
        updated: t,
        first: before && before.baseRev === c.body.baseRev ? before.first : t,
      }
      s.drafts[p.id] = d
      delete s.swept[p.id]
      return { version: d.version, baseRev: d.baseRev, updated: rfc3339(t), stale: d.baseRev !== revOf(p) }
    },
  ],
  [
    'DELETE',
    '/api/shared/:space/:id/draft',
    (c) => {
      const gone = everySpace(c).find((x) => x.info.id === c.params.space)
      const left = gone?.orphans?.[c.params.id]
      if (left && signedIn(c)) {
        if (c.query.get('version') !== left.version) throw new Refusal(404, 'not_found', 'No such draft.')
        delete gone.orphans![c.params.id]
        return reply(204)
      }
      const e = editable(c)
      const { s, p } = e
      const [version, rev] = [c.query.get('version'), c.query.get('rev')]
      if (version && rev && revOf(p) !== rev) throw sharedConflict(e)
      if (version && s.drafts[p.id]?.version !== version) throw sharedConflict(e)
      delete s.drafts[p.id]
      delete s.swept[p.id]
      return reply(204)
    },
  ],
  [
    'POST',
    '/api/shared/:space/:id/commit',
    (c) => {
      const e = withAccount(c)
      const { s, p } = e
      const d = s.drafts[p.id]
      if (!d || d.version !== c.body.version) throw sharedConflict(e)
      if (d.baseRev !== revOf(p)) {
        if (!sameParsed(p, d)) throw sharedConflict(e)
        delete s.drafts[p.id]
        return e.view()
      }
      commitDraft(c.now(), s, p, d)
      return { ...e.view(), textRev: revOf(p) }
    },
  ],
  [
    'POST',
    '/api/shared/:space/:id/assets',
    (c) => {
      const { s, p } = withAccount(c)
      const bytes = c.raw ?? new Uint8Array()
      const given = c.query.get('name') ?? ''
      const types = attachmentTypesOf(c.data, tenantOfSpace(s))
      if (!allows(types, extOf(given)))
        throw new Refusal(415, 'file_type_not_allowed', 'Files of this type cannot be attached here.', {
          name: given,
          type: extOf(given),
          allowed: types,
        })
      const name = assetName(given, bytes)
      return reply(201, { path: `/assets/${p.id}/${name}`, name, size: bytes.length })
    },
  ],
  [
    'GET',
    '/api/shared/:space/:id/state',
    (c) => {
      const p = pageFor(c)
      return 'redirect' in p ? p : { rev: p.rev, access: p.access, pollAfter: 30, canExport: p.canExport }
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
      if (rec?.people) rec.people = rec.people.filter((x) => x.user !== who)
      if (rec && o) rec.openers = rec.openers.filter((x) => x !== o)
      return reply(204)
    },
  ],
]
