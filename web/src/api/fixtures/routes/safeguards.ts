// Administrators' views of people and exports (docs/api.md, "Administrators' views of people"): the approval a view
// or a person's export waits for, the person's consent, and the states the dialog polls. The settings are the ones
// the console edits (admin.viewAs.notify, admin.viewAs.approval), so a change there is in force at once.

import type { ApprovalDetail, ApprovalExport, ApprovalRequest } from '../../types.ts'
import {
  APPROVAL_MS,
  approvalOf,
  CONSENT_MS,
  notifyOf,
  settleSafeguards,
  standIn,
  type ApprovalRec,
  type Named,
  type ViewRec,
} from '../data/safeguards.ts'
import type { FixtureData } from '../data/model.ts'
import { find, newId, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'

const iso = (ms: number) => rfc3339(ms)
const me = (d: FixtureData) => d.auth.users.find((u) => u.id === d.auth.signedIn) ?? d.auth.users[0]!
const G = (c: Ctx) => c.data.admin.safeguards
const named = (u: { id: string; name: string }) => ({ id: u.id, name: u.name })

function person(c: Ctx, id: string) {
  return find(c.data.auth.users, (u) => u.id === id || u.username === id, 'the person')
}

// The approval a request needs, if its organisations ask for one. Not held (returns): none was asked for, or the one
// given is used up by this request. Held: a 409 naming the approval, made if there is not one waiting.
function holdForApproval(
  c: Ctx,
  kind: 'view_as' | 'export',
  subject: string,
  key: string,
  reason: string,
  exported?: ApprovalExport,
) {
  const d = c.data
  const org = approvalOf(d, subject)
  if (!org) return
  settleSafeguards(d, c.now())
  const g = G(c)
  const requester = me(d)
  const mine = g.approvals.filter((a) => a.kind === kind && a.key === key && a.requester.id === requester.id)
  const last = mine[mine.length - 1]
  if (last?.state === 'pending')
    throw new Refusal(409, 'approval_pending', 'A second administrator must approve.', { approval: last.id })
  if (last?.state === 'approved' && last.expires > c.now()) {
    last.state = 'used'
    return
  }
  const now = c.now()
  const rec: ApprovalRec = {
    id: `ap_${newId(d, '')}`,
    kind,
    tenant: org,
    requester: named(requester),
    subject: named(person(c, subject)),
    reason,
    created: now,
    expires: now + APPROVAL_MS,
    state: 'pending',
    key,
    ...(exported ? { export: exported } : {}),
    ...(g.autoApproveMs !== null ? { auto: { at: now + g.autoApproveMs, approve: g.autoApprove } } : {}),
  }
  g.approvals.push(rec)
  throw new Refusal(409, 'approval_pending', 'A second administrator must approve.', { approval: rec.id })
}

// An export of a person's data waits like a view does; one of spaces or recycle items does not.
// spaceName says what a space is called (its id when it is not known).
export function holdExport(c: Ctx, spaceName: (id: string) => string) {
  const user = c.body.user
  if (typeof user !== 'string' || user === '') return
  const list = (ids: unknown): Named[] =>
    (Array.isArray(ids) ? (ids as string[]) : []).map((id) => ({ id, name: spaceName(id) }))
  holdForApproval(c, 'export', user, JSON.stringify(c.body), '', {
    spaces: list(c.body.spaces),
    items: list(c.body.items),
    history: c.body.history === true,
  })
}

const viewOf = (g: ReturnType<typeof G>, user: string, requester: string): ViewRec | undefined =>
  [...g.views].reverse().find((v) => v.user === user && v.requester === requester)

function startView(c: Ctx) {
  const id = c.params.id
  const user = person(c, id)
  const requester = me(c.data)
  const reason = typeof c.body.reason === 'string' ? c.body.reason.trim() : ''
  if (reason === '' || reason.length > 500)
    throw new Refusal(400, 'invalid', 'a reason of 1 to 500 characters is needed')
  if (user.id === requester.id) throw new Refusal(400, 'invalid', 'not oneself')
  holdForApproval(c, 'view_as', user.id, user.id, reason)
  const g = G(c)
  g.views = g.views.filter((v) => !(v.user === user.id && v.requester === requester.id))
  const now = c.now()
  const view: ViewRec = {
    id: `va_${newId(c.data, '')}`,
    user: user.id,
    requester: requester.id,
    reason,
    state: notifyOf(c.data, user.id) === 'before' ? 'waiting' : 'started',
    startsAt: now + CONSENT_MS,
    until: now + 3_600_000,
    ...(g.autoAgreeMs !== null ? { auto: { at: now + g.autoAgreeMs, agree: g.autoAgree } } : {}),
  }
  g.views.push(view)
  c.data.admin.views[`as:${user.id}`] = { since: iso(now), until: iso(view.until) }
  if (view.state === 'waiting') return reply(202, { id: view.id, state: 'waiting', startsAt: iso(view.startsAt) })
  return { id: view.id, until: iso(view.until) }
}

function viewState(c: Ctx) {
  const g = G(c)
  const requester = me(c.data).id
  const user = person(c, c.params.id).id
  const view = viewOf(g, user, requester)
  if (view?.state === 'started') return { state: 'started', id: view.id, until: iso(view.until) }
  if (view?.state === 'waiting') return { state: 'waiting', id: view.id, startsAt: iso(view.startsAt) }
  if (view?.state === 'declined') return { state: 'declined' }
  const ask = [...g.approvals]
    .reverse()
    .find((a) => a.kind === 'view_as' && a.key === user && a.requester.id === requester)
  if (ask?.state === 'pending') return { state: 'approval', approval: ask.id }
  if (ask?.state === 'denied') return { state: 'denied' }
  if (ask?.state === 'expired') return { state: 'expired' }
  return { state: 'none' }
}

const request = (a: ApprovalRec): ApprovalRequest => ({
  id: a.id,
  kind: a.kind,
  tenant: a.tenant,
  requester: a.requester,
  subject: a.subject,
  reason: a.reason,
  created: iso(a.created),
  expires: iso(a.expires),
  ...(a.export ? { export: a.export } : {}),
})

function approvalOne(c: Ctx): ApprovalRec {
  return find(G(c).approvals, (a) => a.id === c.params.id, 'the request')
}

export const safeguardRoutes: Route[] = [
  ['POST', '/api/admin/users/:id/view-as', (c) => (settleSafeguards(c.data, c.now()), startView(c))],
  ['GET', '/api/admin/users/:id/view-as', (c) => (settleSafeguards(c.data, c.now()), viewState(c))],
  [
    'DELETE',
    '/api/admin/users/:id/view-as',
    (c) => {
      const user = person(c, c.params.id).id
      const g = G(c)
      g.views = g.views.filter((v) => !(v.user === user && v.requester === me(c.data).id))
      delete c.data.admin.views[`as:${user}`]
    },
  ],
  [
    'GET',
    '/api/admin/approvals',
    (c) => {
      settleSafeguards(c.data, c.now())
      const self = me(c.data).id
      const rows = G(c)
        .approvals.filter((a) => a.state === 'pending' && a.requester.id !== self)
        .sort((a, b) => a.created - b.created)
      return { approvals: rows.map(request) }
    },
  ],
  [
    'GET',
    '/api/admin/approvals/:id',
    (c): ApprovalDetail => {
      settleSafeguards(c.data, c.now())
      const a = approvalOne(c)
      return { ...request(a), state: a.state, ...(a.decidedBy ? { decidedBy: a.decidedBy } : {}) }
    },
  ],
  [
    'POST',
    '/api/admin/approvals/:id',
    (c) => {
      settleSafeguards(c.data, c.now())
      const a = approvalOne(c)
      const self = me(c.data)
      if (a.requester.id === self.id) throw new Refusal(403, 'forbidden', 'not your own request')
      if (a.state !== 'pending') throw new Refusal(409, 'conflict', 'it is not waiting any more')
      a.state = c.body.approve === true ? 'approved' : 'denied'
      a.decidedBy = named(self)
      return { id: a.id, state: a.state }
    },
  ],
  [
    'GET',
    '/api/me/view-requests',
    (c) => {
      settleSafeguards(c.data, c.now())
      return {
        requests: G(c)
          .inbox.filter((r) => r.state === 'waiting' && r.startsAt > c.now())
          .map((r) => ({
            id: r.id,
            by: r.by,
            reason: r.reason,
            created: iso(r.created),
            startsAt: iso(r.startsAt),
          })),
      }
    },
  ],
  [
    'POST',
    '/api/me/view-requests/:id',
    (c) => {
      const r = find(G(c).inbox, (x) => x.id === c.params.id, 'the request')
      if (r.state !== 'waiting') throw new Refusal(409, 'conflict', 'it is not waiting any more')
      r.state = c.body.agree === true ? 'agreed' : 'declined'
      const view = G(c).views.find((v) => v.id === r.id)
      if (view?.state === 'waiting') view.state = r.state === 'agreed' ? 'started' : 'declined'
      return { id: r.id, state: r.state }
    },
  ],
]

export { standIn }
