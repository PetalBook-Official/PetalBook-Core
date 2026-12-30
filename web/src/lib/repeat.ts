// How a to-do comes again (docs/api.md, "Repeats"): the time after a given one, by the clock of the to-do's zone. The cases of
// lib/repeatCases.json hold for every implementation of the rule. It imports nothing of the app, so the mock server can use it.

import type { Todo, TodoRepeat, TodoRepeatRule } from '../api/types.ts'
import { DAY, dayKey, pad, partsOf, zonedInstant } from './zonedTime.ts'

const dayNo = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY
// Days since Monday of the week a day is in.
const sinceMonday = (day: number) => (((day + 3) % 7) + 7) % 7

/** The wall-clock time of a moment, as a rule keeps its first one. */
export function wallOf(ms: number, zone: string): string {
  const p = partsOf(ms, zone)
  return `${dayKey(ms, zone)}T${pad(p.h)}:${pad(p.min)}`
}

export const sameDays = (a: readonly number[] = [], b: readonly number[] = []) => a.join() === b.join()
/** Whether two rules are one, wherever they began. */
export const sameRule = (a: TodoRepeatRule | null | undefined, b: TodoRepeatRule | null | undefined): boolean =>
  !a || !b ? !a && !b : a.unit === b.unit && a.every === b.every && a.until === b.until && sameDays(a.days, b.days)

type Timed = Pick<Todo, 'remindAt' | 'tz' | 'repeat'>
const fields = (wall: string) => wall.split(/[-T:]/).map(Number) as [number, number, number, number, number]
/** The time of its rule that a to-do stands for: its own, or the one it was moved from. */
export const ownTime = ({ remindAt, tz, repeat }: Timed): number | null =>
  !remindAt ? null : repeat?.moved ? zonedInstant(...fields(repeat.moved), tz) : Date.parse(remindAt)
/** When a to-do comes again: after now, after its time, and after the one it was moved from. */
export const nextOf = (t: Timed, now: number): number | null =>
  t.remindAt && t.repeat ? nextRepeat(t.repeat, t.tz, Math.max(now, Date.parse(t.remindAt), ownTime(t)!)) : null
/** The rule without what was moved: of a to-do that is at its own time. */
export function inPlace(repeat: TodoRepeat): TodoRepeat {
  const rule = { ...repeat }
  delete rule.moved
  return rule
}
/** The rule of a to-do that is given another time, and nothing else. */
export function movedTo(t: Timed, remindAt: string, tz: string): TodoRepeat | null {
  if (!t.repeat || !t.remindAt) return t.repeat
  const moved = t.repeat.moved ?? wallOf(Date.parse(t.remindAt), t.tz)
  const there = Math.floor(Date.parse(remindAt) / 60_000) * 60_000 === zonedInstant(...fields(moved), tz)
  return there ? inPlace(t.repeat) : { ...t.repeat, moved }
}

/** The first time of the rule after the moment `after`; null when there is none any more. */
export function nextRepeat(rule: TodoRepeat, zone: string, after: number): number | null {
  const [y, m, d, h, min] = fields(rule.from)
  const start = dayNo(y, m, d)
  const now = partsOf(after, zone)
  const today = dayNo(now.y, now.m, now.d)
  // The days of the k-th round of the rule, in order.
  const round = (k: number): number[] => {
    if (rule.unit === 'day') return [start + k * rule.every]
    if (rule.unit === 'week') {
      const monday = start - sinceMonday(start) + 7 * k * rule.every
      return (rule.days ?? [sinceMonday(start) + 1]).map((w) => monday + w - 1).filter((x) => x >= start)
    }
    const month = m - 1 + k * rule.every * (rule.unit === 'year' ? 12 : 1)
    const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate()
    return [Date.UTC(y, month, Math.min(d, last)) / DAY]
  }
  const months = (now.y - y) * 12 + now.m - m
  const passed =
    rule.unit === 'day'
      ? today - start
      : rule.unit === 'week'
        ? (today - start) / 7
        : rule.unit === 'month'
          ? months
          : months / 12
  const from = Math.max(0, Math.floor(passed / rule.every) - 1)
  for (let k = from; k < from + 5; k++)
    for (const day of round(k)) {
      const on = new Date(day * DAY)
      const key = on.toISOString().slice(0, 10)
      if (rule.until && key > rule.until) return null
      const at = zonedInstant(on.getUTCFullYear(), on.getUTCMonth() + 1, on.getUTCDate(), h, min, zone)
      if (at > after) return at
    }
  return null
}
