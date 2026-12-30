// What a person enters in the picker of a reminder, and the change it makes (docs/api.md, "Repeats").

import type { Todo, TodoRepeat, TodoRepeatRule } from '@/api/types'
import { ttd } from '@/i18n/todos'
import { repeatDraft, ruleOf, sameRule, type RepeatDraft } from './repeatText'
import { wallOf } from './repeat'
import { browserZone, fromInputs, quickPicks, rfc3339, toInputs } from './todoTime'

// A time with the zone it was chosen in, and the person's choice of email. `repeat` is there only where the rule begins anew
// or ends: a time alone moves this one time.
export interface ReminderChoice {
  remindAt: string
  tz: string
  email: boolean
  repeat?: TodoRepeatRule | null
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

/** What the draft asks for, or what is wrong with it. */
export function choiceOf(d: ReminderDraft, current?: ReminderNow | null): ReminderChoice | { problem: string } {
  const at = fromInputs(d.day, d.time, d.zone)
  if (at === null) return { problem: ttd.picker.needTime }
  const rule = ruleOf(d.repeat, d.day)
  if (rule && 'problem' in rule) return rule
  const had = current?.remindAt ? current.repeat : null
  const moved = !current?.remindAt || Date.parse(current.remindAt) !== at || (!!had && current.tz !== d.zone)
  const begins = !sameRule(rule, had) || (!!rule && moved && !d.quick)
  return { remindAt: rfc3339(at, d.zone), tz: d.zone, email: d.email, ...(begins ? { repeat: rule } : {}) }
}

/** The rule as it would be with this choice, to say it before it is saved. */
export function repeatWith(choice: ReminderChoice, had: TodoRepeat | null | undefined): TodoRepeat | null {
  if (choice.repeat === undefined) return had ?? null
  return choice.repeat && { ...choice.repeat, from: wallOf(Date.parse(choice.remindAt), choice.tz) }
}

// (The server takes a time from a minute ago on.)
export const hasPassed = (remindAt: string): boolean => Date.parse(remindAt) < Date.now() - 60_000
