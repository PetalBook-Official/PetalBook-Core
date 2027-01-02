import { lang, t } from '@/i18n'

const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })

// "just now", "5 minutes ago", "yesterday", and a plain date once it is more
// than a month old; the wording and the date's shape follow the language.
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const sec = Math.round((then - now) / 1000)
  const abs = Math.abs(sec)
  if (abs < 45) return t.time.justNow
  if (abs < 3600) return rtf.format(Math.round(sec / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(sec / 3600), 'hour')
  if (abs < 86_400 * 30) return rtf.format(Math.round(sec / 86_400), 'day')
  return shortDate(new Date(then), new Date(now))
}

// The formats a list uses on every row, made once: toLocaleString with options builds a new formatter on each call,
// which for a list of hundreds of rows is most of the time it takes to draw them.
const thisYear = new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric' })
const otherYear = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric' })
// What toLocaleString(lang, { hourCycle: 'h23' }) gives: the date and the time, all numeric.
const dateAndTime = new Intl.DateTimeFormat(lang, {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
})

// "11月21日" / "November 21"; the year only when it is not the current one.
export const shortDate = (d: Date, now: Date = new Date()) =>
  (d.getFullYear() === now.getFullYear() ? thisYear : otherYear).format(d)

// "2027年1月11日" / "January 11, 2027", always with the year. Empty for what is not a date.
export const longDate = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : otherYear.format(d)
}

// A day that is to come: the year only when it is more than half a year away, where the day alone could be taken for
// one that has passed.
export const dayToCome = (iso: string, now: number = Date.now()) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return (Math.abs(d.getTime() - now) > 183 * 86_400_000 ? otherYear : thisYear).format(d)
}

// 24-hour clock in both languages ("h23": plain `hour12: false` shows 24:05 in some English locales).
export const clockTime = (d: Date) =>
  d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const absoluteTime = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : dateAndTime.format(d)
}

// A moment close by, as short as it can be told: "14:05" today, "12/24/2026, 14:05" on another day.
const dayAndTime = new Intl.DateTimeFormat(lang, {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function momentText(iso: string, now: number = Date.now()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toDateString() === new Date(now).toDateString() ? clockTime(d) : dayAndTime.format(d)
}

// A moment in the viewer's own time with the name of the zone, as "2026年11月25日 14:48 (America/Los_Angeles)".
export const zonedTime = (iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const when = d.toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short', hourCycle: 'h23' })
  return `${when} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`
}

// Whole days since a moment (0 for one in the future or one that is not a date).
export function daysSince(iso: string, now: number = Date.now()): number {
  const then = Date.parse(iso)
  return Number.isNaN(then) ? 0 : Math.max(0, Math.floor((now - then) / 86_400_000))
}
