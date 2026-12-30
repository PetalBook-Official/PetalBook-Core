// What a person enters in the picker of a reminder, and the change it makes (docs/api.md, "Repeats").

import type { Todo, TodoRepeat, TodoRepeatRule } from '@/api/types'
import { ttd } from '@/i18n/todos'
import { repeatDraft, ruleOf, type RepeatDraft } from './repeatText'
import { sameRule, wallOf } from './repeat'
import { DAY, pad } from './zonedTime'
import { browserZone, fromInputs, quickPicks, rfc3339, toInputs } from './todoTime'

// A time with the zone it was chosen in, and the person's choice of email. `repeat` is there only where the rule begins anew
// or ends, or is another in part: a time alone moves this one time. `passed` goes with a rule that keeps where it began.
export interface ReminderChoice {
  remindAt: string
  tz: string
  email: boolean
  repeat?: TodoRepeatRule | null
  passed?: true
}
// What the to-do has now.
export type ReminderNow = Pick<Todo, 'remindAt' | 'email'> & Partial<Pick<Todo, 'tz' | 'repeat'>>

export interface ReminderDraft {
  // The clock as it was when the picker opened: the quick picks do not move while it is on screen.
  now: number
  zone: string
  day: string
  time: string
  email: boolean
  repeat: RepeatDraft
  // The time is a quick pick.
  quick: boolean
}

export function reminderDraft(current: ReminderNow | null | undefined, remembered: boolean): ReminderDraft {
  const now = Date.now()
  // One time is the same moment in any zone; one that repeats goes by the clock of its own.
  const zone = (current?.repeat && current.tz) || browserZone()
  const at = current?.remindAt ? Date.parse(current.remindAt) : null
  const start = at ?? quickPicks(now, [], zone).find((p) => p.kind === 'tomorrow')!.at
  const { date, time } = toInputs(start, zone)
  return {
    now,
    zone,
    day: date,
    time,
    email: current ? current.email : remembered,
    repeat: repeatDraft(current?.repeat),
    quick: false,
  }
}

// The rule the to-do has now, whether its time is untouched, and the day the rule is for: one that was put off stands for
// another day than the one it is on.
function rulesOf(d: ReminderDraft, current: ReminderNow | null | undefined) {
  const had = (current?.remindAt && current.repeat) || null
  const at = fromInputs(d.day, d.time, d.zone)
  const stays = !!had && current!.tz === d.zone && Date.parse(current!.remindAt!) === at
  const own = stays ? (had.moved ?? wallOf(at!, d.zone)) : null
  return { at, had, own, day: own ? own.slice(0, 10) : d.day }
}
const untouched = (d: ReminderDraft, had: TodoRepeat) => JSON.stringify(d.repeat) === JSON.stringify(repeatDraft(had))

/** The day the weekday of the rule is taken from. */
export const repeatDay = (d: ReminderDraft, current?: ReminderNow | null): string => rulesOf(d, current).day
/** Whether the draft moves this one time and leaves the rule. */
export function movesOnce(d: ReminderDraft, current?: ReminderNow | null): boolean {
  const { had } = rulesOf(d, current)
  return !!had && d.quick && untouched(d, had)
}

// Where a rule began that is another in part, while the to-do stands at its time `own`. With another interval it goes on
// from there; that of months keeps its day of the month, so it began in one that has it, a number of intervals before.
function beganAt(rule: TodoRepeatRule, had: TodoRepeat, own: string): string {
  if (rule.every === had.every) return had.from
  if (rule.unit === 'day' || rule.unit === 'week') return own
  const [y, m] = own.split('-').map(Number) as [number, number]
  const day = Number(had.from.slice(8, 10))
  const step = rule.every * (rule.unit === 'year' ? 12 : 1)
  for (let k = 0; k < 12; k++) {
    const last = new Date(Date.UTC(y, m - k * step, 1) - DAY)
    if (last.getUTCDate() >= day)
      return `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(day)}${had.from.slice(10)}`
  }
  return had.from
}

/** What the draft asks for, or what is wrong with it. */
export function choiceOf(d: ReminderDraft, current?: ReminderNow | null): ReminderChoice | { problem: string } {
  const { at, had, own, day } = rulesOf(d, current)
  if (at === null) return { problem: ttd.picker.needTime }
  const choice = { remindAt: rfc3339(at, d.zone), tz: d.zone, email: d.email }
  if (had && (own || d.quick) && untouched(d, had)) return choice
  const rule = ruleOf(d.repeat, day)
  if (rule && 'problem' in rule) return rule
  if ((own || !had) && sameRule(rule, had)) return choice
  if (!own || !had || rule?.unit !== had.unit) return { ...choice, repeat: rule }
  const from = beganAt(rule, had, own)
  return { ...choice, repeat: { ...rule, from, ...(had.moved ? { moved: had.moved } : {}) }, passed: true }
}

/** The rule as it would be with this choice, to say it before it is saved. */
export function repeatWith(choice: ReminderChoice, had: TodoRepeat | null | undefined): TodoRepeat | null {
  if (choice.repeat === undefined) return had ?? null
  const { repeat, remindAt, tz } = choice
  return repeat && { ...repeat, from: repeat.from ?? wallOf(Date.parse(remindAt), tz) }
}

// (The server takes a time from a minute ago on.)
export const hasPassed = ({ remindAt, passed }: ReminderChoice): boolean =>
  !passed && Date.parse(remindAt) < Date.now() - 60_000
