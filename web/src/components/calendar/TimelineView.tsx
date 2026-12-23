import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useGroups, useRangePages, useUrls } from '@/api/hooks'
import type { ListParams, PageType, PropFilter } from '@/api/types'
import { peekClick, useEntryPeek, usePeekOrder } from '@/components/peek/PeekProvider'
import {
  addDays,
  barsByWeek,
  barsIn,
  CREATED,
  dateFieldsOf,
  daysBetween,
  monthLabel,
  shortMonthLabel,
  monthOfDay,
  RANGE_CAP,
  shortDayLabel,
  timelineRanges,
  todayDay,
  weekdayLabel,
  weekdayOf,
  weekStart,
  type Bar as BarOf,
  type Day,
  type RangeParams,
} from '@/lib/dateViews'
import { usePageStyle } from '@/lib/icons/useStyles'
import { lang } from '@/i18n'
import { weekStartsOnMonday } from '@/lib/weekStart'
import { tcal } from '@/i18n/calendar'
import { Bar, NavButton, Notes, pageName, PageChip, type StyleOf } from './DateViewKit'
import { Reveal, useOpening } from '@/components/ui/motion'

// The timeline of a folder or a tag: a row for each page, a bar from its start to its end over a range of weeks. A
// page without an end is one day long; one without a start is not drawn, and a note counts them. Only the weeks of the
// range are read, by `range` filters on the start and the end (see timelineRanges). The bars sit in an area that
// scrolls sideways by itself, so the page never does; zoomed to the week each day is a column, zoomed to the month each
// week is seven thin ones. On a phone, a list grouped by week with the dates of each page instead of bars.

export type TimelineScope = { folder: string } | { tag: string }

type Zoom = 'week' | 'month'
// How many weeks the range holds, how wide a day is, and how far "earlier" and "later" move it.
const ZOOMS: Record<Zoom, { weeks: number; dayW: number; step: number; before: number }> = {
  week: { weeks: 8, dayW: 40, step: 4, before: 1 },
  month: { weeks: 26, dayW: 14, step: 13, before: 4 },
}
const PHONE = { weeks: 6, step: 3, before: 1 }
const LABEL_W = 176

interface Props {
  scope: TimelineScope
  // The type of the folder (a tag's pages have none): its first date is where a timeline starts until a view says.
  type: PageType | undefined
  // The fields a page runs from and to: a property or `created`; `start` "" is the type's first date, else `created`;
  // `end` "" has none (one day).
  start: string
  end: string
  filters: PropFilter[]
  // A phone, or a column too narrow for the bars.
  compact: boolean
}

export default function TimelineView({ scope, type, start: chosen, end, filters, compact }: Props) {
  const start = chosen || dateFieldsOf(type)[0]?.key || CREATED
  const monday = weekStartsOnMonday(lang)
  const today = todayDay()
  const [zoom, setZoom] = useState<Zoom>('week')
  const z = compact ? { ...ZOOMS.week, ...PHONE } : ZOOMS[zoom]
  const homeOf = (before: number) => addDays(weekStart(today, monday), -7 * before)
  const [origin, setOrigin] = useState<Day>(() => homeOf(ZOOMS.week.before))
  const days = z.weeks * 7
  const last = addDays(origin, days - 1)
  const style = usePageStyle()

  const where = useMemo(() => ('folder' in scope ? { folder: scope.folder } : { tag: [scope.tag] }), [scope])
  const ranges = useMemo(() => timelineRanges(start, end, origin, last), [start, end, origin, last])
  const paramsOf = (r: RangeParams): Omit<ListParams, 'cursor' | 'limit' | 'props'> => {
    const filter = [...filters, ...(r.filter ?? [])]
    return {
      ...where,
      ...(filter.length ? { filter } : {}),
      ...(r.createdFrom ? { createdFrom: r.createdFrom } : {}),
      ...(r.createdTo ? { createdTo: r.createdTo } : {}),
    }
  }
  const spanning = useRangePages(paramsOf(ranges.spanning), true, RANGE_CAP)
  const open = useRangePages(paramsOf(ranges.open ?? ranges.spanning), ranges.open !== null, RANGE_CAP)
  const items = useMemo(
    () => [...spanning.items, ...(ranges.open ? open.items : [])],
    [spanning.items, open.items, ranges.open],
  )
  const bars = useMemo(() => barsIn(items, start, end, origin, last), [items, start, end, origin, last])
  usePeekOrder(bars.map((b) => b.page.id))
  // How many pages have no start: counted over the whole listing, by the index.
  const groups = useGroups(
    { key: start, ...where, ...(filters.length ? { filter: filters } : {}) },
    start !== 'created',
  )
  const noStart = start === 'created' ? 0 : (groups.data?.empty ?? 0)

  const shown = useOpening<HTMLDivElement>(`${origin} ${zoom}`)
  const move = (dir: 1 | -1) => setOrigin(addDays(origin, 7 * z.step * dir))
  const pickZoom = (to: Zoom) => {
    setZoom(to)
    setOrigin(homeOf(ZOOMS[to].before))
  }
  const loading = spanning.loading || (ranges.open !== null && open.loading)
  const error = spanning.error ?? (ranges.open !== null ? open.error : null)
  const capped = spanning.capped || (ranges.open !== null && open.capped)
  const refetch = () => {
    spanning.refetch()
    if (ranges.open) open.refetch()
  }

  return (
    <div
      data-slot="timeline-view"
      data-start={start}
      data-end={end || undefined}
      data-compact={compact || undefined}
      className="min-w-0"
    >
      <Bar title={tcal.timeline.range(shortDayLabel(origin, lang), shortDayLabel(last, lang))} compact={compact}>
        {!compact && (
          <div role="group" aria-label={tcal.timeline.zoom} className="mr-1 flex items-center gap-1">
            {(['week', 'month'] as const).map((k) => (
              <NavButton
                key={k}
                label={k === 'week' ? tcal.timeline.zoomWeek : tcal.timeline.zoomMonth}
                pressed={zoom === k}
                onClick={() => pickZoom(k)}
                compact={false}
              >
                {k === 'week' ? tcal.timeline.zoomWeek : tcal.timeline.zoomMonth}
              </NavButton>
            ))}
          </div>
        )}
        <NavButton label={tcal.timeline.earlier} onClick={() => move(-1)} compact={compact}>
          <ChevronLeft />
        </NavButton>
        <NavButton label={tcal.timeline.today} onClick={() => setOrigin(homeOf(z.before))} compact={compact}>
          {tcal.timeline.today}
        </NavButton>
        <NavButton label={tcal.timeline.later} onClick={() => move(1)} compact={compact}>
          <ChevronRight />
        </NavButton>
      </Bar>
      <Notes
        loading={loading}
        error={error}
        capped={capped}
        cap={RANGE_CAP}
        loadingText={tcal.timeline.loading}
        failedText={tcal.timeline.loadFailed}
        cappedText={tcal.timeline.capped}
        retryText={tcal.timeline.retry}
        onRetry={refetch}
      />
      <Reveal open={noStart > 0}>
        <p role="note" data-slot="no-start" className="mb-2 text-xs text-muted-foreground">
          {tcal.timeline.noStart(noStart)}
        </p>
      </Reveal>
      {bars.length === 0 && !loading && !error && (
        <p className="py-8 text-center text-sm text-muted-foreground pb-fade">{tcal.timeline.empty}</p>
      )}
      {/* Other weeks, or another zoom, fade in. */}
      <div ref={shown}>
        {compact ? (
          bars.length > 0 && <WeekList bars={bars} origin={origin} monday={monday} style={style} />
        ) : (
          // The weeks stay on screen while their pages are read: moving or zooming does not blink the chart away.
          <Chart bars={bars} origin={origin} days={days} dayW={z.dayW} zoom={zoom} today={today} style={style} />
        )}
      </div>
    </div>
  )
}

// The bar itself: a click on it opens the page like the title beside it does; the title is what the keyboard and a
// screen reader reach, so the bar is left out of both.
function BarLink({
  page,
  span,
  className,
  left,
  width,
}: {
  page: BarOf['page']
  span: BarOf['span']
  className: string
  left: number
  width: number
}) {
  const urls = useUrls()
  const peek = useEntryPeek(page.id)
  return (
    <Link
      to={urls.page(page.id)}
      tabIndex={-1}
      aria-hidden="true"
      data-bar={page.id}
      data-from={span.start}
      data-to={span.end}
      title={tcal.timeline.bar(pageName(page), span.start, span.end)}
      onClick={(e) => peekClick(e, peek)}
      className={`absolute top-2 h-7 border border-primary/50 bg-primary/25 hover:bg-primary/40 ${className}`}
      style={{ left, width }}
    />
  )
}

function range(b: BarOf): string {
  const a = shortDayLabel(b.span.start, lang)
  return b.span.start === b.span.end ? a : `${a} – ${shortDayLabel(b.span.end, lang)}`
}

function WeekList({ bars, origin, monday, style }: { bars: BarOf[]; origin: Day; monday: boolean; style: StyleOf }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4" data-slot="week-list">
      {barsByWeek(bars, origin, monday).map((g) => {
        const label = `${shortDayLabel(g.week, lang)} – ${shortDayLabel(addDays(g.week, 6), lang)}`
        return (
          <section key={g.week} aria-label={tcal.timeline.weekOf(label)} data-week={g.week}>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h3>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
              {g.bars.map((b) => (
                <li key={b.page.id} className="min-w-0 pb-fade">
                  <PageChip
                    page={b.page}
                    style={style}
                    wrapTitle
                    className="min-h-11 rounded-lg border bg-card px-3 text-sm"
                  >
                    <span className="block truncate text-xs text-muted-foreground">{range(b)}</span>
                  </PageChip>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function Chart({
  bars,
  origin,
  days,
  dayW,
  zoom,
  today,
  style,
}: {
  bars: BarOf[]
  origin: Day
  days: number
  dayW: number
  zoom: Zoom
  today: Day
  style: StyleOf
}) {
  const width = days * dayW
  const todayAt = daysBetween(origin, today)
  const ticks = zoom === 'week' ? days : days / 7
  const tickW = zoom === 'week' ? dayW : dayW * 7
  // The months across the top.
  const months = useMemo(() => {
    const out: { month: string; days: number }[] = []
    for (let i = 0; i < days; i++) {
      const m = monthOfDay(addDays(origin, i))
      const last = out[out.length - 1]
      if (last && last.month === m) last.days++
      else out.push({ month: m, days: 1 })
    }
    return out
  }, [origin, days])
  const lines = {
    backgroundImage: 'linear-gradient(to right, var(--border) 1px, transparent 1px)',
    backgroundSize: `${tickW}px 100%`,
  }
  return (
    <div
      role="region"
      aria-label={tcal.timeline.area}
      tabIndex={0}
      data-slot="timeline-area"
      className="max-w-full overflow-x-auto rounded-lg border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <div className="relative" style={{ width: LABEL_W + width }}>
        <div className="sticky top-0 z-20 flex border-b bg-muted/40 text-xs text-muted-foreground">
          <div className="sticky left-0 z-10 shrink-0 bg-muted" style={{ width: LABEL_W }} />
          <div style={{ width }}>
            <div className="flex border-b">
              {months.map((m) => (
                <div
                  key={m.month}
                  className="truncate border-l px-1.5 py-1 first:border-l-0"
                  style={{ width: m.days * dayW }}
                >
                  {m.days * dayW < 100 ? shortMonthLabel(m.month, lang) : monthLabel(m.month, lang)}
                </div>
              ))}
            </div>
            <div className="flex">
              {Array.from({ length: ticks }, (_, i) => {
                const day = addDays(origin, zoom === 'week' ? i : i * 7)
                return (
                  <div
                    key={day}
                    data-tick={day}
                    className="border-l px-1 py-1 text-center tabular-nums first:border-l-0"
                    style={{ width: tickW }}
                  >
                    {zoom === 'week' ? (
                      <>
                        <span className="block leading-none">{weekdayLabel(weekdayOf(day), lang, 'narrow')}</span>
                        <span className="block leading-tight">{Number(day.slice(8))}</span>
                      </>
                    ) : (
                      Number(day.slice(8))
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        <ul>
          {bars.map((b) => {
            const from = Math.max(0, daysBetween(origin, b.span.start))
            const to = Math.min(days - 1, daysBetween(origin, b.span.end))
            const cutL = b.span.start < origin
            const cutR = daysBetween(origin, b.span.end) > days - 1
            return (
              <li key={b.page.id} data-row={b.page.id} className="flex border-b last:border-b-0 pb-fade">
                <div className="sticky left-0 z-10 shrink-0 bg-card px-2 py-1" style={{ width: LABEL_W }}>
                  <PageChip page={b.page} style={style} className="text-sm">
                    <span className="block truncate text-xs text-muted-foreground">{range(b)}</span>
                  </PageChip>
                </div>
                <div className="relative h-11 shrink-0" style={{ width, ...lines }}>
                  <BarLink
                    page={b.page}
                    span={b.span}
                    className={`${cutL ? 'rounded-l-none border-l-0' : 'rounded-l-md'} ${cutR ? 'rounded-r-none border-r-0' : 'rounded-r-md'}`}
                    left={from * dayW + 1}
                    width={(to - from + 1) * dayW - 2}
                  />
                </div>
              </li>
            )
          })}
        </ul>
        {todayAt >= 0 && todayAt < days && (
          <div
            data-slot="today-line"
            aria-hidden="true"
            title={tcal.timeline.todayLine}
            className="pointer-events-none absolute top-0 bottom-0 z-[5] w-0.5 bg-primary"
            style={{ left: LABEL_W + todayAt * dayW + dayW / 2 - 1 }}
          />
        )}
      </div>
    </div>
  )
}
