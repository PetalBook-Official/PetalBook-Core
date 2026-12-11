import { describe, expect, it } from 'vitest'
import type { AuditItem } from '@/api/types'
import { tsec } from '@/i18n/security'
import { actorOf, auditTone, dayLabel, dayOf, groupByDay, nameIndex, rangeFrom, rangeOf, targetOf } from './auditView'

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

  it('reads a preset out of the days the filters hold, and a custom range when they are any others', () => {
    const now = noon(2026, 12, 11)
    expect(rangeFrom('h24', now)).toBe('2026-12-10')
    expect(rangeFrom('d7', now)).toBe('2026-12-04')
    expect(rangeFrom('d30', now)).toBe('2026-11-11')
    expect(rangeOf({ from: '', to: '' }, now)).toBe('')
    expect(rangeOf({ from: '2026-12-04', to: '' }, now)).toBe('d7')
    expect(rangeOf({ from: '2026-11-11', to: '' }, now)).toBe('d30')
    expect(rangeOf({ from: '2026-12-04', to: '2026-12-09' }, now)).toBe('custom')
    expect(rangeOf({ from: '', to: '2026-12-09' }, now)).toBe('custom')
    expect(dayOf(noon(2026, 1, 5))).toBe('2026-01-05')
  })
})

describe('what a row says', () => {
  it('marks destructive and refused actions as danger, other security events as warning, the rest plain', () => {
    expect(auditTone('space_deleted', 'data')).toBe('danger')
    expect(auditTone('audit_purged', 'admin')).toBe('danger')
    expect(auditTone('login_failed', 'security')).toBe('danger')
    expect(auditTone('passkey_added', 'security')).toBe('warning')
    expect(auditTone('login', 'signins')).toBe('neutral')
  })

  it('names the actor and the target from the rows and the signed-in person, and never shows an identifier', () => {
    const rows = [
      row('1', new Date(), { user: 'U1', username: 'carol' }),
      row('2', new Date(), { actor: 'ME', user: 'U1', username: 'carol' }),
      row('3', new Date(), { actor: 'STRANGER' }),
      row('4', new Date(), { detail: { by: 'cli' } }),
      row('5', new Date(), { detail: { name: 'Acme' } }),
      row('6', new Date()),
    ]
    const names = nameIndex(rows, { id: 'ME', name: 'Admin' })
    expect(actorOf(rows[1], names)).toBe('Admin')
    expect(actorOf(rows[2], names)).toBe(ta.otherAdmin)
    expect(actorOf(rows[3], names)).toBe(ta.cli)
    expect(actorOf(rows[0], names)).toBe('carol')
    expect(actorOf(rows[5], names)).toBe(ta.system)
    expect(targetOf(rows[0])).toBe('carol')
    expect(targetOf(rows[4])).toBe('Acme')
    expect(targetOf(rows[5])).toBe('')
  })
})
