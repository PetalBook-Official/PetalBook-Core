import { useId, useSyncExternalStore, type ReactNode } from 'react'
import { Swap } from '@/components/ui/motion'
import { absoluteDay } from './format'
import { tc } from '@/i18n/console'

const tch = tc.dashboard.chart

const KEY = 'pb.admin.chartsAsTable'

// Whether the charts are shown as tables: one choice for all of them, kept in this browser only. The listeners are the
// charts on the page, so switching one switches every chart.
const listeners = new Set<() => void>()
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}
let memory: boolean | null = null
const snapshot = () => (memory ??= read())
function setAsTable(on: boolean) {
  memory = on
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    // The choice holds until the page is closed.
  }
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
// That choice, for a chart drawn elsewhere.
export function useChartsAsTable(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, snapshot, () => false), setAsTable]
}
// For tests: forget what was read, so the next chart reads the storage again.
export function resetChartChoice() {
  memory = null
}

export const W = 300
export const H = 64
const PAD = 5

type Pt = { x: number; y: number }

// Where each day sits across the period: by its date, not by its place in the list, so a day that is missing from the
// list leaves a gap instead of squeezing its neighbors together. The first listed day is the left edge and the last
// the right edge, whatever there is to draw in between. A list that holds no dates falls back to even steps.
export function placeDays(days: string[]): number[] {
  const t = days.map((d) => Date.parse(`${d}T00:00:00Z`))
  const even = t.some(Number.isNaN) || t.length < 2 || t[t.length - 1] <= t[0]
  if (even) return days.map((_, i) => (days.length > 1 ? (i / (days.length - 1)) * W : W / 2))
  const span = t[t.length - 1] - t[0]
  return t.map((v) => ((v - t[0]) / span) * W)
}

// The days with a value as stretches of points: contiguous days are one line and one area; a day without a value (null)
// breaks them, so a gap is never drawn as a zero. A flat series sits in the middle rather than on the floor.
export function segments(days: string[], values: (number | null)[]): { flat: boolean; segs: Pt[][] } {
  const known = values.filter((v): v is number => v !== null)
  if (known.length === 0) return { flat: false, segs: [] }
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  const flat = hi === lo
  const span = hi - lo || 1
  const xs = placeDays(days)
  const y = (v: number) => (flat ? H / 2 : H - PAD - ((v - lo) / span) * (H - 2 * PAD))
  const out: Pt[][] = []
  let cur: Pt[] = []
  values.forEach((v, i) => {
    if (v === null) {
      if (cur.length) out.push(cur)
      cur = []
    } else cur.push({ x: xs[i], y: y(v) })
  })
  if (cur.length) out.push(cur)
  return { flat, segs: out }
}

const num = (n: number) => String(Math.round(n * 100) / 100)

// The tiles of a card, side by side where the card has room for each to be at least 260 px wide (two from 34 rem of body,
// three from 52 rem), one under another where it has not; it is the card's own width that decides, not the page's. Each
// tile takes three rows of this grid (title, figures, drawing), so that in a row the three line up whatever the length of
// a title or a figure; the space under a tile is its own padding, taken back at the foot of the card.
export function TrendRow({ columns, children }: { columns: 2 | 3; children: ReactNode }) {
  return (
    <div
      className={`-mb-5 grid min-w-0 grid-cols-1 gap-x-6 gap-y-0 @min-[34rem]/body:grid-cols-2 [&>figure]:pb-5 ${
        columns === 3 ? '@min-[52rem]/body:grid-cols-3' : ''
      }`}
      data-slot="chart-row"
    >
      {children}
    </div>
  )
}

// One series over the period, as a tile: the title and the switch on one row; the latest value large, with the change
// over the period and the lowest and highest as small text beside it; and under that a drawing across the full width of
// the card, 64 px tall, in the info blue (the brand's color is for actions), as inline SVG with no chart library. The
// drawing is placed by date over the whole period, with a dotted baseline so that days before the first record read as
// "nothing yet" and not as a short chart. With fewer than two days of values there is no trend to draw: the value is
// shown with a note instead. The drawing has a text summary for a reader that cannot see it, and the switch turns it
// into a table of the same days.
export function TrendChart({
  title,
  days,
  values,
  format,
  slot,
}: {
  title: string
  days: string[]
  values: (number | null)[]
  format: (n: number) => string
  slot: string
}) {
  const asTable = useSyncExternalStore(subscribe, snapshot, () => false)
  const id = useId()
  const known = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null)
  const lo = known.length ? Math.min(...known.map((p) => p.v)) : null
  const hi = known.length ? Math.max(...known.map((p) => p.v)) : null
  const first = known[0]
  const last = known.at(-1)
  const enough = known.length >= 2
  const summary =
    first && last
      ? tch.summary(title, absoluteDay(days[first.i]), absoluteDay(days[last.i]), format(first.v), format(last.v))
      : tch.nothing(title)
  const { flat, segs } = segments(days, values)
  const delta = enough ? last!.v - first.v : 0
  const change = !enough
    ? null
    : delta === 0
      ? tch.unchanged
      : tch.change(`${delta > 0 ? '+' : '−'}${format(Math.abs(delta))}`)
  return (
    <figure
      data-slot="trend-chart"
      data-chart={slot}
      className="m-0 row-span-3 grid w-full min-w-0 grid-rows-subgrid gap-y-1.5"
    >
      <div className="flex min-w-0 items-center justify-between gap-x-3">
        <figcaption className="min-w-0 flex-1 truncate text-sm font-medium" title={title}>
          {title}
        </figcaption>
        <button
          type="button"
          aria-pressed={asTable}
          aria-controls={id}
          onClick={() => setAsTable(!asTable)}
          className="ml-auto inline-flex h-11 shrink-0 items-center rounded-md whitespace-nowrap px-2 text-xs text-muted-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8"
          data-slot="chart-switch"
        >
          {asTable ? tch.showChart : tch.showTable}
        </button>
      </div>
      {/* The two views change where they stand. (The span takes the tile's other two rows, as they did.) */}
      <Swap
        on={asTable ? 'table' : 'chart'}
        className="row-span-2 row-start-2 grid min-w-0 grid-rows-subgrid gap-y-1.5"
      >
        {!asTable && (
          <div
            className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
            data-slot="chart-figures"
          >
            <p className="m-0 flex min-w-0 items-baseline gap-2">
              <span className="sr-only">{tch.last}</span>
              <span className="text-xl leading-tight font-semibold break-words tabular-nums" data-slot="chart-latest">
                {last ? format(last.v) : tch.noValue}
              </span>
              {change && (
                <span className="text-xs text-muted-foreground tabular-nums" data-slot="chart-change">
                  {change}
                </span>
              )}
            </p>
            {enough && (
              <dl className="m-0 flex flex-wrap gap-x-3 text-xs text-muted-foreground" data-slot="chart-range">
                <div className="flex gap-1">
                  <dt>{tch.min}</dt>
                  <dd className="m-0 tabular-nums">{format(lo as number)}</dd>
                </div>
                <div className="flex gap-1">
                  <dt>{tch.max}</dt>
                  <dd className="m-0 tabular-nums">{format(hi as number)}</dd>
                </div>
              </dl>
            )}
          </div>
        )}
        <div id={id} className="row-start-3 min-w-0 self-end">
          {asTable ? (
            <div className="max-h-64 min-w-0 overflow-auto rounded-md border" data-slot="chart-table">
              <table className="w-full text-xs tabular-nums">
                <caption className="sr-only">{title}</caption>
                <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-2 py-1 font-medium">
                      {tch.day}
                    </th>
                    <th scope="col" className="px-2 py-1 text-right font-medium">
                      {tch.value}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d, i) => (
                    <tr key={d} className="border-t">
                      <th scope="row" className="px-2 py-1 text-left font-normal">
                        {absoluteDay(d)}
                      </th>
                      <td className="px-2 py-1 text-right">
                        {values[i] === null ? tch.noValue : format(values[i] as number)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : enough ? (
            <div className="text-info">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={summary}
                className="block h-16 w-full"
                data-slot="chart-svg"
              >
                <line
                  x1="0"
                  x2={W}
                  y1={H - 0.5}
                  y2={H - 0.5}
                  className="stroke-border"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                  vectorEffect="non-scaling-stroke"
                  data-slot="chart-baseline"
                />
                {segs.map((seg, i) =>
                  seg.length === 1 ? (
                    // A lone day is a round dot: a zero-length line with a round cap keeps its shape when the drawing
                    // is stretched.
                    <path
                      key={i}
                      d={`M${num(seg[0].x)},${num(seg[0].y)} h0`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      data-slot="chart-dot"
                    />
                  ) : (
                    <g key={i}>
                      {!flat && (
                        <path
                          d={`M${num(seg[0].x)},${H} ${seg.map((p) => `L${num(p.x)},${num(p.y)}`).join(' ')} L${num(seg.at(-1)!.x)},${H} Z`}
                          fill="currentColor"
                          opacity="0.12"
                        />
                      )}
                      <path
                        d={`M${seg.map((p) => `${num(p.x)},${num(p.y)}`).join(' L')}`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={flat ? 1.5 : 2}
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ),
                )}
              </svg>
            </div>
          ) : (
            <p className="m-0 text-xs text-muted-foreground" data-slot="chart-note">
              {tch.notEnough}
            </p>
          )}
        </div>
      </Swap>
    </figure>
  )
}
