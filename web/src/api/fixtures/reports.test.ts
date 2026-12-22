import { describe, expect, it } from 'vitest'
import type { ReportDetail, ReportInput, ReportList } from '../types'
import { seedSiteReports } from './data/reports'
import { sharedSpace } from './data/model'
import { addPerson } from './data/scenes'
import { createFixtureServer, type FixtureServer } from './server'

const NOW = Date.parse('2026-12-21T08:00:00Z')

// A server with a person to report, a shared space with a page, and the signed-in administrator, who owns nothing in it.
function scene() {
  const fx = createFixtureServer({ mode: 'accounts', signedIn: true, now: () => NOW })
  const d = fx.data
  const olive = addPerson(d, 'olive')
  const s = sharedSpace(d, 'viewer', 'Team')
  d.area.members[s.info.id] = [
    { userId: olive.id, role: 'owner' },
    { userId: d.auth.users[0]!.id, role: 'viewer' },
  ]
  s.pages.push({
    id: 'PG1',
    folder: '',
    file: 'a.md',
    meta: { id: 'PG1', title: 'Plan' },
    body: 'text\n',
    updated: NOW,
  })
  return { fx, d, olive, s, page: { kind: 'page' as const, space: s.info.id, page: 'PG1' } }
}
const handle = (fx: FixtureServer, method: string, path: string, body?: unknown, headers?: Headers) =>
  fx.handle(method, path, body === undefined ? undefined : JSON.stringify(body), headers)
const send = (fx: FixtureServer, input: Partial<ReportInput>) => handle(fx, 'POST', '/api/reports', input)
const list = (fx: FixtureServer, q = '') => fx.call('GET', `/api/admin/reports${q}`).body as ReportList
const detail = (fx: FixtureServer, id: string) => fx.call('GET', `/api/admin/reports/${id}`).body as ReportDetail

describe('sending a report', () => {
  it('goes to the site from the personal home, with a copy, and says nothing of earlier ones', () => {
    const { fx, page } = scene()
    const r = send(fx, { target: page, category: 'spam' })
    expect([r.status, r.body]).toEqual([201, { to: 'site', respondHours: 72 }])
    const [item] = list(fx).items
    expect(item).toMatchObject({ kind: 'page', title: 'Plan', count: 1, organization: null })
    const got = detail(fx, item!.id)
    expect(got.copies).toMatchObject([{ n: 1, format: 'markdown' }])
    expect(fx.call('GET', `/api/admin/reports/${item!.id}/copies/1`).body).toEqual({ text: 'text\n' })
  })

  it('joins the open report, replacing what the person said, and keeps another copy of a changed page', () => {
    const { fx, s, page } = scene()
    send(fx, { target: page, category: 'spam', text: 'one' })
    s.pages[0]!.body = 'changed\n'
    send(fx, { target: page, category: 'child_safety', text: 'two' })
    const all = list(fx)
    expect(all.items).toHaveLength(1)
    expect(all.overdue).toBe(1)
    const got = detail(fx, all.items[0]!.id)
    expect([got.count, got.category, got.entries.map((e) => e.text), got.copies.length]).toEqual([
      1,
      'child_safety',
      ['two'],
      2,
    ])
  })

  it('is refused for what cannot be read, for oneself, and for "other" without a text', () => {
    const { fx, d, page } = scene()
    expect(send(fx, { target: { ...page, page: 'none' }, category: 'spam' }).status).toBe(404)
    expect(send(fx, { target: { kind: 'space', space: 'none' }, category: 'spam' }).status).toBe(404)
    expect(send(fx, { target: { kind: 'public_page', url: '/p/none/x' }, category: 'spam' }).status).toBe(404)
    expect(send(fx, { target: { kind: 'person', user: d.auth.users[0]!.id }, category: 'spam' }).status).toBe(400)
    expect(send(fx, { target: page, category: 'other', text: ' ' }).status).toBe(400)
  })

  it('of a version closed without action is only counted', () => {
    const { fx, page } = scene()
    send(fx, { target: page, category: 'spam' })
    const id = list(fx).items[0]!.id
    handle(fx, 'POST', '/api/admin/reports/close', { ids: [id], actions: [] })
    const again = send(fx, { target: page, category: 'spam' })
    expect([again.status, again.body]).toEqual([200, { to: 'site', respondHours: 72, reviewed: true }])
    expect(list(fx).items).toEqual([])
    expect(send(fx, { target: page, category: 'hate' }).status).toBe(201)
  })
})

describe('handling reports', () => {
  const seeded = () => {
    const x = scene()
    seedSiteReports(x.d.admin.reports.items, NOW)
    return x
  }

  it('lists by due time, the child safety ones first among those just made, with the number overdue', () => {
    const { fx } = seeded()
    const all = list(fx)
    expect(all.items.map((r) => r.id)).toEqual(['01RPSITE01', '01RPSITE02', '01RPSITE03'])
    expect(all.overdue).toBe(2)
    expect(list(fx, '?state=closed').items).toHaveLength(3)
    expect(list(fx, '?limit=1').items).toHaveLength(1)
  })

  it('hides a report from the person it is about and from the owners of the space', () => {
    const { fx, d } = seeded()
    const me = d.auth.users[0]!
    d.admin.reports.items.find((r) => r.id === '01RPSITE01')!.owners = [me]
    d.admin.reports.items.find((r) => r.id === '01RPSITE03')!.person = me
    expect(list(fx).items.map((r) => r.id)).toEqual(['01RPSITE02'])
    expect(handle(fx, 'GET', '/api/admin/reports/01RPSITE01').status).toBe(404)
  })

  it('closes each by itself, and withdraws a decision once', () => {
    const { fx } = seeded()
    const close = (body: object) => handle(fx, 'POST', '/api/admin/reports/close', body)
    expect(close({ ids: ['01RPSITE01'], actions: ['warn'] }).status).toBe(400)
    const r = close({
      ids: ['01RPSITE01', '01RPSITE03', '01RPSITE04', 'none'],
      actions: ['unpublish_space'],
      note: 'x',
    })
    expect(r.body).toEqual({
      results: [
        { id: '01RPSITE01' },
        { id: '01RPSITE03', error: 'invalid', action: 'unpublish_space' },
        { id: '01RPSITE04', error: 'conflict' },
        { id: 'none', error: 'not_found' },
      ],
    })
    const withdraw = () => handle(fx, 'PATCH', '/api/admin/reports/01RPSITE01', { overturned: true, note: 'sorry' })
    expect((withdraw().body as ReportDetail).outcome?.overturned?.note).toBe('sorry')
    expect(withdraw().status).toBe(409)
  })
})

describe('what the site did', () => {
  it('is not undone by an organization', () => {
    const { fx, s } = scene()
    const org = new Headers({ 'petalbook-scope': 'tenant:0000000000' })
    const call = (method: string, path: string, headers?: Headers) =>
      handle(fx, method, `/api/admin/spaces/${s.info.id}/${path}`, { reason: 'x' }, headers)
    expect(call('POST', 'disable').status).toBeLessThan(300)
    expect(call('POST', 'publishing/takedown').status).toBe(204)
    expect(call('POST', 'enable', org).body).toMatchObject({ error: 'site_decision' })
    expect(call('DELETE', 'publishing/takedown', org).body).toMatchObject({ error: 'site_decision' })
    expect(call('POST', 'enable').status).toBeLessThan(300)
  })
})
