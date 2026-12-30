// The time arithmetic of the to-dos (docs/api.md, "To-dos"): which day a moment is on in a zone, the groups of the list, the
// quick picks of the reminder picker and the RFC 3339 text the server is sent. Every function takes the zone and the clock as
// arguments (the browser's own by default), so a test fixes both.

import { lang } from '@/i18n'
import type { Todo } from '@/api/types'
import { browserZone, DAY, HOUR, dayKey, endOfDay, pad, partsOf, startOfDay, zonedInstant } from './zonedTime'

export { browserZone, dayKey, endOfDay, offsetMinutes, partsOf, rfc3339, startOfDay, zonedInstant } from './zonedTime'

// The hour of the quick picks that name a day ("Tomorrow, 09:00").
export const MORNING = 9
// "Later today" is offered until this hour of the day.
export const LATER_UNTIL = 18

export interface Groups {
  overdue: Todo[]
  today: Todo[]
  upcoming: Todo[]
  none: Todo[]
}

const byTime = (a: Todo, b: Todo) =>
  Date.parse(a.remindAt ?? '') - Date.parse(b.remindAt ?? '') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// The open to-dos in the groups of the list, by the day they fall on in the zone: before today is overdue, today is today.
export function groupTodos(items: Todo[], now: number = Date.now(), zone: string = browserZone()): Groups {
  const start = startOfDay(now, zone)
  const end = endOfDay(now, zone)
  const g: Groups = { overdue: [], today: [], upcoming: [], none: [] }
  for (const t of items) {
    const at = t.remindAt ? Date.parse(t.remindAt) : NaN
    if (Number.isNaN(at)) g.none.push(t)
    else if (at < start) g.overdue.push(t)
    else if (at < end) g.today.push(t)
    else g.upcoming.push(t)
  }
  g.overdue.sort(byTime)
  g.today.sort(byTime)
  g.upcoming.sort(byTime)
  return g
}

export type QuickKind = 'later' | 'tomorrow' | 'monday' | 'field'
export interface QuickPick {
  kind: QuickKind
  // The date field's title, for kind `field`.
  field?: string
  at: number
}

// "Later today": three hours on, rounded to the hour. Not offered once it is past 18:00 (it would be night, or tomorrow).
export function laterToday(now: number, zone: string = browserZone()): number | null {
  const p = partsOf(now, zone)
  if (p.h * 60 + p.min > LATER_UNTIL * 60) return null
  // Rounded on the zone's own clock: a zone with a half-hour offset has no whole hours of UTC.
  const q = partsOf(now + 3 * HOUR, zone)
  const rounded = zonedInstant(q.y, q.m, q.d, q.h + (q.min >= 30 ? 1 : 0), 0, zone)
  return dayKey(rounded, zone) === dayKey(now, zone) && rounded > now ? rounded : null
}

// The quick picks of the picker, in order: later today, tomorrow at 9:00, next Monday at 9:00, and a morning for each date
// field of the page that has a value still ahead (`dates`: field title and the value, as the page's header has it).
export function quickPicks(
  now: number,
  dates: { title: string; value: unknown }[] = [],
  zone: string = browserZone(),
): QuickPick[] {
  const out: QuickPick[] = []
  const later = laterToday(now, zone)
  if (later !== null) out.push({ kind: 'later', at: later })
  const p = partsOf(now, zone)
  const at = (offsetDays: number) => {
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d + offsetDays))
    return zonedInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), MORNING, 0, zone)
  }
  const tomorrow = at(1)
  out.push({ kind: 'tomorrow', at: tomorrow })
  // The Monday after today (a Monday asks for the next one); on a Sunday it is tomorrow, which is offered already.
  const untilMonday = (1 - p.weekday + 7) % 7 || 7
  const monday = at(untilMonday)
  if (monday !== tomorrow) out.push({ kind: 'monday', at: monday })
  for (const f of dates) {
    const m = typeof f.value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(f.value.trim()) : null
    if (!m) continue
    const day = zonedInstant(Number(m[1]), Number(m[2]), Number(m[3]), MORNING, 0, zone)
    if (day > now) out.push({ kind: 'field', field: f.title, at: day })
  }
  return out
}

// The date and the time of the custom inputs ("2026-12-22", "09:00") as a moment in the zone; null while either is empty
// or not a date.
export function fromInputs(date: string, time: string, zone: string = browserZone()): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const h = /^(\d{2}):(\d{2})$/.exec(time)
  if (!d || !h) return null
  const ms = zonedInstant(Number(d[1]), Number(d[2]), Number(d[3]), Number(h[1]), Number(h[2]), zone)
  return Number.isNaN(ms) ? null : ms
}

// The values of the custom inputs for a moment.
export function toInputs(ms: number, zone: string = browserZone()): { date: string; time: string } {
  const p = partsOf(ms, zone)
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.min)}` }
}

// The clock of a moment in a zone, 24-hour: "09:00".
export const clockOf = (ms: number, zone: string = browserZone()): string =>
  new Intl.DateTimeFormat(lang, { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)

// "Tue 22 Dec, 09:00" / "12月22日周二 09:00": the weekday, the date (with the year when it is not this one) and the clock.
export function whenText(ms: number, now: number = Date.now(), zone: string = browserZone()): string {
  const sameYear = partsOf(ms, zone).y === partsOf(now, zone).y
  const day = new Intl.DateTimeFormat(lang, {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(ms)
  return `${day}${lang.startsWith('zh') ? ' ' : ', '}${clockOf(ms, zone)}`
}

// The same with a word in place of a day near today: "Yesterday, 09:00" / "明天 09:00".
export function nearText(ms: number, now: number = Date.now(), zone: string = browserZone()): string {
  const days = Math.round((Date.parse(dayKey(ms, zone)) - Date.parse(dayKey(now, zone))) / DAY)
  if (Math.abs(days) > 1) return whenText(ms, now, zone)
  const word = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(days, 'day')
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}${lang.startsWith('zh') ? ' ' : ', '}${clockOf(ms, zone)}`
}

// What a zone is called: "Japan Time" / "日本时间"; its own name where the system has no other.
export function zoneName(zone: string, at: number = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat(lang, { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(at)
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? zone
  } catch {
    return zone
  }
}
