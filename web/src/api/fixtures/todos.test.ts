import { describe, expect, it } from 'vitest'
import { seedTodos } from './data/todos'
import { createFixtureServer, type FixtureServer } from './server'

// The fixture's to-dos (docs/api.md, "To-dos"): the order of the list, the count, the rules a page depends on, and that a
// to-do is its person's alone.

type R = { status: number; body: any }
const json = new Headers({ 'content-type': 'application/json' })
const NOW = Date.parse('2026-12-21T06:20:00Z')

function server(seed = true): FixtureServer {
  return createFixtureServer({
    mode: 'accounts',
    signedIn: true,
    empty: true,
    now: () => NOW,
    data: (d) => {
      d.spaces[0]!.pages.push({
        id: '01FXPAGE01',
        folder: '',
        file: 'a.md',
        meta: { id: '01FXPAGE01', title: 'A' },
        body: '',
        updated: NOW,
      })
      if (seed) seedTodos(d.todos, d.auth.users[0]!.id, d.spaces[0]!.info, NOW)
    },
  })
}
const call = (fx: FixtureServer, method: string, path: string, body?: unknown) =>
  fx.handle(method, path, body === undefined ? undefined : JSON.stringify(body), json) as R

describe('the list', () => {
  it('has the open ones by time with those with no time last, and the done ones newest first', () => {
    const fx = server()
    const open = call(fx, 'GET', '/api/todos').body.items
    const times = open.map((t: any) => t.remindAt)
    expect(times.at(-1)).toBeNull()
    const set = times.filter((x: string | null) => x !== null)
    expect(set).toEqual([...set].sort())
    expect(open.every((t: any) => t.done === null)).toBe(true)
    expect(call(fx, 'GET', '/api/todos?state=done').body.items.map((t: any) => t.title || t.pageTitle)).toEqual([
      '整理照片',
    ])
  })
  it('has a lost one with no space, a deleted page and one with no page', () => {
    const items = call(server(), 'GET', '/api/todos').body.items
    expect(items.find((t: any) => t.access === 'lost')).toMatchObject({ space: null, page: null, pageTitle: null })
    expect(items.find((t: any) => t.access === 'gone')).toMatchObject({ page: null })
    expect(items.find((t: any) => t.title === '给外婆买药')).toMatchObject({ space: null, access: 'ok' })
  })
  it('filters by organization: a to-do with no page belongs to none', () => {
    const fx = server()
    expect(call(fx, 'GET', '/api/todos?tenant=0000000000').body.items.every((t: any) => t.space !== null)).toBe(true)
    expect(call(fx, 'GET', '/api/todos?tenant=other').body.items).toEqual([])
  })
  it('pages with a cursor', () => {
    const fx = server()
    const first = call(fx, 'GET', '/api/todos?limit=3').body
    expect(first.items).toHaveLength(3)
    const rest = call(fx, 'GET', `/api/todos?limit=3&cursor=${first.next}`).body
    expect(rest.items.map((t: any) => t.id)).not.toContain(first.items[0].id)
  })
})

describe('the count', () => {
  it('is of the open to-dos with a time before the moment, a lost one not counted', () => {
    const fx = server()
    const all = call(fx, 'GET', '/api/todos/due?before=2099-01-01T00:00:00Z').body.count
    expect(all).toBe(5)
    expect(call(fx, 'GET', '/api/todos/due?before=2000-01-01T00:00:00Z').body.count).toBe(0)
  })
})

describe('making and changing', () => {
  it('makes a to-do with no page, email on unless said', () => {
    const fx = server(false)
    const made = call(fx, 'POST', '/api/todos', { title: '  水费  ' })
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ title: '水费', page: null, space: null, remindAt: null, email: true, rev: 1 })
    expect(call(fx, 'POST', '/api/todos', { title: 'x', email: false }).body.email).toBe(false)
  })
  it.each([
    ['an empty title', { title: ' ' }],
    ['a title of two lines', { title: 'a\nb' }],
    ['a title of 201 characters', { title: 'é'.repeat(201) }],
    ['a time without a zone', { title: 'x', remindAt: '2026-12-22T09:00:00+08:00' }],
    ['a time without an offset', { title: 'x', remindAt: '2026-12-22T09:00:00', tz: 'Asia/Shanghai' }],
    ['a time in the past', { title: 'x', remindAt: '2026-12-01T09:00:00+08:00', tz: 'Asia/Shanghai' }],
    ['a zone that is none', { title: 'x', remindAt: '2026-12-22T09:00:00+08:00', tz: 'Mars/Base' }],
    ['a repeat', { title: 'x', repeat: 'daily' }],
  ])('refuses %s', (_, body) => {
    const r = call(server(false), 'POST', '/api/todos', body)
    expect([r.status, r.body.error]).toEqual([400, 'invalid'])
  })
  it('refuses the 1,001st open one', () => {
    const fx = createFixtureServer({
      mode: 'accounts',
      signedIn: true,
      empty: true,
      now: () => NOW,
      data: (d) => {
        for (let i = 0; i < 1000; i++) d.todos.rows.push({ ...seedRow(d.auth.users[0]!.id), id: `01FTFULL${i}` })
      },
    })
    const r = call(fx, 'POST', '/api/todos', { title: 'x' })
    expect([r.status, r.body.error, r.body.limit]).toEqual([409, 'todos_full', 1000])
  })
  it('takes a time off with null and keeps a stale revision out', () => {
    const fx = server()
    const id = '01FTODO001'
    const off = call(fx, 'PATCH', `/api/todos/${id}`, { remindAt: null })
    expect(off.body).toMatchObject({ remindAt: null, rev: 2 })
    const stale = call(fx, 'PATCH', `/api/todos/${id}`, { done: true, rev: 1 })
    expect([stale.status, stale.body.error, stale.body.todo.rev]).toEqual([409, 'todo_changed', 2])
  })
  it('reopens a done one when a time is set', () => {
    const fx = server()
    const r = call(fx, 'PATCH', '/api/todos/01FTODO005', { remindAt: '2026-12-25T09:00:00+08:00', tz: 'Asia/Shanghai' })
    expect(r.body.done).toBeNull()
  })
  it('sets the email choice of every open one at once', () => {
    const fx = server()
    const r = call(fx, 'POST', '/api/todos/email', { email: false })
    expect(r.body.changed).toBeGreaterThan(0)
    expect(call(fx, 'GET', '/api/todos').body.items.every((t: any) => t.email === false)).toBe(true)
  })
  it('keeps no scope, and no one else’s to-do', () => {
    const fx = server()
    const scoped = fx.handle('GET', '/api/todos', undefined, new Headers({ 'PetalBook-Scope': 'x' })) as R
    expect([scoped.status, scoped.body.error]).toEqual([400, 'invalid'])
    for (const r of fx.data.todos.rows) r.owner = 'someone-else'
    expect(call(fx, 'GET', '/api/todos').body.items).toEqual([])
    expect(call(fx, 'DELETE', '/api/todos/01FTODO001').status).toBe(404)
  })
  it('is the device’s own list in a phone’s local engine, with no e-mail and no organizations', () => {
    const fx = createFixtureServer({ mode: 'single', local: true })
    ;(fx.data.auth as { local?: object }).local = { multiSpace: true, todos: true }
    expect(call(fx, 'POST', '/api/todos', { title: 'a', email: true }).body).toMatchObject({ emailAllowed: false })
    const list = call(fx, 'GET', '/api/todos').body
    expect([list.items.length, list.emailAllowed, 'emailOffBy' in list]).toEqual([1, false, false])
    expect(call(fx, 'GET', '/api/todos?tenant=0000000000').status).toBe(400)
    expect(call(fx, 'POST', '/api/todos/email', { email: false }).status).toBe(404)
  })
  it('is not offered in single-user mode', () => {
    const fx = createFixtureServer({ mode: 'single', empty: true })
    expect(call(fx, 'GET', '/api/todos').status).toBe(404)
  })
})

describe('the to-do on a page', () => {
  const page = () => '01FXPAGE01'
  const url = () => `/api/spaces/default/pages/${page()}/todo`
  it('is one for each person and page, made and changed by PUT, removed by DELETE', () => {
    const fx = server(false)
    expect(call(fx, 'GET', url()).body).toEqual({ todo: null, emailAllowed: true })
    const made = call(fx, 'PUT', url(), { remindAt: '2026-12-22T09:00:00+08:00', tz: 'Asia/Shanghai', email: false })
    expect(made.body).toMatchObject({ page: page(), email: false, remindAt: '2026-12-22T01:00:00Z' })
    const again = call(fx, 'PUT', url(), { email: true })
    expect(again.body.id).toBe(made.body.id)
    expect(again.body.rev).toBe(2)
    expect(call(fx, 'GET', '/api/todos').body.items).toHaveLength(1)
    expect(call(fx, 'DELETE', url()).status).toBe(204)
    expect(call(fx, 'GET', url()).body.todo).toBeNull()
  })
  it('says whether email may leave for the space, also when there is no to-do', () => {
    const fx = server(false)
    fx.data.todos.emailAllowed[fx.data.spaces[0]!.info.id] = false
    expect(call(fx, 'GET', url()).body).toEqual({ todo: null, emailAllowed: false, emailOffBy: 'organization' })
  })
  it('refuses a page that is not there', () => {
    expect(call(server(false), 'GET', '/api/spaces/default/pages/NOPE/todo').status).toBe(404)
  })
})

function seedRow(owner: string) {
  const fx = server()
  const row = { ...fx.data.todos.rows[0]! }
  row.owner = owner
  row.done = null
  return row
}

describe('one that repeats', () => {
  const at = { remindAt: '2027-01-31T09:00:00+08:00', tz: 'Asia/Shanghai' }
  const monthly = { unit: 'month', every: 1, until: null }
  it('keeps the first time of its rule, also when one time is put off', () => {
    const fx = server(false)
    const { id, repeat } = call(fx, 'POST', '/api/todos', { title: 'a', ...at, repeat: monthly }).body
    expect(repeat).toEqual({ ...monthly, from: '2027-01-31T09:00' })
    const off = call(fx, 'PATCH', `/api/todos/${id}`, { ...at, remindAt: '2027-02-01T11:00:00+08:00' }).body
    expect(off.repeat.from).toBe('2027-01-31T09:00')
    const next = call(fx, 'PATCH', `/api/todos/${id}`, { done: true }).body
    expect([next.done, next.remindAt]).toEqual([null, '2027-02-28T01:00:00Z'])
  })
  it('is done after its last day, and loses its rule with its time', () => {
    const fx = server(false)
    const make = (until: string | null) =>
      call(fx, 'POST', '/api/todos', { title: 'a', ...at, repeat: { ...monthly, until } }).body.id
    expect(call(fx, 'PATCH', `/api/todos/${make('2027-02-01')}`, { done: true }).body.done).not.toBeNull()
    expect(call(fx, 'PATCH', `/api/todos/${make(null)}`, { remindAt: null }).body.repeat).toBeNull()
  })
  it('refuses a rule that is none', () => {
    const fx = server(false)
    for (const repeat of [
      { unit: 'hour', every: 1 },
      { unit: 'day', every: 0 },
      { unit: 'day', every: 100 },
      { unit: 'day', every: 1, days: [1] },
      { unit: 'week', every: 1 },
      { unit: 'week', every: 1, days: [] },
      { unit: 'week', every: 1, days: [5, 1] },
      { unit: 'day', every: 1, until: '2027-01-30' },
    ])
      expect(call(fx, 'POST', '/api/todos', { title: 'a', ...at, repeat }).status, JSON.stringify(repeat)).toBe(400)
    expect(call(fx, 'POST', '/api/todos', { title: 'a', repeat: monthly }).status).toBe(400)
  })
  it('takes a time that has passed only where that is said', () => {
    const fx = server(false)
    const passed = { title: 'a', remindAt: '2026-12-01T01:00:00Z', tz: 'Asia/Shanghai' }
    expect(call(fx, 'POST', '/api/todos', passed).status).toBe(400)
    const body = call(fx, 'POST', '/api/todos', { ...passed, passed: true }).body
    expect([body.remindAt, body.firedAt]).toEqual(['2026-12-01T01:00:00Z', null])
  })
})
