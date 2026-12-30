import { describe, expect, it } from 'vitest'
import type { TodoRepeat } from '@/api/types'
import { nextRepeat, wallOf } from './repeat'
import cases from './repeatCases.json'

describe('the next time of a to-do that repeats', () => {
  it.each(cases)('$name', ({ rule, tz, after, next }) => {
    const got = nextRepeat(rule as TodoRepeat, tz, Date.parse(after))
    expect(got).toBe(next === null ? null : Date.parse(next))
  })
  it('keeps the first time as the clock of the zone reads it', () => {
    expect(wallOf(Date.parse('2026-12-22T01:00:00Z'), 'Asia/Shanghai')).toBe('2026-12-22T09:00')
  })
})
