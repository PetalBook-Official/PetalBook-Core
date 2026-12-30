// To-dos with reminders (docs/api.md, "To-dos"): the person's own list, a to-do on a page, the count the sidebar shows and
// the person's choice of email for all. The fixture keeps the contract's rules that a page depends on (the title's length, a
// time that needs a zone, a reminder that lies in the past or too far ahead, one to-do for each person and page, a revision
// that must match, the limits of open and done to-dos, a page that must be there) and refuses an administrator's scope. The
// scheduler that fires a reminder is the server's: nothing here ever fires one.

import type { Todo, TodoRepeat } from '../../types.ts'
import type { TodoRec } from '../data/todos.ts'
import { newId, reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'
import { pageOf, spaceOf } from './files.ts'
import { inPlace, movedTo, nextOf, wallOf } from '../../../lib/repeat.ts'

export const TODO_MAX_OPEN = 1000
export const TODO_MAX_DONE = 200
const MINUTE = 60_000
const YEAR = 365 * 24 * 3_600_000

// A phone's local engine answers these routes for the device's own list (docs/api.md, "To-dos on the device"): no
// e-mail, no organizations.
const onDevice = (c: Ctx) => !!c.data.auth.local?.todos

const me = (c: Ctx) => {
  if (onDevice(c)) return { id: 'local' }
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  if (c.headers?.get('PetalBook-Scope')) throw new Refusal(400, 'invalid', 'These routes take no scope.')
  return u
}
const invalid = (m: string) => new Refusal(400, 'invalid', m)
const chars = (s: string) => [...s].length

const mine = (c: Ctx) => {
  const id = me(c).id
  return c.data.todos.rows.filter((r) => r.owner === id)
}
const one = (c: Ctx, id: string): TodoRec => {
  const r = mine(c).find((x) => x.id === id)
  if (!r) throw new Refusal(404, 'not_found', 'No such to-do.')
  return r
}
const allowed = (c: Ctx, space: string | null) => !onDevice(c) && c.data.todos.emailAllowed[space ?? ''] !== false

// Who turned email off for a space (the site for none), present only where it is off.
const offBy = (c: Ctx, space: string | null) => {
  if (allowed(c, space) || onDevice(c)) return {}
  const by = c.data.todos.emailOffBy[space ?? ''] ?? (space === null ? 'site' : 'organization')
  return by === 'unknown' ? {} : { emailOffBy: by }
}

const view = (c: Ctx, r: TodoRec): Todo => {
  const { owner: _owner, tenant: _tenant, ...rest } = r
  void _owner
  void _tenant
  const out: Todo = { ...rest, emailAllowed: allowed(c, r.space?.id ?? null), ...offBy(c, r.space?.id ?? null) }
  // A page's title is refreshed from the space's index.
  if (out.access === 'ok' && out.page && out.space) {
    const s = c.data.spaces.find((x) => x.info.id === out.space!.id)
    const p = s?.pages.find((x) => x.id === out.page)
    // (An engine of a device names it by the draft, as its lists do.)
    const meta = (onDevice(c) ? s?.drafts[out.page]?.meta : undefined) ?? p?.meta
    if (typeof meta?.title === 'string') out.pageTitle = meta.title
    if (s && !p && onDevice(c)) Object.assign(out, { access: 'gone', page: null })
  }
  return out
}

function checkTitle(title: unknown): string {
  if (typeof title !== 'string') throw invalid('A title is required.')
  const t = title.trim()
  if (chars(t) < 1 || chars(t) > 200 || /[\r\n]/.test(t)) throw invalid('A title is 1 to 200 characters on one line.')
  return t
}

// A time: RFC 3339 with an offset, between a minute ago and five years ahead (one that is known to have passed: from five
// years ago), and the zone it was chosen in.
function checkTime(c: Ctx, body: { remindAt?: unknown; tz?: unknown; passed?: unknown }) {
  const at = typeof body.remindAt === 'string' ? Date.parse(body.remindAt) : NaN
  if (Number.isNaN(at) || !/(Z|[+-]\d{2}:\d{2})$/.test(body.remindAt as string)) throw invalid('remindAt is RFC 3339.')
  const now = c.now()
  if (at < now - (body.passed === true ? 5 * YEAR : MINUTE) || at > now + 5 * YEAR)
    throw invalid('remindAt is out of range.')
  if (typeof body.tz !== 'string' || body.tz === '') throw invalid('A time needs a zone (tz).')
  try {
    new Intl.DateTimeFormat('en', { timeZone: body.tz })
  } catch {
    throw invalid('Not an IANA zone.')
  }
  return { remindAt: rfc3339(Math.floor(at / MINUTE) * MINUTE), tz: body.tz }
}

function reserved(body: Record<string, unknown>) {
  if ('rrule' in body) throw invalid('A rule is given as repeat.')
}
const UNITS = ['day', 'week', 'month', 'year']
// A rule for the time it begins at; null where there is none.
function checkRepeat(
  given: unknown,
  time: { remindAt: string | null; tz: string } | null,
  passed: unknown,
): TodoRepeat | null {
  if (given === null || given === undefined) return null
  if (!time?.remindAt) throw invalid('A repeat needs a time.')
  const { unit, every, days, until = null } = given as Record<string, any>
  if (!UNITS.includes(unit) || !Number.isInteger(every) || every < 1 || every > 99) throw invalid('Not a repeat.')
  const inOrder = (l: unknown[]) =>
    l.length > 0 && l.every((d, i) => Number.isInteger(d) && +d! >= 1 && +d! <= 7 && (i === 0 || +d! > +l[i - 1]!))
  if (unit === 'week' ? !Array.isArray(days) || !inOrder(days) : days !== undefined)
    throw invalid('Weeks, and only weeks, have days.')
  const { from: was, moved } = given as { from?: unknown; moved?: unknown }
  const isWall = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)
  const from = passed === true && isWall(was) ? was : wallOf(Date.parse(time.remindAt), time.tz)
  if (passed === true && moved && !isWall(moved)) throw invalid('moved is the time of a clock.')
  if (until !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(String(until)) || until < from.slice(0, 10)))
    throw invalid('A repeat ends on a day after it begins.')
  const apart = passed === true && isWall(moved) ? { moved } : {}
  return { unit, every, ...(unit === 'week' ? { days } : {}), until, from, ...apart }
}

function room(c: Ctx) {
  if (mine(c).filter((r) => r.done === null).length >= TODO_MAX_OPEN)
    throw new Refusal(409, 'todos_full', 'The to-do list is full.', { limit: TODO_MAX_OPEN })
}
// Marking one done deletes the oldest done one past the limit.
function trimDone(c: Ctx) {
  const done = mine(c)
    .filter((r) => r.done !== null)
    .sort((a, b) => (a.done! < b.done! ? -1 : 1))
  for (const r of done.slice(0, Math.max(0, done.length - TODO_MAX_DONE)))
    c.data.todos.rows.splice(c.data.todos.rows.indexOf(r), 1)
}

// What a patch changes, with the revision check; `remindAt: null` takes the time off.
function apply(c: Ctx, r: TodoRec, body: Record<string, any>) {
  reserved(body)
  if (body.rev !== undefined && body.rev !== r.rev)
    throw new Refusal(409, 'todo_changed', 'The to-do changed.', { todo: view(c, r) })
  const next: Partial<TodoRec> = {}
  if ('title' in body) next.title = r.page && body.title === '' ? '' : checkTitle(body.title)
  if ('remindAt' in body) {
    if (body.remindAt === null) Object.assign(next, { remindAt: null, repeat: null })
    else {
      const time = checkTime(c, body)
      // A time alone is for this one time of the rule.
      Object.assign(next, time, { repeat: movedTo(r, time.remindAt, time.tz) })
    }
  } else if ('tz' in body && typeof body.tz === 'string') next.tz = body.tz
  if ('repeat' in body) next.repeat = checkRepeat(body.repeat, { ...r, ...next }, body.passed)
  if (typeof body.email === 'boolean') next.email = body.email
  if (typeof body.done === 'boolean') next.done = body.done ? rfc3339(c.now()) : null
  // One that repeats goes on to its next time.
  const it = { ...r, ...next }
  const again = next.done && r.done === null ? nextOf(it, c.now()) : null
  if (again !== null) Object.assign(next, { done: null, remindAt: rfc3339(again), repeat: inPlace(it.repeat!) })
  // Setting a time on a done one reopens it.
  if (next.remindAt && !('done' in body)) next.done = null
  if (next.done === null && r.done !== null) room(c)
  Object.assign(r, next, { rev: r.rev + 1, updated: rfc3339(c.now()) })
  if (next.done) trimDone(c)
  return r
}

function pageRow(c: Ctx) {
  const u = me(c)
  const s = spaceOf(c)
  const page = pageOf(s, c.params.id)
  const row = mine(c).find((r) => r.space?.id === s.info.id && r.page === page.id)
  return { u, s, page, row }
}

export const todoRoutes: Route[] = [
  [
    'GET',
    '/api/todos',
    (c) => {
      const state = c.query.get('state') ?? 'open'
      if (state !== 'open' && state !== 'done') throw invalid('state is open or done.')
      const limit = Number(c.query.get('limit') ?? 50)
      if (!(limit >= 1 && limit <= 100)) throw invalid('limit is 1 to 100.')
      const tenant = c.query.get('tenant')
      const home = '0000000000'
      if (tenant !== null && onDevice(c)) throw invalid('The device has no organizations.')
      let rows = mine(c).filter((r) => (state === 'open' ? r.done === null : r.done !== null))
      if (tenant) rows = rows.filter((r) => r.space !== null && (r.tenant ?? home) === tenant)
      // Open: by time, those with no time last, then id. Done: newest done first.
      rows.sort(
        state === 'open'
          ? (a, b) =>
              (a.remindAt ? Date.parse(a.remindAt) : Infinity) - (b.remindAt ? Date.parse(b.remindAt) : Infinity) ||
              (a.id < b.id ? -1 : 1)
          : (a, b) => (a.done! < b.done! ? 1 : a.done! > b.done! ? -1 : a.id < b.id ? 1 : -1),
      )
      const from = c.query.get('cursor') ? Number(atob(c.query.get('cursor')!)) || 0 : 0
      const items = rows.slice(from, from + limit)
      return {
        items: items.map((r) => view(c, r)),
        asOf: new Date(c.now()).toISOString(),
        next: from + items.length < rows.length ? btoa(String(from + items.length)) : null,
        emailAllowed: allowed(c, null),
        ...offBy(c, null),
      }
    },
  ],
  [
    'GET',
    '/api/todos/due',
    (c) => {
      const before = Date.parse(c.query.get('before') ?? '')
      if (Number.isNaN(before)) throw invalid('before is RFC 3339.')
      const n = mine(c).filter(
        (r) => r.done === null && r.access !== 'lost' && r.remindAt !== null && Date.parse(r.remindAt) < before,
      ).length
      return { count: Math.min(100, n) }
    },
  ],
  [
    'POST',
    '/api/todos',
    (c) => {
      const u = me(c)
      // Sent before: it is there, as it is now, and nothing else is looked at.
      const id: unknown = c.body.id
      const there = mine(c).find((r) => r.id === id)
      if (there) return view(c, there)
      if (id !== undefined && (!/^[0-9a-f]{18}$/.test(String(id)) || c.data.todos.rows.some((r) => r.id === id)))
        throw invalid('That id cannot be used for a new to-do.')
      reserved(c.body)
      const title = checkTitle(c.body.title)
      const time = 'remindAt' in c.body && c.body.remindAt !== undefined ? checkTime(c, c.body) : null
      room(c)
      const now = rfc3339(c.now())
      const row: TodoRec = {
        id: typeof id === 'string' ? id : newId(c.data, '01FT'),
        title,
        space: null,
        page: null,
        pageTitle: null,
        access: 'ok',
        remindAt: time?.remindAt ?? null,
        tz: time?.tz ?? (typeof c.body.tz === 'string' ? c.body.tz : 'UTC'),
        email: c.body.email !== false,
        emailAllowed: true,
        repeat: checkRepeat(c.body.repeat, time, c.body.passed),
        done: c.body.done === true ? now : null,
        firedAt: null,
        late: false,
        rev: 1,
        created: now,
        updated: now,
        owner: u.id,
      }
      c.data.todos.rows.push(row)
      return reply(201, view(c, row))
    },
  ],
  // Registered before the `:id` routes: the same words are no id.
  [
    'POST',
    '/api/todos/email',
    (c) => {
      if (onDevice(c)) throw new Refusal(404, 'not_found', 'The device sends no e-mail.')
      if (typeof c.body.email !== 'boolean') throw invalid('email is true or false.')
      let changed = 0
      for (const r of mine(c))
        if (r.done === null && r.email !== c.body.email) {
          r.email = c.body.email
          r.rev++
          changed++
        }
      return { changed }
    },
  ],
  ['PATCH', '/api/todos/:id', (c) => view(c, apply(c, one(c, c.params.id), c.body))],
  [
    'DELETE',
    '/api/todos/:id',
    (c) => {
      const r = one(c, c.params.id)
      c.data.todos.rows.splice(c.data.todos.rows.indexOf(r), 1)
      return reply(204)
    },
  ],
  [
    'GET',
    '/api/spaces/:space/pages/:id/todo',
    (c) => {
      const { s, row } = pageRow(c)
      return { todo: row ? view(c, row) : null, emailAllowed: allowed(c, s.info.id), ...offBy(c, s.info.id) }
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/pages/:id/todo',
    (c) => {
      const { u, s, page, row } = pageRow(c)
      if (row) return view(c, apply(c, row, c.body))
      reserved(c.body)
      const time = c.body.remindAt !== undefined && c.body.remindAt !== null ? checkTime(c, c.body) : null
      const title = typeof c.body.title === 'string' && c.body.title !== '' ? checkTitle(c.body.title) : ''
      room(c)
      const now = rfc3339(c.now())
      const made: TodoRec = {
        id: newId(c.data, '01FT'),
        title,
        space: { id: s.info.id, name: s.info.name },
        page: page.id,
        pageTitle: typeof page.meta.title === 'string' ? page.meta.title : '',
        access: 'ok',
        remindAt: time?.remindAt ?? null,
        tz: time?.tz ?? 'UTC',
        email: c.body.email !== false,
        emailAllowed: true,
        repeat: checkRepeat(c.body.repeat, time, c.body.passed),
        done: c.body.done === true ? now : null,
        firedAt: null,
        late: false,
        rev: 1,
        created: now,
        updated: now,
        owner: u.id,
        tenant: s.tenant,
      }
      c.data.todos.rows.push(made)
      return view(c, made)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/pages/:id/todo',
    (c) => {
      const { row } = pageRow(c)
      if (row) c.data.todos.rows.splice(c.data.todos.rows.indexOf(row), 1)
      return reply(204)
    },
  ],
]
