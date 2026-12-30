import { describe, expect, it } from 'vitest'
import type { Todo } from '@/api/types'
import { remindersOf } from './reminders'

// Which reminders a phone is handed (docs/design/apps.md §7.2, "Reminders").

const NOW = Date.parse('2026-12-22T08:00:00Z')
const todo = (id: string, remindAt: string | null, more: Partial<Todo> = {}): Todo => ({
  id,
  title: id,
  space: null,
  page: null,
  pageTitle: null,
  access: 'ok',
  remindAt,
  tz: 'UTC',
  email: true,
  emailAllowed: true,
  repeat: null,
  done: null,
  firedAt: null,
  late: false,
  rev: 1,
  created: '',
  updated: '',
  ...more,
})
const daily = (from: string, until: string | null = null) => ({
  repeat: { unit: 'day' as const, every: 1, until, from },
})
const ats = (todos: Todo[], each = false) => remindersOf(todos, each, NOW).map((r) => `${r.title} ${r.at.slice(5, 16)}`)

describe('the reminders of a phone', () => {
  it('have the next times of one that repeats, by the clock of its zone, each with a name of its own', () => {
    const list = remindersOf([todo('a', '2026-12-22T09:00:00Z', daily('2026-12-22T09:00', '2026-12-24'))], false, NOW)
    expect(list.map((r) => r.at)).toEqual([
      '2026-12-22T09:00:00.000Z',
      '2026-12-23T09:00:00.000Z',
      '2026-12-24T09:00:00.000Z',
    ])
    expect(list[0]!.id).toBe('a')
    expect(new Set(list.map((r) => r.id)).size).toBe(3)
    // (What a shell takes for a name.)
    for (const r of list) expect(r.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    const zoned = todo('b', '2027-03-13T14:00:00Z', { tz: 'America/New_York', ...daily('2027-03-13T09:00') })
    expect(remindersOf([zoned], false, NOW)[1]!.at).toBe('2027-03-14T13:00:00.000Z')
  })
  it('go on while one that repeats is overdue, and leave out what is older than a day', () => {
    expect(ats([todo('a', '2026-12-18T09:00:00Z', daily('2026-12-18T09:00', '2026-12-23'))])).toEqual([
      'a 12-21T09:00',
      'a 12-22T09:00',
      'a 12-23T09:00',
    ])
    expect(ats([todo('b', '2026-12-18T09:00:00Z')])).toEqual([])
  })
  it('leave out what has no time, is done or is lost', () => {
    const at = '2026-12-22T09:00:00Z'
    expect(ats([todo('a', null), todo('b', at, { done: at }), todo('c', at, { access: 'lost' })])).toEqual([])
  })
  it('are at most 100: of an account the soonest of all, of the device every to-do before a second time of one', () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      todo(`n${i}`, new Date(NOW + (40 + i) * 86_400_000).toISOString()),
    )
    const all = [todo('a', '2026-12-22T09:00:00Z', daily('2026-12-22T09:00')), ...many]
    const soonest = ats(all)
    expect(soonest).toHaveLength(100)
    expect(soonest.filter((t) => t.startsWith('a '))).toHaveLength(70)
    const each = ats(all, true)
    expect(each).toHaveLength(100)
    expect(each.filter((t) => t.startsWith('a '))).toHaveLength(20)
    expect(each.map((t) => t.slice(-11))).toEqual(each.map((t) => t.slice(-11)).sort((a, b) => key(a) - key(b)))
  })
})
// (January comes after December here.)
const key = (t: string) => Date.parse(`${t.startsWith('12') ? 2026 : 2027}-${t}Z`)
