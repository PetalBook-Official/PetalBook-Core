import { useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { useOpening } from '@/components/ui/motion'
import { lang } from '@/i18n'
import {
  addDays,
  addMonths,
  dayLabel,
  firstOfMonth,
  monthLabel,
  monthOfDay,
  weekDays,
  weekdayLabel,
  weekdayOrder,
  weekStart,
  type Day,
} from '@/lib/dateViews'
import { weekStartsOnMonday } from '@/lib/weekStart'

// The same day of another month, or its last one.
function sameDayIn(day: Day, months: number): Day {
  const to = addMonths(monthOfDay(day), months)
  const last = addDays(firstOfMonth(addMonths(to, 1)), -1)
  const same = `${to}-${day.slice(8)}`
  return same > last ? last : same
}

// A month to choose a day from. It is always six weeks high, so nothing under it moves from month to month. One day is the
// stop for Tab; the arrows go by day and week, Home and End to the ends of the week, Page Up and Page Down by month. Days
// before `min` cannot be chosen.
export function DateGrid({
  value,
  onChange,
  min,
  today,
  label,
  prev,
  next,
}: {
  value: Day
  onChange: (day: Day) => void
  min?: Day
  today: Day
  label: string
  // The names of the two buttons.
  prev: string
  next: string
}) {
  const monday = weekStartsOnMonday(lang)
  const [month, setMonth] = useState(monthOfDay(value))
  // A day chosen elsewhere (a quick pick) is shown.
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setMonth(monthOfDay(value))
  }
  const grid = useOpening<HTMLDivElement>(month)
  const wanted = useRef<Day | null>(null)

  const start = weekStart(firstOfMonth(month), monday)
  const weeks = Array.from({ length: 6 }, (_, i) => weekDays(addDays(start, 7 * i)))
  const can = (d: Day) => !min || d >= min
  // The stop for Tab: the chosen day where it is seen, else the first of the month that can be chosen.
  const first = firstOfMonth(month)
  const stop = monthOfDay(value) === month && can(value) ? value : min && min > first ? min : first

  const go = (d: Day) => {
    const to = can(d) ? d : min!
    wanted.current = to
    onChange(to)
    setMonth(monthOfDay(to))
  }
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const from = (e.target as HTMLElement).dataset.day
    if (!from) return
    const week = weekStart(from, monday)
    const to = {
      ArrowLeft: () => addDays(from, -1),
      ArrowRight: () => addDays(from, 1),
      ArrowUp: () => addDays(from, -7),
      ArrowDown: () => addDays(from, 7),
      Home: () => week,
      End: () => addDays(week, 6),
      PageUp: () => sameDayIn(from, -1),
      PageDown: () => sameDayIn(from, 1),
    }[e.key]
    if (!to) return
    e.preventDefault()
    go(to())
  }

  return (
    <div data-slot="date-grid" role="group" aria-label={label} className="min-w-0">
      <div className="mb-1 flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate pl-2 text-sm font-medium" aria-live="polite">
          {monthLabel(month, lang)}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={prev}
          title={prev}
          disabled={!!min && month <= monthOfDay(min)}
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={next}
          title={next}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-muted-foreground" aria-hidden="true">
        {weekdayOrder(monday).map((w) => (
          <span key={w} className="py-1">
            {weekdayLabel(w, lang, 'narrow')}
          </span>
        ))}
      </div>
      <div ref={grid} onKeyDown={onKey}>
        {weeks.map((week) => (
          <div key={week[0]} className="grid grid-cols-7">
            {week.map((day) => {
              const on = day === value
              return (
                <button
                  key={day}
                  type="button"
                  ref={(el) => {
                    if (!el || wanted.current !== day) return
                    wanted.current = null
                    el.focus({ preventScroll: true })
                  }}
                  data-day={day}
                  aria-label={dayLabel(day, lang)}
                  aria-pressed={on}
                  aria-current={day === today ? 'date' : undefined}
                  tabIndex={day === stop ? 0 : -1}
                  disabled={!can(day)}
                  onClick={() => onChange(day)}
                  className="group/day flex h-8 items-center justify-center outline-none disabled:opacity-40 pointer-coarse:h-11"
                >
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full text-sm tabular-nums transition-colors group-focus-visible/day:ring-3 group-focus-visible/day:ring-ring/50 pointer-coarse:size-9',
                      on
                        ? 'bg-primary font-medium text-primary-foreground'
                        : 'group-enabled/day:group-hover/day:bg-muted',
                      !on && monthOfDay(day) !== month && 'text-muted-foreground',
                      !on && day === today && 'font-semibold text-primary',
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
