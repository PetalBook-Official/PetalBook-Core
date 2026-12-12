import { describe, expect, it } from 'vitest'
import docs from '../../../../docs/api.md?raw'
import type { AuditItem } from '@/api/types'
import { tsec } from '@/i18n/security'
import {
  actorOf,
  auditTone,
  dayLabel,
  dayOf,
  groupByDay,
  nameIndex,
  rangeFrom,
  rangeOf,
  SENSITIVE_KINDS,
  targetOf,
} from './auditView'

const ta = tsec.audit
const row = (id: string, at: Date, extra: Partial<AuditItem> = {}): AuditItem => ({
  id,
  at: at.toISOString(),
  kind: 'login',
  category: 'signins',
  capacity: null,
  actor: null,
  user: null,
  username: null,
  ip: '',
  detail: {},
  ...extra,
})
// Noon, so a day's edge never moves a row to its neighbour whatever the zone.
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0)

describe('the days of the audit log', () => {
  it('groups newest-first rows under Today, Yesterday and a dated heading, without another request', () => {
    const now = noon(2026, 12, 11)
    const days = groupByDay(
      [
        row('a', noon(2026, 12, 11)),
        row('b', new Date(2026, 11, 11, 8)),
        row('c', noon(2026, 12, 10)),
        row('d', noon(2026, 12, 1)),
        row('e', noon(2026, 12, 1)),
      ],
      now,
    )
    expect(days.map((d) => [d.key, d.rows.map((r) => r.id).join('')])).toEqual([
      ['2026-12-11', 'ab'],
      ['2026-12-10', 'c'],
      ['2026-12-01', 'de'],
    ])
    expect(days[0].label).toBe(ta.today)
    expect(days[1].label).toBe(ta.yesterday)
    expect(days[2].label).toBe(dayLabel('2026-12-01', now))
    expect(days[2].label).toMatch(/2026/)
  })

  it('sends a preset as a time (not a day, which the server reads as UTC midnight) and recognises it by the address', () => {
    const now = new Date('2026-12-11T15:30:45.123Z')
    expect(rangeFrom('h24', now)).toBe('2026-12-10T15:30:45Z')
    expect(rangeFrom('d7', now)).toBe('2026-12-04T15:30:45Z')
    expect(rangeFrom('d30', now)).toBe('2026-11-11T15:30:45Z')
    expect(rangeOf({ from: '', to: '' })).toBe('')
    // The address names the preset, so the clock moving on (past midnight, say) does not turn it into a custom range.
    expect(rangeOf({ from: '2026-12-10T15:30:45Z', to: '' }, '24h')).toBe('h24')
    expect(rangeOf({ from: '2026-12-04T15:30:45Z', to: '' }, '7d')).toBe('d7')
    expect(rangeOf({ from: '2026-11-11T15:30:45Z', to: '' }, '30d')).toBe('d30')
    // Days with no preset in the address, or a preset with an end, are custom.
    expect(rangeOf({ from: '2026-12-04', to: '' })).toBe('custom')
    expect(rangeOf({ from: '2026-12-04T15:30:45Z', to: '2026-12-09' }, '7d')).toBe('custom')
    expect(rangeOf({ from: '', to: '2026-12-09' }, '7d')).toBe('custom')
    expect(dayOf(noon(2026, 1, 5))).toBe('2026-01-05')
  })
})

describe('what a row says', () => {
  it('marks the sensitive actions the server flags as danger, other security events as warning, the rest plain', () => {
    const of = (kind: string, category: string, detail: Record<string, unknown> = {}) =>
      auditTone({ kind, category: category as AuditItem['category'], detail })
    for (const k of ['view_as_started', 'space_taken_over', 'role_granted', 'emergency_action', 'provider_changed'])
      expect(of(k, 'security')).toBe('danger')
    // What the server does not flag is not "sensitive": a refused sign-in, a limit, ended sessions, a plain delete.
    for (const k of ['login_failed', 'rate_limited', 'lockout', 'join_denied', 'sessions_ended'])
      expect(of(k, 'security')).toBe('warning')
    expect(of('space_deleted', 'data')).toBe('neutral')
    expect(of('login', 'signins')).toBe('neutral')
    // Some kinds are sensitive by their detail, as the server decides.
    expect(of('member_changed', 'admin', { role: { from: 'member', to: 'admin' } })).toBe('danger')
    expect(of('member_changed', 'admin', { role: { from: 'viewer', to: 'member' } })).toBe('neutral')
    expect(of('user_changed', 'admin', { siteAdmin: { from: false, to: true } })).toBe('danger')
    expect(of('user_changed', 'admin', { name: { from: 'a', to: 'b' } })).toBe('neutral')
    expect(of('user_created', 'admin', { role: 'admin' })).toBe('danger')
    expect(of('setting_changed', 'admin', { key: 'signin.perMinute' })).toBe('danger')
    expect(of('setting_changed', 'admin', { key: 'audit.reads' })).toBe('neutral')
    expect(of('domain_changed', 'security', { provider: 'p' })).toBe('danger')
  })

  it('keeps its list of sensitive kinds in step with the docs', () => {
    const para = docs.slice(docs.indexOf('Always sensitive:'), docs.indexOf('By the row'))
    const documented = [...para.matchAll(/`([a-z_]+)`/g)].map((m) => m[1])
    expect(documented.length).toBeGreaterThan(15)
    // Every kind the docs list is in ours; ours has the server registry's extra ones, named here so that a change is seen.
    expect(documented.filter((k) => !SENSITIVE_KINDS.includes(k))).toEqual([])
    expect(SENSITIVE_KINDS.filter((k) => !documented.includes(k)).sort()).toEqual(
      [
        'approval_decided',
        'publishing_taken_down',
        'scim_token_created',
        'scim_token_revoked',
        'view_as_requested',
      ].sort(),
    )
  })

  it('reads an actor only from an actor id: the username on a row is who it was done to, never who did it', () => {
    const rows = [
      row('1', new Date(), { user: 'U1', username: 'carol' }),
      row('2', new Date(), { actor: 'ME', user: 'U1', username: 'carol' }),
      row('3', new Date(), { actor: '01HXYZABCDEFGH' }),
      row('4', new Date(), { detail: { by: 'cli' } }),
      row('5', new Date(), { detail: { name: 'Acme' } }),
      row('6', new Date(), { category: 'system', kind: 'audit_purged' }),
      row('7', new Date(), { kind: 'login_failed', category: 'security', username: 'alice' }),
    ]
    const names = nameIndex(rows, { id: 'ME', name: 'Admin' })
    expect(actorOf(rows[1], names)).toMatchObject({ kind: 'name', text: 'Admin' })
    // An actor nobody on the page names: its short id, the whole one as the tooltip, and never a role.
    expect(actorOf(rows[2], names)).toEqual({ kind: 'id', text: '01HXYZAB', title: '01HXYZABCDEFGH' })
    expect(actorOf(rows[3], names)).toMatchObject({ kind: 'cli', text: ta.cli })
    expect(actorOf(rows[5], names)).toMatchObject({ kind: 'system', text: ta.system })
    // No actor id: nothing is made up, and the person named on the row is the target.
    for (const i of [0, 4, 6]) expect(actorOf(rows[i], names)).toEqual({ kind: 'none', text: '—', title: ta.noActor })
    expect(targetOf(rows[0])).toBe('carol')
    expect(targetOf(rows[6])).toBe('alice')
    expect(targetOf(rows[4])).toBe('Acme')
    expect(targetOf(rows[2])).toBe('')
  })
})
