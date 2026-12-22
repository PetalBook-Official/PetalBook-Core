import { describe, expect, it } from 'vitest'
import type { Todo } from '@/api/types'
import {
  dayKey,
  endOfDay,
  fromInputs,
  groupTodos,
  laterToday,
  quickPicks,
  rfc3339,
  startOfDay,
  toInputs,
} from './todoTime'

const SH = 'Asia/Shanghai'
const LA = 'America/Los_Angeles'
// Monday 21 December 2026, 14:20 in Shanghai.
const at = (iso: string) => Date.parse(iso)
const NOW = at('2026-12-21T14:20:00+08:00')

const todo = (id: string, remindAt: string | null, extra: Partial<Todo> = {}): Todo => ({
  id,
  title: id,
  space: { id: 'S', name: 'Home' },
  page: null,
  pageTitle: null,
  access: 'ok',
  remindAt,
  tz: SH,
  email: true,
  emailAllowed: true,
  repeat: null,
  done: null,
  firedAt: null,
  late: false,
  rev: 1,
  created: '2026-12-01T00:00:00Z',
  updated: '2026-12-01T00:00:00Z',
  ...extra,
})

describe('the day a moment is on', () => {
  it('follows the zone, not UTC', () => {
    // 23:30 UTC on the 21st is the 22nd in Shanghai and still the 21st in Los Angeles.
    const m = at('2026-12-21T23:30:00Z')
    expect(dayKey(m, SH)).toBe('2026-12-22')
    expect(dayKey(m, LA)).toBe('2026-12-21')
  })
  it('has the day end at the zone midnight', () => {
    expect(endOfDay(NOW, SH)).toBe(at('2026-12-22T00:00:00+08:00'))
    expect(startOfDay(NOW, SH)).toBe(at('2026-12-21T00:00:00+08:00'))
    // The same moment is still the 20th in Los Angeles.
    expect(endOfDay(NOW, LA)).toBe(at('2026-12-21T00:00:00-08:00'))
  })
  it('writes RFC 3339 with the zone offset', () => {
    expect(rfc3339(at('2026-12-22T09:00:00+08:00'), SH)).toBe('2026-12-22T09:00:00+08:00')
    expect(rfc3339(at('2026-12-22T09:00:00+08:00'), LA)).toBe('2026-12-21T17:00:00-08:00')
  })
  it('reads the custom inputs in the zone, across a change of the clock', () => {
    expect(fromInputs('2026-12-22', '09:00', SH)).toBe(at('2026-12-22T09:00:00+08:00'))
    // 14 March 2027, 02:30 does not exist in Los Angeles (the clock jumps from 02:00 to 03:00): read as 03:30.
    expect(toInputs(fromInputs('2027-03-14', '02:30', LA)!, LA)).toEqual({ date: '2027-03-14', time: '03:30' })
    expect(fromInputs('', '09:00', SH)).toBeNull()
    expect(fromInputs('2026-12-22', '', SH)).toBeNull()
  })
})

describe('the groups of the list', () => {
  it('puts each to-do in the group of its local day', () => {
    const g = groupTodos(
      [
        todo('upcoming-late', '2026-12-23T09:00:00+08:00'),
        todo('none', null),
        todo('today-early', '2026-12-21T00:00:00+08:00'),
        todo('yesterday', '2026-12-20T23:59:00+08:00'),
        todo('today-late', '2026-12-21T23:59:00+08:00'),
        todo('tomorrow', '2026-12-22T00:00:00+08:00'),
        todo('old', '2026-12-01T09:00:00+08:00'),
      ],
      NOW,
      SH,
    )
    expect(g.overdue.map((t) => t.id)).toEqual(['old', 'yesterday'])
    expect(g.today.map((t) => t.id)).toEqual(['today-early', 'today-late'])
    expect(g.upcoming.map((t) => t.id)).toEqual(['tomorrow', 'upcoming-late'])
    expect(g.none.map((t) => t.id)).toEqual(['none'])
  })
  it('judges the same to-dos by the zone the browser is in', () => {
    // 20:00 UTC on the 21st: the 22nd in Shanghai (upcoming), 12:00 on the 21st in Los Angeles (today).
    const items = [todo('x', '2026-12-21T20:00:00Z')]
    expect(groupTodos(items, NOW, SH).upcoming).toHaveLength(1)
    expect(groupTodos(items, at('2026-12-21T09:00:00-08:00'), LA).today).toHaveLength(1)
  })
  it('keeps a held to-do with the others of its time', () => {
    const g = groupTodos([todo('lost', null, { access: 'lost', space: null })], NOW, SH)
    expect(g.none).toHaveLength(1)
  })
})

describe('the quick picks', () => {
  it('rounds three hours on to the hour, on the zone clock', () => {
    expect(laterToday(NOW, SH)).toBe(at('2026-12-21T17:00:00+08:00'))
    expect(laterToday(at('2026-12-21T14:40:00+08:00'), SH)).toBe(at('2026-12-21T18:00:00+08:00'))
    expect(laterToday(at('2026-12-21T09:00:00+08:00'), SH)).toBe(at('2026-12-21T12:00:00+08:00'))
    // A zone with a half-hour offset still lands on its own whole hour.
    expect(laterToday(at('2026-12-21T14:20:00+05:30'), 'Asia/Kolkata')).toBe(at('2026-12-21T17:00:00+05:30'))
  })
  it('is offered until 18:00 and not after', () => {
    expect(laterToday(at('2026-12-21T18:00:00+08:00'), SH)).toBe(at('2026-12-21T21:00:00+08:00'))
    expect(laterToday(at('2026-12-21T18:01:00+08:00'), SH)).toBeNull()
    expect(laterToday(at('2026-12-21T23:00:00+08:00'), SH)).toBeNull()
    expect(quickPicks(at('2026-12-21T19:00:00+08:00'), [], SH).map((p) => p.kind)).toEqual(['tomorrow', 'monday'])
  })
  it('offers tomorrow and the next Monday at 9:00', () => {
    const [later, tomorrow, monday] = quickPicks(NOW, [], SH)
    expect(later.kind).toBe('later')
    expect(tomorrow).toEqual({ kind: 'tomorrow', at: at('2026-12-22T09:00:00+08:00') })
    // Today is a Monday: the next one is a week on.
    expect(monday).toEqual({ kind: 'monday', at: at('2026-12-28T09:00:00+08:00') })
  })
  it('does not offer the same morning twice', () => {
    // A Sunday: the next Monday is tomorrow.
    const kinds = quickPicks(at('2026-12-20T10:00:00+08:00'), [], SH).map((p) => p.kind)
    expect(kinds).toEqual(['later', 'tomorrow'])
  })
  it('adds a morning for each date field that has a value ahead', () => {
    const picks = quickPicks(
      NOW,
      [
        { title: '截止', value: '2026-12-24' },
        { title: '开始', value: '2026-12-01' },
        { title: '结束', value: '' },
        { title: '其他', value: 5 },
      ],
      SH,
    )
    const fields = picks.filter((p) => p.kind === 'field')
    expect(fields).toEqual([{ kind: 'field', field: '截止', at: at('2026-12-24T09:00:00+08:00') }])
  })
})
