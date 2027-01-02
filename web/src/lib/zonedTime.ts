// Calendar arithmetic in a time zone: the fields of a moment in a zone, the moment a zone's clock reads, the day a moment is
// on and RFC 3339 text with the zone's offset. It imports nothing, so the mock server (which runs outside the app's aliases)
// can use it too.

export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export interface Parts {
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
  // Of the offsets on either side of a change of the clock the earlier one comes first, as the server reads it.
  const by = (offset: number) => ({ at: naive - offset * 60_000, offset })
  const before = by(offsetMinutes(naive - DAY, zone))
  if (offsetMinutes(before.at, zone) === before.offset) return before.at
  const after = by(offsetMinutes(naive + DAY, zone))
  return offsetMinutes(after.at, zone) === after.offset ? after.at : before.at
}

export const pad = (n: number) => String(n).padStart(2, '0')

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
