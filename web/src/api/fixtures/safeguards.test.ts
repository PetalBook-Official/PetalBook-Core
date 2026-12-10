import { describe, expect, it } from 'vitest'
import { MOCK_ADMIN } from './data/people.ts'
import { addPerson } from './data/scenes.ts'
import { createFixtureServer } from './server.ts'

// The fixture's safeguards (routes/safeguards.ts) keep the protocol the pages rely on (docs/api.md, "Administrators'
// views of people"): a view or a person's export that needs a second administrator answers 409 approval_pending until
// it is approved, then goes on once; a view that needs the person waits (202); a view that needs neither starts.

function signedIn(clock?: { t: number }) {
  const fx = createFixtureServer({
    mode: 'accounts',
    data: (d) => void addPerson(d, 'dave'),
    ...(clock ? { now: () => clock.t } : {}),
  })
  fx.call('POST', '/api/login', { identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
  return fx
}
const dave = 'dave'
const set = (fx: ReturnType<typeof signedIn>, key: string, value: unknown) =>
  expect(fx.call('PUT', `/api/admin/settings/${key}`, { value }).status).toBe(200)

describe('the fixture server, views of people', () => {
  it('starts a view at once when nothing is asked, and says none for a person never viewed', () => {
    const fx = signedIn()
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toEqual({ state: 'none' })
    const r = fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 1' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ id: expect.stringMatching(/^va_/), until: expect.any(String) })
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toMatchObject({ state: 'started', id: r.body.id })
    expect(fx.call('DELETE', `/api/admin/users/${dave}/view-as`).status).toBe(204)
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toEqual({ state: 'none' })
    expect(fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: '' }).status).toBe(400)
  })

  it('waits for the person when the site says before: 202, then started once they agree', () => {
    const fx = signedIn()
    set(fx, 'admin.viewAs.notify', 'before')
    const r = fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 2' })
    expect(r.status).toBe(202)
    expect(r.body).toMatchObject({ state: 'waiting', startsAt: expect.any(String) })
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toMatchObject({ state: 'waiting', id: r.body.id })
    fx.data.admin.safeguards.views[0]!.state = 'started'
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toMatchObject({ state: 'started', id: r.body.id })
  })

  it('starts by itself 24 hours after the person was asked', () => {
    const clock = { t: Date.parse('2026-12-10T10:00:00Z') }
    const fx = signedIn(clock)
    set(fx, 'admin.viewAs.notify', 'before')
    fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'x' })
    clock.t += 25 * 3_600_000
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body.state).toBe('started')
  })

  it('holds a view for a second administrator, once, and never answers for the requester', () => {
    const fx = signedIn()
    set(fx, 'admin.viewAs.approval', true)
    const first = fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 3' })
    expect(first.status).toBe(409)
    expect(first.body).toMatchObject({ error: 'approval_pending', approval: expect.stringMatching(/^ap_/) })
    // The same request again while it waits: the same approval.
    const again = fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 3' })
    expect(again.body.approval).toBe(first.body.approval)
    expect(fx.call('GET', `/api/admin/users/${dave}/view-as`).body).toEqual({
      state: 'approval',
      approval: first.body.approval,
    })
    // Not in the requester's own list, and not theirs to decide.
    expect(fx.call('GET', '/api/admin/approvals').body).toEqual({ approvals: [] })
    expect(fx.call('POST', `/api/admin/approvals/${first.body.approval}`, { approve: true }).status).toBe(403)
    expect(fx.call('GET', `/api/admin/approvals/${first.body.approval}`).body).toMatchObject({ state: 'pending' })
    // The second administrator approves (the fixture has no second sign-in: the record is changed).
    const rec = fx.data.admin.safeguards.approvals[0]!
    rec.state = 'approved'
    expect(fx.call('GET', `/api/admin/approvals/${first.body.approval}`).body).toMatchObject({ state: 'approved' })
    expect(fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 3' }).status).toBe(200)
    expect(fx.data.admin.safeguards.approvals[0]!.state).toBe('used')
    // Used up: another view asks anew.
    fx.call('DELETE', `/api/admin/users/${dave}/view-as`)
    expect(fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'ticket 3' }).status).toBe(409)
  })

  it('lists what waits for the caller, oldest first, and decides it once', () => {
    const fx = signedIn()
    const other = fx.data.admin.safeguards
    other.approvals.push(
      ...['ap_B', 'ap_A'].map((id, i) => ({
        id,
        kind: 'view_as' as const,
        tenant: { id: '0000000000', name: 'Default' },
        requester: { id: 'u2', name: 'Olive' },
        subject: { id: 'u3', name: 'Dave' },
        reason: 'r',
        created: Date.now() - i * 1000,
        expires: Date.now() + 86_400_000,
        state: 'pending' as const,
        key: dave,
      })),
    )
    const list = fx.call('GET', '/api/admin/approvals').body.approvals
    expect(list.map((a: { id: string }) => a.id)).toEqual(['ap_A', 'ap_B'])
    expect(list[0]).toMatchObject({ kind: 'view_as', requester: { name: 'Olive' }, subject: { name: 'Dave' } })
    expect(fx.call('POST', '/api/admin/approvals/ap_A', { approve: false }).body).toEqual({
      id: 'ap_A',
      state: 'denied',
    })
    expect(fx.call('POST', '/api/admin/approvals/ap_A', { approve: true }).status).toBe(409)
    expect(fx.call('POST', '/api/admin/approvals/ap_NOPE', { approve: true }).status).toBe(404)
    expect(fx.call('GET', '/api/admin/approvals').body.approvals).toHaveLength(1)
  })

  it('holds the export of a person with the same approval, keyed by the whole body', () => {
    const fx = signedIn()
    set(fx, 'admin.viewAs.approval', true)
    const a = fx.call('POST', '/api/admin/exports', { user: dave })
    expect(a.status).toBe(409)
    expect(a.body.error).toBe('approval_pending')
    // Spaces and recycle items are as before.
    expect(fx.call('POST', '/api/admin/exports', { spaces: ['default'] }).status).toBe(202)
    fx.data.admin.safeguards.approvals[0]!.state = 'approved'
    expect(fx.call('POST', '/api/admin/exports', { user: dave }).status).toBe(202)
  })

  it('keeps what an export would hold with its approval, for the one who decides', () => {
    const fx = signedIn()
    set(fx, 'admin.viewAs.approval', true)
    const a = fx.call('POST', '/api/admin/exports', { user: dave, spaces: ['default'], history: true })
    const got = fx.call('GET', `/api/admin/approvals/${a.body.approval}`).body
    expect(got.export).toMatchObject({ spaces: [{ id: 'default' }], items: [], history: true })
    expect(got.export.spaces[0].name).not.toBe('')
    fx.call('POST', `/api/admin/users/${dave}/view-as`, { reason: 'x' })
    const view = fx.data.admin.safeguards.approvals.find((r) => r.kind === 'view_as')!
    expect(fx.call('GET', `/api/admin/approvals/${view.id}`).body).not.toHaveProperty('export')
  })

  it('shows the person the views waiting for their answer, and takes the answer once', () => {
    const fx = signedIn()
    fx.data.admin.safeguards.inbox.push({
      id: 'va_IN1',
      by: { name: 'Olive' },
      reason: 'a ticket',
      created: Date.now(),
      startsAt: Date.now() + 86_400_000,
      state: 'waiting',
    })
    expect(fx.call('GET', '/api/me/view-requests').body.requests).toMatchObject([
      { id: 'va_IN1', by: { name: 'Olive' }, reason: 'a ticket', startsAt: expect.any(String) },
    ])
    expect(fx.call('POST', '/api/me/view-requests/va_IN1', { agree: true }).body).toEqual({
      id: 'va_IN1',
      state: 'agreed',
    })
    expect(fx.call('POST', '/api/me/view-requests/va_IN1', { agree: false }).status).toBe(409)
    expect(fx.call('POST', '/api/me/view-requests/va_NOPE', { agree: false }).status).toBe(404)
    expect(fx.call('GET', '/api/me/view-requests').body).toEqual({ requests: [] })
  })

  it('has the three settings, with their kinds', () => {
    const fx = signedIn()
    const settings = fx.call('GET', '/api/admin/settings').body.settings as { key: string; kind: string }[]
    const kind = (k: string) => settings.find((s) => s.key === k)?.kind
    expect(kind('admin.viewAs.notify')).toBe('choice')
    expect(kind('admin.viewAs.approval')).toBe('boolean')
    expect(kind('audit.retentionDays')).toBe('limit')
  })
})
