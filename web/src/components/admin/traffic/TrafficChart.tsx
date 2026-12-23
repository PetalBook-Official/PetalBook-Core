import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { TrafficDay, TrafficPeriod } from '@/api/types'
import { Swap } from '@/components/ui/motion'
import { useScrollFade } from '@/components/ui/scroll-fade'
import { Segmented } from '@/components/ui/segmented'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'
import { absoluteDay } from '../home/format'
import { useChartsAsTable } from '../home/TrendChart'
import { PANEL } from '../Panel'

const words = tp.traffic
const tch = tc.dashboard.chart

const LIT: Record<TrafficPeriod, number> = { today: 1, days7: 7, days30: 30 }

// The parts of a bar, from the bottom up: a color checked for color blindness, and over two of them a pattern in the
// color of the card, so that they are told apart without color too.
const PARTS: readonly {
  id: 'pictures' | 'downloads' | 'other'
  name: string
  color: string
  pattern?: CSSProperties
}[] = [
  { id: 'pictures', name: words.pictures, color: 'bg-[#0369a1] dark:bg-[#0284c7]' },
  {
    id: 'downloads',
    name: words.downloads,
    color: 'bg-[#d97706]',
    pattern: {
      backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 2.5px, var(--color-card) 2.5px 4px)',
    },
  },
  {
    id: 'other',
    name: words.other,
    color: 'bg-[#7c3aed] dark:bg-[#8b5cf6]',
    pattern: {
      backgroundImage: 'radial-gradient(circle, var(--color-card) 1.1px, transparent 1.5px)',
      backgroundSize: '4px 4px',
    },
  },
]
type Part = (typeof PARTS)[number]['id']
type Mark = Pick<(typeof PARTS)[number], 'color' | 'pattern'>

// What is left of everything sent once pictures and downloads are taken from it, never below nothing.
export const partsOf = (d: TrafficDay): Record<Part, number> => ({
  pictures: d.pictures,
  downloads: d.downloads,
  other: Math.max(0, d.sent - d.pictures - d.downloads),
})
const totalOf = (d: TrafficDay) => d.pictures + d.downloads + partsOf(d).other

// The grid lines: two or three, evenly spaced by a round step, the highest one at or above the largest value. Bytes
// are in binary units, with 256 and 512 for steps, so that twice or three times a step is never a thousand and something
// of a unit where it is one of the next.
const BYTE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 256, 512]
const COUNT_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 250, 500]
export function gridOf(max: number, bytes: boolean): number[] {
  const units = bytes ? [1024, 1024 ** 2, 1024 ** 3, 1024 ** 4, 1024 ** 5] : [1, 1000, 1_000_000, 1_000_000_000]
  const steps = units.flatMap((u) => (bytes ? BYTE_STEPS : COUNT_STEPS).map((n) => n * u))
  const step = steps.find((s) => s * 3 >= max) ?? max / 3
  return Array.from({ length: Math.max(2, Math.ceil(max / step)) }, (_, i) => (i + 1) * step)
}

const count = (n: number) => n.toLocaleString()

function Swatch({ color, pattern }: Mark) {
  return (
    <span
      aria-hidden="true"
      data-slot="swatch"
      className={`size-2.5 shrink-0 rounded-[3px] ${color}`}
      style={pattern}
    />
  )
}

// A day's date and all its figures.
function DayFigures({ day }: { day: TrafficDay }) {
  const parts = partsOf(day)
  const line = (name: string, value: string, mark?: Mark) => (
    <div key={name} className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {mark ? <Swatch color={mark.color} pattern={mark.pattern} /> : null}
        {name}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  )
  return (
    <>
      <div className="mb-1 font-medium">{absoluteDay(day.day)}</div>
      {PARTS.map((p) => line(p.name, formatBytes(parts[p.id]), p))}
      <div className="mt-1 border-t pt-1">
        {line(words.sent, formatBytes(day.sent))}
        {line(words.views, count(day.views))}
      </div>
    </>
  )
}

// "Each day": the last 30 days as bars, what was sent stacked by its parts, or how often pages were opened (never both
// on one axis); the days outside the chosen period dimmed. A day's figures show on hover, on a tap and by the arrow
// keys, the whole column being the target. The switch shown by the other charts turns it into a table.
export function TrafficChart({
  series,
  period,
  className = '',
}: {
  series: TrafficDay[]
  period: TrafficPeriod
  className?: string
}) {
  const [asTable, setAsTable] = useChartsAsTable()
  const [metric, setMetric] = useState<'data' | 'views'>('data')
  const [active, setActive] = useState<number | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const id = useId()
  const views = metric === 'views'
  const values = series.map((d) => (views ? d.views : totalOf(d)))
  const max = Math.max(0, ...values)
  const grid = gridOf(max || 1, !views)
  const top = grid[grid.length - 1]
  const format = views ? count : formatBytes
  const first = series.length - LIT[period]
  const name = views ? words.views : words.sent
  const peak = values.indexOf(max)
  const summary =
    max > 0 ? words.chart.summary(name, absoluteDay(series[peak].day), format(max)) : words.chart.nothing(name)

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
  const at = active === null ? null : ((active + 0.5) / series.length) * 100

  return (
    <section
      data-slot="traffic-chart"
      aria-labelledby={`${id}-title`}
      className={`@container/chart ${PANEL} p-4 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-medium">
            {words.chart.title}
          </h2>
          <p className="text-xs text-muted-foreground">{words.chart.utc}</p>
        </div>
        {!asTable && (
          <Segmented
            label={words.chart.metric}
            value={metric}
            onChange={(v) => setMetric(v === 'views' ? 'views' : 'data')}
            options={[
              { value: 'data', label: words.chart.data },
              { value: 'views', label: words.chart.views },
            ]}
            className="order-last w-full @md/chart:order-none @md/chart:w-56"
          />
        )}
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable(!asTable)}
          className="inline-flex h-8 shrink-0 touch-hit items-center rounded-md px-2 text-xs whitespace-nowrap text-muted-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:h-9"
        >
          {asTable ? tch.showChart : tch.showTable}
        </button>
      </div>

      <Swap on={asTable ? 'table' : metric}>
        {asTable ? (
          <Sideways>
            <table className="w-full text-xs whitespace-nowrap tabular-nums">
              <caption className="sr-only">{words.chart.title}</caption>
              <thead className="sticky top-0 bg-card text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 bg-card px-2 py-1.5 text-left font-medium">
                    {words.chart.day}
                  </th>
                  {[words.sent, words.pictures, words.downloads, words.other, words.views].map((h) => (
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
                    {[d.sent, d.pictures, d.downloads, partsOf(d).other].map((v, i) => (
                      <td key={i} className="px-2 py-1 text-right">
                        {formatBytes(v)}
                      </td>
                    ))}
                    <td className="px-2 py-1 text-right">{count(d.views)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sideways>
        ) : max === 0 ? (
          <p className="mt-3 flex h-40 items-center justify-center text-center text-sm text-muted-foreground">
            {words.chart.nothing(name)}
          </p>
        ) : (
          <>
            {!views && (
              <ul
                data-slot="chart-legend"
                className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
              >
                {PARTS.map((p) => (
                  <li key={p.id} className="flex items-center gap-1.5">
                    <Swatch color={p.color} pattern={p.pattern} />
                    {p.name}
                  </li>
                ))}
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
                  aria-label={`${summary}. ${words.chart.keys}`}
                  tabIndex={0}
                  onKeyDown={onKey}
                  onBlur={() => setActive(null)}
                  onPointerMove={onMove}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
                  className="relative flex h-full touch-pan-y items-stretch gap-px rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:gap-1"
                >
                  {series.map((d, i) => {
                    const parts = partsOf(d)
                    const shown = views
                      ? [{ id: 'views', color: PARTS[0].color, pattern: undefined, value: d.views }]
                      : PARTS.map((p) => ({ id: p.id, color: p.color, pattern: p.pattern, value: parts[p.id] }))
                    const height = (values[i] / top) * 100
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
                        <div
                          className={`flex flex-col-reverse gap-0.5 overflow-hidden rounded-t-[4px] transition-opacity duration-fast motion-reduce:transition-none ${values[i] > 0 ? 'min-h-0.5' : ''} ${i < first ? 'opacity-35' : ''}`}
                          style={{ height: `${height}%` }}
                        >
                          {shown
                            .filter((p) => p.value > 0)
                            .map((p) => (
                              <span
                                key={p.id}
                                data-part={p.id}
                                className={`min-h-px basis-0 ${p.color}`}
                                style={{ ...p.pattern, flexGrow: p.value / values[i] }}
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
                    <DayFigures day={series[active]} />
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
              {active !== null && <DayFigures day={series[active]} />}
            </div>
          </>
        )}
      </Swap>
    </section>
  )
}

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
