// Reports (docs/api.md, "Reports and content rules"): sending one, and the administration's list, detail, copies, holding,
// overturning and closing. The fixture keeps the contract's limits, who handles what, one open report for a target, and
// that nobody reads a report about themselves or a space they own. It checks no permission key, as the rest of the
// fixtures do, and tells nobody by notification.

import {
  PERSON_ACTIONS,
  REPORT_ACTIONS,
  REPORT_CATEGORIES,
  REPORT_KINDS,
  REPORT_NOTE_MAX,
  REPORT_TEXT_MAX,
  REPORTS_CLOSED_AT_ONCE,
  type HandledBy,
  type ReportAction,
  type ReportCloseResult,
  type ReportDetail,
  type ReportItem,
  type ReportSent,
} from '../../types.ts'
import { DEMO_SHOT } from '../data/feedback.ts'
import { publicPageCopy, type ReportCopyRec, type ReportRec } from '../data/reports.ts'
import { find, newId, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actingTenant, HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import type { SpaceData } from '../data/model.ts'
import { me, person, scopeOf } from './feedback.ts'
import { revOf } from './files.ts'
import { serving, slugsOf } from './publish.ts'

export const REPORTS_PER_DAY = 20
const OVERDUE_MAX = 100
const COPIES_MAX = 3
const HOUR = 3_600_000
const DAY = 24 * HOUR

const chars = (s: string) => [...s].length
const invalid = (m: string) => new Refusal(400, 'invalid', m)
const gone = () => new Refusal(404, 'not_found', 'There is nothing to report there.')

const settingOf = (c: Ctx, key: string): number =>
  Number(c.data.admin.settings.find((s) => s.key === key)?.site.value ?? 0)

const nameOf = (c: Ctx, tenant: string) =>
  tenant === HOME_ID ? null : { id: tenant, name: c.data.admin.tenants.find((t) => t.id === tenant)?.name ?? '' }

const peopleOf = (c: Ctx, space: string) => {
  const rows = c.data.area.members[space] ?? []
  const who = (owner: boolean) =>
    rows
      .filter((m) => (m.role === 'owner') === owner)
      .flatMap((m) => c.data.auth.users.filter((u) => u.id === m.userId).map(person))
  return { owners: who(true), members: who(false).slice(0, 50) }
}

// What a report is about, and the copy of it. Everything the caller cannot read is the same 404.
type Found = Pick<ReportRec, 'kind' | 'title' | 'url' | 'space' | 'page' | 'person' | 'owners' | 'members'> & {
  tenant: string
  siteOnly: boolean
  copy: Pick<ReportCopyRec, 'format' | 'rev' | 'editor' | 'body' | 'files'>
}
function target(c: Ctx, t: Record<string, unknown>, by: string): Found {
  const base = { url: '', space: null, page: '', person: null, owners: [], members: [], siteOnly: false }
  const readable = (id: unknown): SpaceData => {
    const s = c.data.spaces.find((x) => x.info.id === id)
    if (!s || !s.info.permissions.includes('read')) throw gone()
    if (s.info.personal) throw invalid('Nobody else is in a personal space.')
    return s
  }
  switch (t.kind) {
    case 'public_page':
    case 'publisher': {
      const m = /^\/p\/([a-z0-9-]{1,63})\/([^/?#]*)$/.exec(typeof t.url === 'string' ? t.url : '')
      if (!m) throw invalid('`url` is the path of a public page.')
      const s = c.data.spaces.find((x) => serving(x) && x.publishing.section.slug === m[1])
      if (!s) throw gone()
      const slug = decodeURIComponent(m[2])
      const page = slug === '' ? undefined : s.pages.find((p) => slugsOf(s).get(p.id) === slug)
      if (slug !== '' && !page) throw gone()
      const site = s.publishing.section.title || s.info.name
      const title = t.kind === 'publisher' || !page ? site : String(page.meta.title ?? '')
      const people = peopleOf(c, s.info.id)
      return {
        ...base,
        ...people,
        kind: t.kind,
        title,
        url: t.kind === 'publisher' ? `/p/${m[1]}/` : m[0],
        space: { id: s.info.id, name: '' },
        page: t.kind === 'public_page' ? (page?.id ?? '') : '',
        tenant: tenantOfSpace(s),
        siteOnly: true,
        copy:
          t.kind === 'publisher'
            ? {
                format: 'facts',
                rev: '',
                editor: '',
                files: [],
                body: { name: site, url: `/p/${m[1]}/`, owners: people.owners },
              }
            : {
                format: 'html',
                rev: page ? revOf(page) : '',
                editor: '',
                files: [],
                body: publicPageCopy('en-US', site, title, page ? page.body.split('\n\n') : []),
              },
      }
    }
    case 'page': {
      const s = readable(t.space)
      const p = s.pages.find((x) => x.id === t.page)
      if (!p) throw gone()
      return {
        ...base,
        ...peopleOf(c, s.info.id),
        kind: 'page',
        title: String(p.meta.title ?? ''),
        space: { id: s.info.id, name: s.info.name },
        page: p.id,
        tenant: tenantOfSpace(s),
        copy: { format: 'markdown', rev: revOf(p), editor: p.editor?.name ?? '', body: p.body, files: [] },
      }
    }
    case 'space': {
      const s = readable(t.space)
      const people = peopleOf(c, s.info.id)
      return {
        ...base,
        ...people,
        kind: 'space',
        title: s.info.name,
        space: { id: s.info.id, name: s.info.name },
        tenant: tenantOfSpace(s),
        copy: { format: 'facts', rev: '', editor: '', files: [], body: { name: s.info.name, owners: people.owners } },
      }
    }
    case 'person': {
      if (t.user === by) throw invalid('You cannot report yourself.')
      const u = c.data.auth.users.find((x) => x.id === t.user)
      if (!u) throw gone()
      const at = t.space === undefined ? actingTenant(c) : tenantOfSpace(readable(t.space))
      const inside = membershipsOf(c.data, u.id).some((m) => m.id === at && m.state === 'active')
      return {
        ...base,
        kind: 'person',
        title: u.name || u.username,
        person: person(u),
        tenant: inside ? at : HOME_ID,
        copy: { format: 'facts', rev: '', editor: '', files: [], body: { name: u.name, username: u.username } },
      }
    }
  }
  throw invalid(`\`kind\` is one of ${REPORT_KINDS.join(', ')}.`)
}

const sameTarget = (a: ReportRec, f: Found) =>
  a.kind === f.kind &&
  (a.space?.id ?? '') === (f.space?.id ?? '') &&
  a.page === f.page &&
  (f.kind !== 'person' || a.person?.id === f.person?.id)

function send(c: Ctx) {
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  const u = me(c)
  const b = c.body ?? {}
  if (b.to !== undefined && b.to !== 'organisation' && b.to !== 'site') throw invalid('`to` is organization or site.')
  if (!REPORT_CATEGORIES.includes(b.category)) throw invalid('That is not a category.')
  const text = b.text === undefined ? '' : b.text
  if (typeof text !== 'string' || chars(text) > REPORT_TEXT_MAX || text.includes('\u0000'))
    throw invalid('The text is at most 2,000 characters.')
  if (b.category === 'other' && text.trim() === '') throw invalid('Say what the problem is.')
  const store = c.data.admin.reports
  const mine = store.items.flatMap((r) => r.entries).filter((e) => e.user?.id === u.id && e.at > c.now() - DAY)
  if (mine.length >= REPORTS_PER_DAY) {
    const wait = Math.max(1, Math.ceil((Math.min(...mine.map((e) => e.at)) + DAY - c.now()) / 1000))
    return reply(
      429,
      { error: 'rate_limited', message: 'At most twenty reports a day.' },
      { 'Retry-After': String(wait) },
    )
  }
  const f = target(c, (b.target ?? {}) as Record<string, unknown>, u.id)
  const to: HandledBy =
    f.siteOnly || f.tenant === HOME_ID || b.category === 'child_safety' || b.to === 'site' ? 'site' : 'organisation'
  const tenant = to === 'site' ? HOME_ID : f.tenant
  const respondHours = settingOf(c, 'moderation.respondHours')
  const sent: ReportSent = { to, respondHours }
  const entry = { user: person(u), category: b.category, text, at: c.now() }
  const same = store.items.filter((r) => r.to === to && r.tenant === tenant && sameTarget(r, f))
  const open = same.find((r) => r.state === 'open')
  if (!open) {
    const before = same.find(
      (r) =>
        r.outcome?.actions.length === 0 &&
        r.category === b.category &&
        r.copies.at(-1)?.rev === f.copy.rev &&
        r.entries.some((e) => e.user?.id === u.id),
    )
    if (before) {
      before.count++
      return reply(200, { ...sent, reviewed: true } satisfies ReportSent)
    }
  }
  const copy = (n: number): ReportCopyRec => ({ ...f.copy, n, at: c.now() })
  if (open) {
    const had = open.entries.findIndex((e) => e.user?.id === u.id)
    if (had >= 0) open.entries[had] = entry
    else {
      open.entries.push(entry)
      open.count++
    }
    open.last = c.now()
    if (b.category === 'child_safety') Object.assign(open, { category: 'child_safety', due: open.created })
    if (open.copies.at(-1)?.rev !== f.copy.rev) {
      const n = Math.min(open.copies.length + 1, COPIES_MAX)
      open.copies.splice(n - 1, 1, copy(n))
    }
    return reply(201, sent)
  }
  store.items.push({
    id: newId(c.data, '01RP'),
    to,
    tenant,
    kind: f.kind,
    state: 'open',
    category: b.category,
    count: 1,
    title: f.title,
    url: f.url,
    space: f.space,
    page: f.page,
    person: f.person,
    organization: nameOf(c, f.tenant),
    created: c.now(),
    last: c.now(),
    due: b.category === 'child_safety' ? c.now() : c.now() + respondHours * HOUR,
    held: false,
    outcome: null,
    entries: [entry],
    copies: [copy(1)],
    owners: f.owners,
    members: f.members,
  })
  return reply(201, sent)
}

// What the caller handles: the site's reports in the site's scope, an organization's in its own; never one about
// themselves or about a space they own.
function handled(c: Ctx): (r: ReportRec) => boolean {
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  const u = me(c)
  const scope = scopeOf(c)
  const site = scope === null && u.siteAdmin === true
  const tenant = scope ?? actingTenant(c)
  if (!site && tenant === HOME_ID) throw invalid('These reports are read in the site’s console.')
  return (r) =>
    (site ? r.to === 'site' : r.to === 'organisation' && r.tenant === tenant) &&
    r.person?.id !== u.id &&
    !r.owners.some((o) => o.id === u.id)
}
const one = (c: Ctx): ReportRec => {
  const is = handled(c)
  return find(c.data.admin.reports.items, (r) => r.id === c.params.id && is(r), 'the report')
}

const itemOf = (r: ReportRec): ReportItem => ({
  id: r.id,
  to: r.to,
  kind: r.kind,
  state: r.state,
  category: r.category,
  count: r.count,
  title: r.title,
  url: r.url,
  space: r.space,
  person: r.person,
  organization: r.organization,
  created: rfc3339(r.created),
  last: rfc3339(r.last),
  due: rfc3339(r.due),
  held: r.held,
  outcome: r.outcome && {
    ...r.outcome,
    at: rfc3339(r.outcome.at),
    overturned: r.outcome.overturned && {
      at: rfc3339(r.outcome.overturned.at),
      note: r.outcome.overturned.note,
    },
  },
})

// Which actions fit what was reported and who handles it.
function fits(r: ReportRec): ReportAction[] {
  if (r.state === 'closed') return []
  const is: Record<ReportAction, boolean> = {
    warn: true,
    unpublish_space: r.kind === 'public_page' || r.kind === 'publisher' || r.kind === 'space',
    // A personal space is not disabled through a report; only a public page can be of one.
    disable_space: r.space !== null && r.owners.length + r.members.length > 1,
    suspend_member: r.to === 'organisation',
    clear_profile: r.to === 'site',
    disable_account: r.to === 'site',
  }
  return REPORT_ACTIONS.filter((a) => is[a])
}

const sizeOf = (x: ReportCopyRec) =>
  new TextEncoder().encode(typeof x.body === 'string' ? x.body : JSON.stringify(x.body)).length

function detailOf(c: Ctx, r: ReportRec): ReportDetail {
  const is = handled(c)
  const about = r.person ? 'person' : r.space ? 'space' : null
  const earlier = c.data.admin.reports.items.filter(
    (x) =>
      x !== r &&
      is(x) &&
      x.created < r.created &&
      x.outcome !== null &&
      x.outcome.overturned === null &&
      (about === 'person' ? x.person?.id === r.person?.id : x.space?.id === r.space?.id),
  )
  const acted = earlier.filter((x) => x.outcome!.actions.length > 0).length
  return {
    ...itemOf(r),
    entries: r.entries.slice(0, 50).map((e) => ({
      user: e.user,
      category: e.category,
      filter: e.filter ?? false,
      text: e.text,
      created: rfc3339(e.at),
    })),
    copies: r.copies.map((x) => ({
      n: x.n,
      format: x.format,
      created: rfc3339(x.at),
      editor: x.editor,
      bytes: sizeOf(x),
      files: x.files,
    })),
    owners: r.owners,
    members: r.to === 'site' && r.organization ? [] : r.members,
    earlier: about && { about, action: acted, none: earlier.length - acted },
    actions: fits(r),
  }
}

// What an action does to the fixture's own data, where it has the space or the person.
function act(c: Ctx, r: ReportRec, action: ReportAction, who: string, note: string): { username?: string } {
  const s = [...c.data.spaces, ...c.data.admin.otherSpaces].find((x) => x.info.id === r.space?.id)
  const u = c.data.auth.users.find((x) => x.id === who)
  if (action === 'unpublish_space' && s) s.publishing.takenDown = { at: c.now(), reason: note, by: r.to }
  if (action === 'disable_space' && s) {
    s.info.disabled = true
    s.disabledBySite = r.to === 'site'
  }
  if (action === 'suspend_member') {
    const m = c.data.admin.members[r.tenant]?.find((x) => x.userId === who)
    if (m) m.state = 'suspended'
  }
  if (action === 'disable_account' && u) u.disabled = true
  if (action === 'clear_profile') {
    const username = `user-${newId(c.data, '').toLowerCase()}`
    if (u) Object.assign(u, { username, name: username, avatar: undefined })
    return { username }
  }
  return {}
}

function close(c: Ctx) {
  const is = handled(c)
  const b = c.body ?? {}
  const ids: unknown[] = Array.isArray(b.ids) ? b.ids : []
  if (
    ids.length === 0 ||
    ids.length > REPORTS_CLOSED_AT_ONCE ||
    new Set(ids).size !== ids.length ||
    !ids.every((x) => typeof x === 'string')
  )
    throw invalid('Give 1 to 50 reports.')
  const actions = REPORT_ACTIONS.filter((a) => Array.isArray(b.actions) && b.actions.includes(a))
  if (!Array.isArray(b.actions) || actions.length !== b.actions.length) throw invalid('That is not an action.')
  const note = typeof b.note === 'string' ? b.note.trim() : ''
  if (chars(note) > REPORT_NOTE_MAX || (actions.length > 0 && note === ''))
    throw invalid('A note of at most 1,000 characters goes with an action.')
  const by = person(me(c))
  const results = ids.map((id): ReportCloseResult => {
    const r = c.data.admin.reports.items.find((x) => x.id === id && is(x))
    if (!r) return { id: id as string, error: 'not_found' }
    if (r.state === 'closed') return { id: r.id, error: 'conflict' }
    const bad = actions.find((a) => !fits(r).includes(a))
    if (bad) return { id: r.id, error: 'invalid', action: bad }
    // A report of a person is about them; on another kind the handler names any account (of the organization, to
    // suspend a member).
    if (r.kind === 'person' && b.person !== undefined && b.person !== r.person?.id)
      return { id: r.id, error: 'invalid' }
    const named = c.data.auth.users.find((u) => u.id === b.person)
    const who = r.person ?? [...r.owners, ...r.members].find((p) => p.id === b.person) ?? (named ? person(named) : null)
    const needs = actions.find((a) => PERSON_ACTIONS.includes(a))
    if (needs && !who) return { id: r.id, error: 'invalid', action: needs }
    const done = actions.map((a) => act(c, r, a, who?.id ?? '', note)).find((x) => x.username)
    r.state = 'closed'
    if (needs) r.person = who
    r.outcome = { actions, note, at: c.now(), by, overturned: null }
    return { id: r.id, ...done }
  })
  return { results }
}

export const reportRoutes: Route[] = [
  ['POST', '/api/reports', send],
  [
    'GET',
    '/api/admin/reports',
    (c) => {
      const is = handled(c)
      const state = c.query.get('state') ?? 'open'
      if (state !== 'open' && state !== 'closed') throw invalid('`state` is open or closed.')
      const mine = c.data.admin.reports.items.filter(is)
      const rows = mine
        .filter((r) => r.state === state)
        .filter((r) => !c.query.get('space') || r.space?.id === c.query.get('space'))
        .filter((r) => !c.query.get('person') || r.person?.id === c.query.get('person'))
        .sort((a, b) => (state === 'open' ? 1 : -1) * (a.due - b.due || (a.id < b.id ? -1 : 1)))
      const page = paged(rows, c.query)
      const overdue = mine.filter((r) => r.state === 'open' && r.due <= c.now()).length
      return { items: page.items.map(itemOf), next: page.next || null, overdue: Math.min(overdue, OVERDUE_MAX) }
    },
  ],
  ['POST', '/api/admin/reports/close', close],
  ['GET', '/api/admin/reports/:id', (c) => detailOf(c, one(c))],
  [
    'PATCH',
    '/api/admin/reports/:id',
    (c) => {
      const r = one(c)
      const b = c.body ?? {}
      if (typeof b.held === 'boolean' && b.overturned === undefined) {
        r.held = b.held
        return detailOf(c, r)
      }
      const note = b.note === undefined ? '' : b.note
      if (b.overturned !== true || b.held !== undefined || typeof note !== 'string' || chars(note) > REPORT_NOTE_MAX)
        throw invalid('Send `held`, or `overturned` with an optional note.')
      if (!r.outcome || r.outcome.actions.length === 0 || r.outcome.overturned)
        throw new Refusal(409, 'conflict', 'There is no decision to withdraw.')
      r.outcome.overturned = { at: c.now(), note }
      return detailOf(c, r)
    },
  ],
  [
    'GET',
    '/api/admin/reports/:id/copies/:n',
    (c) => {
      const x = find(one(c).copies, (y) => String(y.n) === c.params.n, 'the copy')
      if (x.format === 'facts') return x.body
      if (x.format === 'markdown') return { text: x.body }
      return Object.assign(reply(200), {
        bytes: new TextEncoder().encode(x.body as string),
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      })
    },
  ],
  [
    'GET',
    '/api/admin/reports/:id/copies/:n/files/:m',
    (c) => {
      const x = find(one(c).copies, (y) => String(y.n) === c.params.n, 'the copy')
      const f = x.files[Number(c.params.m)]
      if (!f?.kept) throw new Refusal(404, 'not_found', 'That file was not kept.')
      return Object.assign(reply(200), {
        bytes: DEMO_SHOT,
        headers: {
          'Content-Type': f.type,
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      })
    },
  ],
]
