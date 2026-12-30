import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TodoRepeat } from '@/api/types'
import { choiceOf, reminderDraft, repeatWith, type ReminderChoice, type ReminderDraft } from './reminderDraft'

beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-28T10:00:00Z') }))
afterEach(() => void vi.useRealTimers())

const monday: TodoRepeat = { unit: 'week', every: 1, days: [1], until: null, from: '2026-12-21T09:00' }
const now = (remindAt: string, repeat: TodoRepeat) => ({ remindAt, tz: 'UTC', email: true, repeat })
const choose = (of: ReturnType<typeof now>, change: (d: ReminderDraft) => Partial<ReminderDraft>) => {
  const d = reminderDraft(of, true)
  return choiceOf({ ...d, ...change(d) }, of) as ReminderChoice
}
const rule = (change: Partial<ReminderDraft['repeat']>) => (d: ReminderDraft) => ({
  repeat: { ...d.repeat, ...change },
})

describe('the choice of a reminder that repeats', () => {
  const due = now('2026-12-28T09:00:00Z', monday)
  it('is for this one time with a quick pick', () => {
    const c = choose(due, () => ({ day: '2026-12-29', time: '09:00', quick: true }))
    expect(c).toEqual({ remindAt: '2026-12-29T09:00:00+00:00', tz: 'UTC', email: true })
    expect(repeatWith(c, monday)).toEqual(monday)
    // Also past the last day of the rule.
    const ends = now(due.remindAt, { ...monday, until: '2026-12-28' })
    expect(choose(ends, () => ({ day: '2026-12-29', quick: true }))).not.toHaveProperty('repeat')
  })
  it('leaves the rule where only the e-mail is another, also of one that was put off', () => {
    const off = now('2026-12-30T09:00:00Z', { ...monday, moved: '2026-12-28T09:00' })
    expect(choose(off, () => ({ email: false }))).toEqual({
      remindAt: '2026-12-30T09:00:00+00:00',
      tz: 'UTC',
      email: false,
    })
    // What is changed of the rule is of its own day, not of the day it was put off to.
    expect(choose(off, rule({ until: '2027-03-01' }))).toMatchObject({
      repeat: { days: [1], until: '2027-03-01', from: monday.from, moved: '2026-12-28T09:00' },
      passed: true,
    })
    expect(choose(off, rule({ kind: 'custom', every: '2', unit: 'week' })).repeat).toEqual({
      ...monday,
      every: 2,
      from: '2026-12-28T09:00',
      moved: '2026-12-28T09:00',
    })
  })
  it('begins anew with a time that is entered, and with another unit', () => {
    expect(choose(due, () => ({ day: '2026-12-30' })).repeat).toEqual({
      unit: 'week',
      every: 1,
      days: [3],
      until: null,
    })
    expect(choose(due, rule({ kind: 'month' }))).toMatchObject({ repeat: { unit: 'month' } })
    expect(choose(due, rule({ kind: 'month' })).repeat).not.toHaveProperty('from')
    expect(choose(due, rule({ kind: 'none' })).repeat).toBeNull()
  })
  it('keeps the 31st, whichever day it stands at', () => {
    const february = now('2027-02-28T09:00:00Z', { unit: 'month', every: 1, until: null, from: '2026-10-31T09:00' })
    expect(choose(february, rule({ until: '2028-01-01' }))).toMatchObject({
      repeat: { from: '2026-10-31T09:00', until: '2028-01-01' },
      passed: true,
    })
    // Every two months from the February it stands at: a month with a 31st that is in step with it.
    expect(choose(february, rule({ kind: 'custom', every: '2', unit: 'month' })).repeat).toMatchObject({
      every: 2,
      from: '2026-12-31T09:00',
    })
  })
})
