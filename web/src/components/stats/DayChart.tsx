import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { absoluteDay } from '@/components/admin/home/format'
import { useChartsAsTable } from '@/components/admin/home/TrendChart'
import { PANEL } from '@/components/admin/Panel'
import { Swap } from '@/components/ui/motion'
import { useScrollFade } from '@/components/ui/scroll-fade'
import { Segmented } from '@/components/ui/segmented'
import { tc } from '@/i18n/console'
import { gridOf } from './grid'
import type { Mark } from './marks'
import { Swatch } from './Swatch'

const tch = tc.dashboard.chart

export interface ChartPart<D> extends Mark {
  id: string
  name: string
  value: (day: D) => number
}

// What the bars can show. Each metric has its own axis: two are never on one.
export interface ChartMetric<D> {
  id: string
  // In the switch between metrics.
  label: string
  // In the words of the chart.
  name: string
  // Stacked from the bottom up; with more than one, they have a legend.
  parts: ChartPart<D>[]
  format: (n: number) => string
  // The axis steps in binary units.
  bytes?: boolean
  // Every day is a whole: its parts are drawn as shares of it, and the axis is in percent.
  share?: boolean
}

export interface ChartWords {
  title: string
  utc: string
  // The switch between metrics.
  metric: string
  day: string
  keys: string
  summary: (name: string, day: string, value: string) => string
  nothing: (name: string) => string
}

// "Each day": the last 30 days as bars, the parts of the chosen metric stacked; the days outside the chosen period
// dimmed. A day's figures show on hover, on a tap and by the arrow keys, the whole column being the target. The switch
// shown by the other charts turns it into a table.
export function DayChart<D extends { day: string }>({
  series,
  lit,
  metrics,
  words,
  table,
  figures,
  slot,
  className = '',
  missing,
  footer,
}: {
  series: D[]
  // How many of the last days are the chosen period.
  lit: number
  metrics: ChartMetric<D>[]
  words: ChartWords
  // The columns after the day, and a day's cells in them.
  table: { head: string[]; row: (day: D) => string[] }
  figures: (day: D) => ReactNode
  slot: string
  className?: string
  // Days there is nothing for, in the metric that is shown, drawn as that and never as 0; `label` is what the legend calls
  // them.
  // `quiet`: a dash on the axis in place of an outline, where most of the days may be without a value.
  missing?: { is: (day: D, metric: string) => boolean; label: string; quiet?: boolean }
  // Under the chart, whatever it shows: where there is more.
  footer?: ReactNode
}) {
  const [asTable, setAsTable] = useChartsAsTable()
  const [chosen, setChosen] = useState(metrics[0].id)
  const [active, setActive] = useState<number | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const id = useId()
  const metric = metrics.find((m) => m.id === chosen) ?? metrics[0]
  const { format, name, parts } = metric
  const values = series.map((d) => parts.reduce((n, p) => n + p.value(d), 0))
  const max = Math.max(0, ...values)
  const grid = metric.share ? [50, 100] : gridOf(max || 1, metric.bytes === true)
  const top = grid[grid.length - 1]
  const first = series.length - lit
  const peak = values.indexOf(max)
  const summary = max > 0 ? words.summary(name, absoluteDay(series[peak].day), format(max)) : words.nothing(name)

  // A tap elsewhere puts the figures away: a touch screen has no pointer that leaves.
  useEffect(() => {
    if (active === null) return
    const away = (e: PointerEvent) => {
      if (!plot.current?.contains(e.target as Node)) setActive(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [active])

  const onKey = (e: KeyboardEvent) => {
    const last = series.length - 1
    const to =
      e.key === 'ArrowLeft'
        ? active === null
          ? last
          : Math.max(0, active - 1)
        : e.key === 'ArrowRight'
          ? active === null
            ? last
            : Math.min(last, active + 1)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : e.key === 'Escape' && active !== null
                ? null
                : undefined
    if (to === undefined) return
    e.preventDefault()
    // Escape puts the figures away, and nothing around the chart closes with it.
    if (to === null) e.stopPropagation()
    setActive(to)
  }
  // A finger sliding across the plot reads the day under it.
  const onMove = (e: ReactPointerEvent) => {
    const box = plot.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    const i = Math.floor(((e.clientX - box.left) / box.width) * series.length)
    setActive(Math.min(series.length - 1, Math.max(0, i)))
  }
  const missed = missing !== undefined && series.some((d) => missing.is(d, metric.id))
  const at = active === null ? null : ((active + 0.5) / series.length) * 100

  // The switch stands beside the title where there is room for all the choices, else on a line of its own under the title
  // and the way to the table. Those two are moved before it, not it after them: as a picker it takes no class.
  const beside = metrics.length > 3 ? '@5xl/chart:order-none' : '@md/chart:order-none'

  return (
    <section data-slot={slot} aria-labelledby={`${id}-title`} className={`@container/chart ${PANEL} p-4 ${className}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* In a narrow card its words wrap, so that the way to the table stays in its line. */}
        <div className={`-order-2 mr-auto min-w-0 flex-1 @md/chart:flex-initial ${beside}`}>
          <h2 id={`${id}-title`} className="text-sm font-medium">
            {words.title}
          </h2>
          <p className="text-xs text-muted-foreground">{words.utc}</p>
        </div>
        {!asTable && metrics.length > 1 && (
          <Segmented
            label={words.metric}
            value={metric.id}
            onChange={setChosen}
            options={metrics.map((m) => ({ value: m.id, label: m.label }))}
            className={`w-full ${metrics.length > 3 ? '@5xl/chart:w-auto' : '@md/chart:w-56'}`}
          />
        )}
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable(!asTable)}
          // Its words end on the edge of the card's content.
          className={`-order-1 -mr-2 inline-flex h-8 shrink-0 touch-hit items-center rounded-md px-2 text-xs whitespace-nowrap text-muted-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:h-9 ${beside}`}
        >
          {asTable ? tch.showChart : tch.showTable}
        </button>
      </div>

      <Swap on={asTable ? 'table' : metric.id}>
        {asTable ? (
          <Sideways>
            <table className="w-full text-xs whitespace-nowrap tabular-nums">
              <caption className="sr-only">{words.title}</caption>
              <thead className="sticky top-0 bg-card text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 bg-card px-2 py-1.5 text-left font-medium">
                    {words.day}
                  </th>
                  {table.head.map((h) => (
                    <th key={h} scope="col" className="px-2 py-1.5 text-right font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* The newest first: today is what is looked for. */}
                {[...series].reverse().map((d) => (
                  <tr key={d.day} className="border-t">
                    <th scope="row" className="sticky left-0 bg-card px-2 py-1 text-left font-normal">
                      {absoluteDay(d.day)}
                    </th>
                    {table.row(d).map((v, i) => (
                      <td key={i} className="px-2 py-1 text-right">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Sideways>
        ) : max === 0 ? (
          <p className="mt-3 flex h-40 items-center justify-center text-center text-sm text-muted-foreground">
            {words.nothing(name)}
          </p>
        ) : (
          <>
            {(parts.length > 1 || missed) && (
              <ul
                data-slot="chart-legend"
                className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
              >
                {parts.map((p) => (
                  <li key={p.id} className="flex items-center gap-1.5">
                    <Swatch color={p.color} pattern={p.pattern} />
                    {p.name}
                  </li>
                ))}
                {missed && (
                  <li className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={
                        missing.quiet ? `w-2.5 shrink-0 ${MISSING_QUIET}` : `size-2.5 shrink-0 rounded-[3px] ${MISSING}`
                      }
                    />
                    {missing?.label}
                  </li>
                )}
              </ul>
            )}
            <div className="mt-4 grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-1.5">
              <div
                aria-hidden="true"
                className="relative h-40 text-right text-[11px] text-muted-foreground tabular-nums"
              >
                {[0, ...grid].map((v) => (
                  <span
                    key={v}
                    className="absolute right-0 translate-y-1/2 leading-none whitespace-nowrap"
                    style={{ bottom: `${(v / top) * 100}%` }}
                  >
                    {v === 0 ? '0' : format(v)}
                  </span>
                ))}
              </div>
              <div className="relative h-40">
                {grid.map((v) => (
                  <span
                    key={v}
                    aria-hidden="true"
                    data-slot="chart-grid"
                    className="absolute inset-x-0 border-t border-border/70"
                    style={{ bottom: `calc(${(v / top) * 100}% - 1px)` }}
                  />
                ))}
                <span aria-hidden="true" className="absolute inset-x-0 -bottom-px border-t border-foreground/25" />
                <div
                  ref={plot}
                  data-slot="chart-plot"
                  role="group"
                  aria-label={`${summary}. ${words.keys}`}
                  tabIndex={0}
                  onKeyDown={onKey}
                  data-pressable
                  onBlur={() => setActive(null)}
                  onPointerMove={onMove}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
                  // More days than the plot has room for gaps between them stand side by side.
                  className={`relative flex h-full touch-pan-y items-stretch rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-card ${series.length > 62 ? '' : 'gap-px sm:gap-1'}`}
                >
                  {series.map((d, i) => {
                    const shown = parts.map((p) => ({ ...p, amount: p.value(d) }))
                    const height = metric.share ? (values[i] > 0 ? 100 : 0) : (values[i] / top) * 100
                    return (
                      <div
                        key={d.day}
                        data-slot="chart-day"
                        data-day={d.day}
                        data-dimmed={i < first ? '' : undefined}
                        onPointerOver={() => setActive(i)}
                        onClick={() => setActive(i)}
                        className={`flex min-w-0 flex-1 flex-col justify-end ${active === i ? 'bg-muted' : ''}`}
                      >
                        {missing?.is(d, metric.id) && (
                          <span
                            data-slot="chart-missing"
                            className={missing.quiet ? MISSING_QUIET : `h-full ${MISSING}`}
                          />
                        )}
                        <div
                          className={`flex flex-col-reverse gap-0.5 overflow-hidden rounded-t-[4px] transition-opacity duration-fast motion-reduce:transition-none ${values[i] > 0 ? 'min-h-0.5' : ''} ${i < first ? 'opacity-35' : ''}`}
                          style={{ height: `${height}%` }}
                        >
                          {shown
                            .filter((p) => p.amount > 0)
                            .map((p) => (
                              <span
                                key={p.id}
                                data-part={p.id}
                                className={`min-h-px basis-0 ${p.color}`}
                                style={{ ...p.pattern, flexGrow: p.amount / values[i] }}
                              />
                            ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
                {active !== null && at !== null && (
                  // Above the plot, so it covers no bar; it leans as far to a side as its day is, so it stays inside.
                  <div
                    data-slot="chart-tooltip"
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-full z-20 mb-1 w-max min-w-40 rounded-md border bg-popover p-2 text-xs text-popover-foreground shadow-md"
                    style={{ left: `${at}%`, transform: `translateX(-${at}%)` }}
                  >
                    {figures(series[active])}
                  </div>
                )}
              </div>
              <div aria-hidden="true" />
              <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                {[0, Math.floor((series.length - 1) / 2), series.length - 1].map((i) => (
                  <span key={i} data-slot="chart-date">
                    {series[i] ? absoluteDay(series[i].day) : ''}
                  </span>
                ))}
              </div>
            </div>
            <div aria-live="polite" className="sr-only">
              {active !== null && figures(series[active])}
            </div>
          </>
        )}
      </Swap>
      {footer}
    </section>
  )
}

// A day that was not counted: an outline, with no bar in it.
const MISSING = 'border border-dashed border-muted-foreground/50'
const MISSING_QUIET = 'h-0.5 bg-muted-foreground/40 forced-colors:bg-[CanvasText]'

// The box of the days as a table. On a phone it is wider than the page: the fade says that more columns follow. (The
// days stay at the left, so that edge has none.)
function Sideways({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useScrollFade(box)
  return (
    <div
      ref={box}
      className={`mt-3 max-h-72 min-w-0 overflow-y-auto rounded-md border overflow-x-auto [mask-image:linear-gradient(to_right,#000_calc(100%-var(--fade-right,0px)),transparent)]`}
      data-slot="chart-table"
    >
      {children}
    </div>
  )
}
