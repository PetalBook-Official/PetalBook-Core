import { describe, expect, it } from 'vitest'
import docs from '../../../../docs/api.md?raw'
import registries from '@/api/generated/registries.json'
import type { AuditItem } from '@/api/types'
import { tsec } from '@/i18n/security'
import {
  actorOf,
  orgOf,
  auditTone,
  dayLabel,
  dayOf,
  groupByDay,
  nameIndex,
  rangeFrom,
  rangeOf,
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
  sensitive: false,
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
  it('marks the rows the server flags sensitive as danger, other security events as warning, the rest plain', () => {
    const of = (category: string, sensitive = false) =>
      auditTone({ category: category as AuditItem['category'], sensitive })
    expect(of('security', true)).toBe('danger')
    expect(of('admin', true)).toBe('danger')
    // What the server does not flag is not "sensitive": a refused sign-in, a limit, ended sessions, a plain delete.
    expect(of('security')).toBe('warning')
    expect(of('data')).toBe('neutral')
    expect(of('signins')).toBe('neutral')
  })

  it("has the docs' list of always-sensitive kinds equal to the kinds the recorded registry flags", () => {
    const para = docs.slice(docs.indexOf('Always sensitive:'), docs.indexOf('By the row'))
    const documented = [...para.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]).sort()
    const flagged = registries.auditCategories
      .flatMap((c) => c.kinds)
      .filter((k) => k.sensitive)
      .map((k) => k.name)
      .sort()
    expect(documented.length).toBeGreaterThan(15)
    expect(flagged).toEqual(documented)
  })

  it('reads an actor only from an actor id: the username on a row is who it was done to, never who did it', () => {
    const rows = [
      row('1', new Date(), { kind: 'user_changed', category: 'admin', user: 'U1', username: 'carol' }),
      row('2', new Date(), { actor: 'ME', user: 'U1', username: 'carol' }),
      row('3', new Date(), { actor: '01HXYZABCDEFGH' }),
      row('4', new Date(), { detail: { by: 'cli' } }),
      row('5', new Date(), { kind: 'tenant_changed', category: 'admin', detail: { name: 'Acme' } }),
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
    for (const i of [0, 4]) expect(actorOf(rows[i], names)).toEqual({ kind: 'none', text: '—', title: ta.noActor })
    expect(targetOf(rows[0])).toBe('carol')
    expect(targetOf(rows[4])).toBe('Acme')
    expect(targetOf(rows[2])).toBe('')
  })

  it('takes the person of a sign-in row as its actor (the server writes the account, not an actor) and not as its object', () => {
    const names = new Map([['U1', 'Carol Doe']])
    // A sign-in: the account and its name. The person is the actor; there is no object.
    const ok = row('1', new Date(), { user: 'U1', username: 'carol' })
    expect(actorOf(ok, names)).toEqual({ kind: 'name', text: 'carol', title: 'U1' })
    expect(targetOf(ok)).toBe('')
    // No username on it: the name the page knows for the account, else its short id.
    expect(actorOf(row('2', new Date(), { user: 'U1' }), names)).toMatchObject({ kind: 'name', text: 'Carol Doe' })
    expect(actorOf(row('3', new Date(), { user: '01HXYZABCDEFGH' }), names)).toEqual({
      kind: 'id',
      text: '01HXYZAB',
      title: '01HXYZABCDEFGH',
    })
    // A refused one: what was typed, which may be nobody's name.
    const refused = row('4', new Date(), { kind: 'login_failed', category: 'security', username: 'alice' })
    expect(actorOf(refused, names)).toEqual({ kind: 'typed', text: 'alice', title: ta.typedName })
    expect(targetOf(refused)).toBe('')
    // With nothing typed and nobody, the row still says there is no actor.
    expect(actorOf(row('5', new Date(), { kind: 'login_failed', category: 'security' }), names).kind).toBe('none')
    // An actor id on the row always wins.
    expect(actorOf(row('6', new Date(), { actor: 'U1', user: 'U2', username: 'bob' }), names)).toMatchObject({
      kind: 'name',
      text: 'Carol Doe',
    })
  })

  it('names the organisation of a "manage as" row from the names it is given, else by its short id', () => {
    const r = row('1', new Date(), {
      kind: 'tenant_console_opened',
      category: 'admin',
      actor: 'ME',
      detail: { tenant: '01JACMEORGANISATION' },
    })
    expect(orgOf(r)).toBe('01JACMEORGANISATION')
    expect(targetOf(r, new Map([['01JACMEORGANISATION', 'Acme']]))).toBe('Acme')
    expect(targetOf(r)).toBe('01JACMEO')
    // Another kind that merely mentions a tenant is not "about" it.
    const other = row('2', new Date(), { kind: 'identity_linked', detail: { tenant: '01JACMEORGANISATION' } })
    expect(orgOf(other)).toBe('')
    expect(targetOf(other)).toBe('')
  })
})
