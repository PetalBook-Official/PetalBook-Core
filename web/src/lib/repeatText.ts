// What the rule of a to-do says in one line, and the choices of the picker as a rule (docs/api.md, "Repeats").

import type { TodoRepeat, TodoRepeatRule } from '@/api/types'
import { lang } from '@/i18n'
import { ttd } from '@/i18n/todos'
import { shortDayLabel, weekdayLabel, weekdayOf, type Day } from './dateViews'

const words = ttd.repeat
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const sameDays = (a: readonly number[] = [], b: readonly number[] = []) => a.join() === b.join()
/** 1 Monday to 7 Sunday. */
export const isoWeekday = (day: Day): number => weekdayOf(day) || 7

const daysText = (days: readonly number[]) => {
  const names = days.map((d) => weekdayLabel(d % 7, lang, lang.startsWith('zh') ? 'narrow' : 'short'))
  return names.join(lang.startsWith('zh') ? '、' : ', ')
}

export function repeatText(rule: TodoRepeat): string {
  const { unit, every: n, days, until, from } = rule
  const day = from.slice(0, 10)
  const text =
    unit === 'day'
      ? words.everyDays(n)
      : unit === 'week'
        ? n === 1 && sameDays(days, WEEKDAYS)
          ? words.weekdays
          : words.everyWeeks(n, daysText(days ?? [isoWeekday(day)]))
        : unit === 'month'
          ? words.everyMonths(n, Number(day.slice(8)))
          : words.everyYears(n, shortDayLabel(day, lang))
  return until ? words.until(text, untilText(until)) : text
}
const untilText = (day: Day) =>
  new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    Date.parse(day),
  )

export type RepeatKind = 'none' | 'day' | 'weekdays' | 'week' | 'month' | 'year' | 'custom'
export const REPEAT_KINDS: RepeatKind[] = ['none', 'day', 'weekdays', 'week', 'month', 'year', 'custom']

// What is chosen in the picker. `every` is as it was typed; `days` null follows the day of the reminder.
export interface RepeatDraft {
  kind: RepeatKind
  every: string
  unit: TodoRepeatRule['unit']
  days: number[] | null
  until: string | null
}
export const NO_REPEAT: RepeatDraft = { kind: 'none', every: '2', unit: 'week', days: null, until: null }

export function repeatDraft(rule: TodoRepeat | null | undefined): RepeatDraft {
  if (!rule) return NO_REPEAT
  const own = [isoWeekday(rule.from.slice(0, 10))]
  const kind: RepeatKind =
    rule.every !== 1
      ? 'custom'
      : rule.unit !== 'week'
        ? rule.unit
        : sameDays(rule.days, WEEKDAYS)
          ? 'weekdays'
          : sameDays(rule.days, own)
            ? 'week'
            : 'custom'
  const days = rule.unit === 'week' && !sameDays(rule.days, own) ? (rule.days ?? null) : null
  return { kind, every: String(rule.every), unit: rule.unit, days: kind === 'custom' ? days : null, until: rule.until }
}

/** The rule for a reminder that begins on `day`: null for none, or what is wrong with what was entered. */
export function ruleOf(d: RepeatDraft, day: Day): TodoRepeatRule | null | { problem: string } {
  if (d.kind === 'none') return null
  if (d.until !== null && (!d.until || d.until < day)) return { problem: words.needEnd }
  const { until } = d
  if (d.kind === 'weekdays') return { unit: 'week', every: 1, days: WEEKDAYS, until }
  if (d.kind === 'week') return { unit: 'week', every: 1, days: [isoWeekday(day)], until }
  if (d.kind !== 'custom') return { unit: d.kind, every: 1, until }
  const every = /^\d{1,2}$/.test(d.every.trim()) ? Number(d.every) : 0
  if (every < 1) return { problem: words.needEvery }
  if (d.unit !== 'week') return { unit: d.unit, every, until }
  const days = d.days ?? [isoWeekday(day)]
  return days.length ? { unit: 'week', every, days, until } : { problem: words.needDay }
}

export const sameRule = (a: TodoRepeatRule | null | undefined, b: TodoRepeatRule | null | undefined): boolean =>
  !a || !b ? !a && !b : a.unit === b.unit && a.every === b.every && a.until === b.until && sameDays(a.days, b.days)
