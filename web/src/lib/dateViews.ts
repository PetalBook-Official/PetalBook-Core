// The calendar and the timeline of a saved view (docs/api.md, "View"): which day a page is on, which days a page
// covers, the days on screen, and the `range` filters that ask the listing for just those. Pure, so all of it is
// tested without a page. A day is a text `YYYY-MM-DD`, with no time zone: the dates of a header are days.

import type { ListParams, PageSummary, PageType, PropFilter, TypeField } from '@/api/types'

export type Day = string

// The built-in date every page has; the default field of a calendar.
export const CREATED = 'created'

// The fields of a type that hold a date: what a calendar can be placed by, and a timeline can run from and to.
export const dateFieldsOf = (type: PageType | undefined): TypeField[] =>
  (type?.fields ?? []).filter((f) => f.kind === 'date')

// The most pages a calendar or a timeline reads: a window with more is cut, and says so.
export const RANGE_CAP = 500

const DAY_MS = 86_400_000

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

// A day as the number of days since 1970-01-01, for arithmetic that never meets a time zone or a daylight saving shift.
export function dayNumber(day: Day): number {
  const [y, m, d] = day.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

export function dayFromNumber(n: number): Day {
  const d = new Date(n * DAY_MS)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export const addDays = (day: Day, n: number): Day => dayFromNumber(dayNumber(day) + n)
export const daysBetween = (from: Day, to: Day): number => dayNumber(to) - dayNumber(from)

// The first `YYYY-MM-DD` of a header value that is a real day (`2026-11-05`, or a date and time that starts with one);
// null for anything else. A list holds several values: its first day counts.
export function dayOfValue(v: unknown): Day | null {
  if (Array.isArray(v)) {
    for (const x of v) {
      const d = dayOfValue(x)
      if (d) return d
    }
    return null
  }
  if (typeof v !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?![0-9])/.exec(v.trim())
  if (!m) return null
  const day = `${m[1]}-${m[2]}-${m[3]}`
  return dayFromNumber(dayNumber(day)) === day ? day : null
}

// The day today is, where the person is.
export function todayDay(now: Date = new Date()): Day {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// 0 for Sunday … 6 for Saturday.
export const weekdayOf = (day: Day): number => (((dayNumber(day) + 4) % 7) + 7) % 7

// The first day of the week of `day`: weeks start on Monday for Chinese, on Sunday for English.
export function weekStart(day: Day, monday: boolean): Day {
  const back = monday ? (weekdayOf(day) + 6) % 7 : weekdayOf(day)
  return addDays(day, -back)
}

export const weekDays = (start: Day): Day[] => Array.from({ length: 7 }, (_, i) => addDays(start, i))

// --- months ---------------------------------------------------------------------------------------------------------

export type Month = string // `YYYY-MM`

export const monthOfDay = (day: Day): Month => day.slice(0, 7)
export const firstOfMonth = (m: Month): Day => `${m}-01`

export function addMonths(m: Month, n: number): Month {
  const [y, mo] = m.split('-').map(Number)
  const i = y * 12 + (mo - 1) + n
  return `${pad(Math.floor(i / 12), 4)}-${pad((i % 12) + 1)}`
}

// The weeks a month grid shows: every week that has a day of the month, 4 to 6 of them, each of seven days.
export function monthGrid(m: Month, monday: boolean): Day[][] {
  const first = firstOfMonth(m)
  const last = addDays(firstOfMonth(addMonths(m, 1)), -1)
  const weeks: Day[][] = []
  for (let s = weekStart(first, monday); s <= last; s = addDays(s, 7)) weeks.push(weekDays(s))
  return weeks
}

// The weekday numbers in the order of a week's columns (0 is Sunday).
export const weekdayOrder = (monday: boolean): number[] => (monday ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6])

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(lang: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${lang}|${JSON.stringify(opts)}`
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(lang, { ...opts, timeZone: 'UTC' })
    formatters.set(key, f)
  }
  return f
}
const at = (day: Day) => new Date(dayNumber(day) * DAY_MS)

export const monthLabel = (m: Month, lang: string): string =>
  formatter(lang, { year: 'numeric', month: 'long' }).format(at(firstOfMonth(m)))
export const shortMonthLabel = (m: Month, lang: string): string =>
  formatter(lang, { month: 'short' }).format(at(firstOfMonth(m)))
export const weekdayLabel = (weekday: number, lang: string, style: 'short' | 'narrow' = 'short'): string =>
  formatter(lang, { weekday: style }).format(at(addDays('2026-11-01', weekday))) // 2026-11-01 is a Sunday
export const dayLabel = (day: Day, lang: string): string =>
  formatter(lang, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(at(day))
export const shortDayLabel = (day: Day, lang: string): string =>
  formatter(lang, { month: 'short', day: 'numeric' }).format(at(day))

// --- where a page is ------------------------------------------------------------------------------------------------

// What a page holds under a field of a view: `created` (or an empty field) is its own date, anything else a property
// of its header. Needs the listing to have asked for `props`.
export function fieldDay(page: Pick<PageSummary, 'created' | 'props'>, field: string): Day | null {
  if (field === '' || field === CREATED) return dayOfValue(page.created)
  return dayOfValue(page.props?.[field])
}

// The pages of a calendar by the day they are on (`date`: a property, or `created`). Pages without a day are counted
// apart.
export function placeByDay(
  pages: readonly PageSummary[],
  field: string,
): { byDay: Map<Day, PageSummary[]>; without: number } {
  const byDay = new Map<Day, PageSummary[]>()
  let without = 0
  for (const p of pages) {
    const d = fieldDay(p, field)
    if (!d) {
      without++
      continue
    }
    const list = byDay.get(d)
    if (list) list.push(p)
    else byDay.set(d, [p])
  }
  // A day lists its pages by title: the order of a listing (by what changed last) would shuffle a day's cell.
  for (const list of byDay.values()) list.sort((a, b) => (a.label || '').localeCompare(b.label || ''))
  return { byDay, without }
}

export interface Span {
  start: Day
  end: Day
}

// The days a page covers on a timeline: from its start to its end; a page without an end is one day long (an end before
// the start too); a page without a start is on no timeline (null).
export function spanOf(
  page: Pick<PageSummary, 'created' | 'props'>,
  startField: string,
  endField: string,
): Span | null {
  const start = fieldDay(page, startField)
  if (!start) return null
  const end = endField === '' ? null : fieldDay(page, endField)
  return { start, end: end && end >= start ? end : start }
}

export interface Bar {
  page: PageSummary
  span: Span
}

// The bars of a timeline that touch the window [from, to], earliest start first (then the longest, then the title).
export function barsIn(pages: readonly PageSummary[], startField: string, endField: string, from: Day, to: Day): Bar[] {
  const seen = new Set<string>()
  const out: Bar[] = []
  for (const page of pages) {
    if (seen.has(page.id)) continue
    seen.add(page.id)
    const span = spanOf(page, startField, endField)
    if (span && span.start <= to && span.end >= from) out.push({ page, span })
  }
  return out.sort(
    (a, b) =>
      a.span.start.localeCompare(b.span.start) ||
      b.span.end.localeCompare(a.span.end) ||
      (a.page.label || '').localeCompare(b.page.label || ''),
  )
}

// The bars grouped by the week they start in (the first week of the window for one that began before it), for the list
// of a phone.
export function barsByWeek(bars: readonly Bar[], from: Day, monday: boolean): { week: Day; bars: Bar[] }[] {
  const out: { week: Day; bars: Bar[] }[] = []
  const first = weekStart(from, monday)
  for (const b of bars) {
    const week = b.span.start < from ? first : weekStart(b.span.start, monday)
    const last = out[out.length - 1]
    if (last && last.week === week) last.bars.push(b)
    else out.push({ week, bars: [b] })
  }
  return out
}

// --- asking the listing ---------------------------------------------------------------------------------------------

export type RangeParams = Pick<ListParams, 'filter' | 'createdFrom' | 'createdTo'>

// The conditions that keep the pages whose `field` is a day in [from, to] (either end may be open). `created` has its
// own parameters; a property is a `range` filter. The end of a property's range is the day after `to`: a value that
// also says a time (`2026-11-30T10:00`) sorts after the day it is on, and a day outside what is on screen is not placed.
export function rangeParams(field: string, from: Day | null, to: Day | null): RangeParams {
  if (field === '' || field === CREATED)
    return { ...(from ? { createdFrom: from } : {}), ...(to ? { createdTo: to } : {}) }
  const filter: PropFilter = { key: field, op: 'range', values: [from, to ? addDays(to, 1) : null] }
  return { filter: [filter] }
}

// Several conditions together: the filters add up, and the bounds of `created` narrow each other.
export function allOf(...parts: RangeParams[]): RangeParams {
  const filter = parts.flatMap((p) => p.filter ?? [])
  const from = parts.map((p) => p.createdFrom).filter((x): x is Day => !!x)
  const to = parts.map((p) => p.createdTo).filter((x): x is Day => !!x)
  return {
    ...(filter.length ? { filter } : {}),
    ...(from.length ? { createdFrom: from.reduce((a, b) => (a > b ? a : b)) } : {}),
    ...(to.length ? { createdTo: to.reduce((a, b) => (a < b ? a : b)) } : {}),
  }
}

// The listings a timeline reads for the window [from, to]: a page is on it when it starts by `to` and ends from `from`.
// With an end field, a page may have no end (one day long, so it must start inside the window): a second listing for
// those, since the first one's `range` filter on the end never keeps a page that has none. Without an end field, a page
// is one day long: it starts inside the window.
export function timelineRanges(
  start: string,
  end: string,
  from: Day,
  to: Day,
): { spanning: RangeParams; open: RangeParams | null } {
  if (end === '') return { spanning: rangeParams(start, from, to), open: null }
  const spanning = allOf(rangeParams(start, null, to), rangeParams(end, from, null))
  // A built-in `created` always has a value; the end of every page is there.
  if (end === CREATED) return { spanning, open: null }
  const inside = rangeParams(start, from, to)
  return { spanning, open: { ...inside, filter: [...(inside.filter ?? []), { key: end, op: 'empty' }] } }
}
