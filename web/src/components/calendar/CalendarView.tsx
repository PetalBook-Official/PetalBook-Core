import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useRangePages } from '@/api/hooks'
import type { ListParams, PageSummary, PropFilter } from '@/api/types'
import { usePeekOrder } from '@/components/peek/PeekProvider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  addDays,
  addMonths,
  dayLabel,
  firstOfMonth,
  monthGrid,
  monthLabel,
  monthOfDay,
  placeByDay,
  rangeParams,
  RANGE_CAP,
  shortDayLabel,
  todayDay,
  weekDays,
  weekdayLabel,
  weekdayOf,
  weekdayOrder,
  weekStart,
  type Day,
} from '@/lib/dateViews'
import { usePageStyle } from '@/lib/icons/useStyles'
import { lang } from '@/i18n'
import { weekStartsOnMonday } from '@/lib/weekStart'
import { tcal } from '@/i18n/calendar'
import { Bar, NavButton, Notes, PageChip, type StyleOf } from './DateViewKit'
import { useOpening } from '@/components/ui/motion'

// The calendar of a folder or a tag: the pages on the day of one of their fields (a property that holds a date, or the
// day they were created). Only the weeks on screen are read, by a `range` filter on that field, so a calendar costs
// what a filtered listing does however many pages the folder has. A month grid where there is room; on a phone (or a
// column too narrow for seven days) a strip of the week and the list of the chosen day. Weeks start on Monday in
// Chinese and on Sunday in English.

export type CalendarScope = { folder: string } | { tag: string }

// How many pages a day of the month grid lists before "+N more".
export const DAY_ITEMS = 3

interface Props {
  scope: CalendarScope
  // The field the pages are placed by: a property, or `created` (also "").
  field: string
  filters: PropFilter[]
  // A phone, or a column too narrow for a grid.
  compact: boolean
  // Makes a page on that day (the field is then set to it); absent where a page cannot be made so.
  onCreate?: (day: Day) => void
}

export default function CalendarView({ scope, field, filters, compact, onCreate }: Props) {
  const monday = weekStartsOnMonday(lang)
  const today = todayDay()
  const [anchor, setAnchor] = useState<Day>(today)
  const [openDay, setOpenDay] = useState<Day | null>(null)
  const month = monthOfDay(anchor)
  const weeks = useMemo(
    () => (compact ? [weekDays(weekStart(anchor, monday))] : monthGrid(month, monday)),
    [compact, anchor, month, monday],
  )
  const from = weeks[0][0]
  const to = weeks[weeks.length - 1][6]
  const style = usePageStyle()

  const params = useMemo((): Omit<ListParams, 'cursor' | 'limit' | 'props'> => {
    const r = rangeParams(field, from, to)
    const filter = [...filters, ...(r.filter ?? [])]
    return {
      ...('folder' in scope ? { folder: scope.folder } : { tag: [scope.tag] }),
      ...(filter.length ? { filter } : {}),
      ...(r.createdFrom ? { createdFrom: r.createdFrom } : {}),
      ...(r.createdTo ? { createdTo: r.createdTo } : {}),
    }
  }, [scope, field, filters, from, to])
  const query = useRangePages(params, true, RANGE_CAP)
  const byDay = useMemo(() => placeByDay(query.items, field).byDay, [query.items, field])
  const inView = weeks.flat()
  usePeekOrder(inView.flatMap((d) => (byDay.get(d) ?? []).map((p) => p.id)))

  const step = (dir: 1 | -1) => {
    if (compact) setAnchor(addDays(anchor, 7 * dir))
    else {
      const m = addMonths(month, dir)
      setAnchor(m === monthOfDay(today) ? today : firstOfMonth(m))
    }
  }
  const shown = useOpening<HTMLDivElement>(compact ? from : month)
  const title = compact ? `${shortDayLabel(from, lang)} – ${shortDayLabel(to, lang)}` : monthLabel(month, lang)
  return (
    <div data-slot="calendar-view" data-field={field || 'created'} data-compact={compact || undefined}>
      <Bar title={title} compact={compact}>
        <NavButton
          label={compact ? tcal.calendar.prevWeek : tcal.calendar.prevMonth}
          onClick={() => step(-1)}
          compact={compact}
        >
          <ChevronLeft />
        </NavButton>
        <NavButton label={tcal.calendar.today} onClick={() => setAnchor(today)} compact={compact}>
          {tcal.calendar.today}
        </NavButton>
        <NavButton
          label={compact ? tcal.calendar.nextWeek : tcal.calendar.nextMonth}
          onClick={() => step(1)}
          compact={compact}
        >
          <ChevronRight />
        </NavButton>
      </Bar>
      <Notes
        loading={query.loading}
        error={query.error}
        capped={query.capped}
        cap={RANGE_CAP}
        loadingText={tcal.calendar.loading}
        failedText={tcal.calendar.loadFailed}
        cappedText={tcal.calendar.capped}
        retryText={tcal.calendar.retry}
        onRetry={query.refetch}
      />
      {/* Another month, or another week, fades in. */}
      <div ref={shown}>
        {compact ? (
          <WeekStrip
            days={weeks[0]}
            selected={anchor}
            onPick={setAnchor}
            byDay={byDay}
            today={today}
            style={style}
            onCreate={onCreate}
          />
        ) : (
          <MonthGrid
            weeks={weeks}
            month={month}
            monday={monday}
            byDay={byDay}
            today={today}
            style={style}
            onCreate={onCreate}
            onMore={setOpenDay}
          />
        )}
      </div>
      <Dialog open={openDay !== null} onOpenChange={(o) => !o && setOpenDay(null)}>
        <DialogContent className="max-h-[80dvh] overflow-y-auto" data-slot="calendar-day">
          {openDay && (
            <>
              <DialogHeader>
                <DialogTitle>{dayLabel(openDay, lang)}</DialogTitle>
                <DialogDescription className="sr-only">{tcal.calendar.dayTitle(openDay)}</DialogDescription>
              </DialogHeader>
              <DayList
                day={openDay}
                pages={byDay.get(openDay) ?? []}
                style={style}
                onCreate={
                  onCreate &&
                  ((d) => {
                    setOpenDay(null)
                    onCreate(d)
                  })
                }
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function MonthGrid({
  weeks,
  month,
  monday,
  byDay,
  today,
  style,
  onCreate,
  onMore,
}: {
  weeks: Day[][]
  month: string
  monday: boolean
  byDay: Map<Day, PageSummary[]>
  today: Day
  style: StyleOf
  onCreate?: (day: Day) => void
  onMore: (day: Day) => void
}) {
  return (
    <div
      role="group"
      aria-label={tcal.calendar.monthGrid(monthLabel(month, lang))}
      className="overflow-hidden rounded-lg border bg-card"
      data-slot="month-grid"
    >
      <div
        className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs text-muted-foreground"
        aria-hidden="true"
      >
        {weekdayOrder(monday).map((w) => (
          <div key={w} className="truncate px-1 py-1.5">
            {weekdayLabel(w, lang)}
          </div>
        ))}
      </div>
      {weeks.map((week, wi) => (
        <div key={week[0]} className={`grid grid-cols-7 ${wi > 0 ? 'border-t' : ''}`}>
          {week.map((day, di) => {
            const pages = byDay.get(day) ?? []
            const shown = pages.slice(0, DAY_ITEMS)
            const rest = pages.length - shown.length
            const outside = !day.startsWith(month)
            const isToday = day === today
            return (
              <div
                key={day}
                role="group"
                aria-label={tcal.calendar.dayCell(dayLabel(day, lang), pages.length)}
                data-day={day}
                data-today={isToday || undefined}
                data-outside={outside || undefined}
                className={`group/day min-w-0 min-h-24 p-1 ${di > 0 ? 'border-l' : ''} ${outside ? 'bg-muted/30' : ''}`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums ${isToday ? 'bg-primary font-medium text-primary-foreground' : outside ? 'text-muted-foreground' : ''}`}
                  >
                    {day.endsWith('-01') ? shortDayLabel(day, lang) : Number(day.slice(8))}
                  </span>
                  {onCreate && (
                    <button
                      type="button"
                      aria-label={tcal.calendar.newOn(day)}
                      title={tcal.calendar.newOn(day)}
                      onClick={() => onCreate(day)}
                      className="flex size-5 items-center justify-center rounded text-muted-foreground opacity-0 outline-none group-hover/day:opacity-100 hover:bg-muted focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:size-7 pointer-coarse:opacity-100"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  )}
                </div>
                <ul className="grid gap-0.5">
                  {shown.map((p) => (
                    <li key={p.id} className="min-w-0 pb-fade">
                      <PageChip page={p} style={style} className="px-1 py-0.5 text-xs hover:bg-muted" />
                    </li>
                  ))}
                </ul>
                {rest > 0 && (
                  <button
                    type="button"
                    onClick={() => onMore(day)}
                    aria-label={`${tcal.calendar.more(rest)}, ${dayLabel(day, lang)}`}
                    className="mt-0.5 w-full rounded px-1 py-0.5 text-left text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {tcal.calendar.more(rest)}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function WeekStrip({
  days,
  selected,
  onPick,
  byDay,
  today,
  style,
  onCreate,
}: {
  days: Day[]
  selected: Day
  onPick: (day: Day) => void
  byDay: Map<Day, PageSummary[]>
  today: Day
  style: StyleOf
  onCreate?: (day: Day) => void
}) {
  const chosen = useOpening<HTMLElement>(selected)
  return (
    <div data-slot="week-strip">
      <div
        role="group"
        aria-label={tcal.calendar.weekStrip(`${shortDayLabel(days[0], lang)} – ${shortDayLabel(days[6], lang)}`)}
        className="grid grid-cols-7 gap-1"
      >
        {days.map((day) => {
          const n = byDay.get(day)?.length ?? 0
          const on = day === selected
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              data-today={day === today || undefined}
              aria-pressed={on}
              aria-label={tcal.calendar.dayCell(dayLabel(day, lang), n)}
              onClick={() => onPick(day)}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${on ? 'border-primary bg-primary/10' : 'bg-card'} ${day === today ? 'font-semibold' : ''}`}
            >
              <span className="text-xs text-muted-foreground">{weekdayLabel(weekdayOf(day), lang, 'narrow')}</span>
              <span className="tabular-nums">{Number(day.slice(8))}</span>
              <span aria-hidden="true" className={`size-1.5 rounded-full ${n > 0 ? 'bg-primary' : 'bg-transparent'}`} />
            </button>
          )
        })}
      </div>
      <section ref={chosen} aria-label={dayLabel(selected, lang)} className="mt-4" data-slot="day-list">
        <h3 className="mb-2 text-sm font-medium">{dayLabel(selected, lang)}</h3>
        <DayList day={selected} pages={byDay.get(selected) ?? []} style={style} onCreate={onCreate} touch />
      </section>
    </div>
  )
}

// The pages of one day, as rows, and the button that makes another on that day.
function DayList({
  day,
  pages,
  style,
  onCreate,
  touch = false,
}: {
  day: Day
  pages: PageSummary[]
  style: StyleOf
  onCreate?: (day: Day) => void
  touch?: boolean
}) {
  return (
    <div className="grid gap-2">
      {pages.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tcal.calendar.dayEmpty}</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
          {pages.map((p) => (
            <li key={p.id} className="min-w-0 pb-fade">
              <PageChip
                page={p}
                style={style}
                className={`rounded-lg border bg-card px-3 text-sm hover:bg-muted ${touch ? 'min-h-11' : 'min-h-9'} pointer-coarse:min-h-11`}
              />
            </li>
          ))}
        </ul>
      )}
      {onCreate && (
        <Button
          variant="outline"
          onClick={() => onCreate(day)}
          aria-label={tcal.calendar.newOn(day)}
          className="justify-start"
        >
          <Plus />
          {tcal.calendar.newHere}
        </Button>
      )}
    </div>
  )
}
