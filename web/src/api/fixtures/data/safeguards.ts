// Administrators' views of people and exports, as the mock plays them (docs/api.md, "Administrators' views of people").
// A request that needs a second administrator is held as an approval; a view that needs the person's agreement waits.
// The mock has one sign-in, so the people who would answer are stand-ins: an approval or a waiting view can be given a
// time at which it is decided by itself (`options`), and tests change the records directly.

import type { ApprovalExport, ApprovalKind, ApprovalState } from '../../types.ts'
import type { FixtureData } from './model.ts'
import { DEFAULT_TENANT } from './admin.ts'
import { peopleOf } from './tenantMoves.ts'

export const APPROVAL_MS = 24 * 3_600_000
// A view the person does not answer starts this long after they were asked.
export const CONSENT_MS = 24 * 3_600_000

export interface Named {
  id: string
  name: string
}
export interface ApprovalRec {
  id: string
  kind: ApprovalKind
  tenant: Named
  requester: Named
  subject: Named
  reason: string
  created: number
  expires: number
  state: ApprovalState
  decidedBy?: Named
  // What an export would hold (kind export).
  export?: ApprovalExport
  // What the request is keyed by: the person for a view, the whole body for an export.
  key: string
  // The stand-in second administrator: decides this at that time.
  auto?: { at: number; approve: boolean }
}
export interface ViewRec {
  id: string
  user: string
  requester: string
  reason: string
  state: 'waiting' | 'started' | 'declined'
  startsAt: number
  until: number
  // The stand-in person: answers at that time.
  auto?: { at: number; agree: boolean }
}
// A view waiting for the signed-in person's own answer.
export interface InboxRec {
  id: string
  by: { name: string }
  reason: string
  created: number
  startsAt: number
  state: 'waiting' | 'agreed' | 'declined'
}
export interface SafeguardData {
  approvals: ApprovalRec[]
  views: ViewRec[]
  inbox: InboxRec[]
  // How long after being asked the stand-ins answer (ms); null: never, a test or the person decides.
  autoApproveMs: number | null
  autoApprove: boolean
  autoAgreeMs: number | null
  autoAgree: boolean
}

export const emptySafeguards = (): SafeguardData => ({
  approvals: [],
  views: [],
  inbox: [],
  autoApproveMs: null,
  autoApprove: true,
  autoAgreeMs: null,
  autoAgree: true,
})

export const NOTIFY_ORDER = ['none', 'after', 'before']

const siteValue = (d: FixtureData, key: string): unknown => d.admin.settings.find((s) => s.key === key)?.site.value

// The organisations of the act: those the person is an active member of, then the site's home.
function organisationsOf(d: FixtureData, person: string): string[] {
  return d.admin.tenants.filter((t) => t.id !== DEFAULT_TENANT && peopleOf(d, t.id).has(person)).map((t) => t.id)
}
const ruleOf = (d: FixtureData, tenant: string, key: string): unknown => {
  const r = d.admin.tenantRules[tenant]?.[key]
  return r && r.inEffect && r.value != null ? r.value : undefined
}

// What notice a view of the person needs: the strictest of the site's and of their organisations'.
export function notifyOf(d: FixtureData, person: string): string {
  const vals = [
    siteValue(d, 'admin.viewAs.notify'),
    ...organisationsOf(d, person).map((t) => ruleOf(d, t, 'admin.viewAs.notify')),
  ]
  return vals.reduce<string>(
    (a, v) => (typeof v === 'string' && NOTIFY_ORDER.indexOf(v) > NOTIFY_ORDER.indexOf(a) ? v : a),
    'none',
  )
}
// Whether a second administrator must approve, and whose it is (the first organisation that asks, else the home's).
export function approvalOf(d: FixtureData, person: string): Named | null {
  const named = (id: string): Named => ({ id, name: d.admin.tenants.find((t) => t.id === id)?.name ?? id })
  const orgs = organisationsOf(d, person)
  const mine = orgs.find((t) => ruleOf(d, t, 'admin.viewAs.approval') === true)
  if (mine) return named(mine)
  return siteValue(d, 'admin.viewAs.approval') === true ? named(orgs[0] ?? DEFAULT_TENANT) : null
}

// The decisions that are due: an approval nobody decided in time is expired, a stand-in decides at its time, a view
// the person answered or did not answer in time moves on.
export function settleSafeguards(d: FixtureData, now: number) {
  const g = d.admin.safeguards
  for (const a of g.approvals) {
    if (a.state === 'pending' && a.auto && a.auto.at <= now) {
      a.state = a.auto.approve ? 'approved' : 'denied'
      a.decidedBy = { id: 'stand-in', name: standIn(d) }
    }
    if (a.state === 'pending' && a.expires <= now) a.state = 'expired'
  }
  for (const v of g.views) {
    if (v.state !== 'waiting') continue
    if (v.auto && v.auto.at <= now) v.state = v.auto.agree ? 'started' : 'declined'
    else if (v.startsAt <= now) v.state = 'started'
    if (v.state === 'started') v.until = Math.max(v.until, now + 3_600_000)
  }
}

// The name of whoever answers for the second administrator and for the person.
export function standIn(d: FixtureData): string {
  const me = d.auth.signedIn
  return d.auth.users.find((u) => u.id !== me)?.name ?? 'Another administrator'
}
