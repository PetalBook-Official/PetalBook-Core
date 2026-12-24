import { tm } from '@/i18n/moves'
import { clockTime, momentText } from '@/lib/time'

// A moment near today as a part of a sentence: "today at 14:19", "tomorrow at 14:19", and the date for any other day.
export function dayText(iso: string, now: number = Date.now()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const near = (days: number) => {
    const day = new Date(now)
    day.setDate(day.getDate() + days)
    return day.toDateString() === d.toDateString()
  }
  if (near(0)) return tm.card.today(clockTime(d))
  if (near(1)) return tm.card.tomorrow(clockTime(d))
  if (near(-1)) return tm.card.yesterday(clockTime(d))
  return tm.card.day(momentText(iso, now))
}
