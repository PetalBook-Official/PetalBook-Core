// The time arithmetic of the to-dos (docs/api.md, "To-dos"): which day a moment is on in a zone, the groups of the list, the
// quick picks of the reminder picker and the RFC 3339 text the server is sent. Every function takes the zone and the clock as
// arguments (the browser's own by default), so a test fixes both.

import { lang } from '@/i18n'
import type { Todo } from '@/api/types'

export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

const HOUR = 3_600_000
const DAY = 24 * HOUR
// The hour of the quick picks that name a day ("Tomorrow, 09:00").
export const MORNING = 9
// "Later today" is offered until this hour of the day.
export const LATER_UNTIL = 18

interface Parts {
  y: number
  m: number
  d: number
  h: number
  min: number
  // 0 is Sunday.
  weekday: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    })
    formatters.set(zone, f)
  }
  return f
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// The calendar fields of a moment in a zone.
export function partsOf(ms: number, zone: string = browserZone()): Parts {
  const o: Record<string, string> = {}
  for (const p of formatter(zone).formatToParts(ms)) o[p.type] = p.value
  return {
    y: Number(o.year),
    m: Number(o.month),
    d: Number(o.day),
    h: Number(o.hour) % 24,
    min: Number(o.minute),
    weekday: WEEKDAYS.indexOf(o.weekday),
  }
}

// The offset of a zone at a moment, in minutes east of UTC.
export function offsetMinutes(ms: number, zone: string = browserZone()): number {
  const p = partsOf(ms, zone)
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min)
  return Math.round((asUtc - Math.floor(ms / 60_000) * 60_000) / 60_000)
}

// The moment at which a zone's clock reads the given date and time (a time the zone skips is read as an hour later; of a
// time it has twice, the first).
export function zonedInstant(
  y: number,
  m: number,
  d: number,
  h: number,
  min: number,
  zone: string = browserZone(),
): number {
  const naive = Date.UTC(y, m - 1, d, h, min)
  let guess = naive - offsetMinutes(naive, zone) * 60_000
  // The offset at the guess may differ from the one at the naive moment around a change of the clock: settle on it.
  guess = naive - offsetMinutes(guess, zone) * 60_000
  const p = partsOf(guess, zone)
  if (p.h !== h || p.min !== min) guess = naive - offsetMinutes(guess - DAY, zone) * 60_000
  return guess
}

const pad = (n: number) => String(n).padStart(2, '0')

// "2026-12-22": the day a moment is on, in a zone.
export function dayKey(ms: number, zone: string = browserZone()): string {
  const p = partsOf(ms, zone)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`
}

// The first moment of the day after the one `ms` is on: what "today" ends at.
export function endOfDay(ms: number, zone: string = browserZone()): number {
  const p = partsOf(ms, zone)
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d + 1))
  return zonedInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, zone)
}
export function startOfDay(ms: number, zone: string = browserZone()): number {
  const p = partsOf(ms, zone)
  return zonedInstant(p.y, p.m, p.d, 0, 0, zone)
}

// RFC 3339 with the zone's offset: "2026-12-22T09:00:00+08:00".
export function rfc3339(ms: number, zone: string = browserZone()): string {
  const p = partsOf(ms, zone)
  const off = offsetMinutes(ms, zone)
  const sign = off < 0 ? '-' : '+'
  const a = Math.abs(off)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}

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
