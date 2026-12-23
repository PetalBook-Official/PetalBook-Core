import type { TrafficDay, TrafficPeriod } from '@/api/types'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { MARKS } from '@/components/stats/marks'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'

const words = tp.traffic

const LIT: Record<TrafficPeriod, number> = { today: 1, days7: 7, days30: 30 }

// What is left of everything sent once pictures and downloads are taken from it, never below nothing.
const otherOf = (d: TrafficDay) => Math.max(0, d.sent - d.pictures - d.downloads)

const PARTS: ChartMetric<TrafficDay>['parts'] = [
  { id: 'pictures', name: words.pictures, value: (d) => d.pictures, ...MARKS.first },
  { id: 'downloads', name: words.downloads, value: (d) => d.downloads, ...MARKS.second },
  { id: 'other', name: words.other, value: otherOf, ...MARKS.third },
]

const count = (n: number) => n.toLocaleString()

// What was sent, stacked by its parts, or how often pages were opened (never both on one axis).
const METRICS: ChartMetric<TrafficDay>[] = [
  { id: 'data', label: words.chart.data, name: words.sent, parts: PARTS, format: formatBytes, bytes: true },
  {
    id: 'views',
    label: words.chart.views,
    name: words.views,
    parts: [{ id: 'views', name: words.views, value: (d) => d.views, ...MARKS.first }],
    format: count,
  },
]

const TABLE = {
  head: [words.sent, words.pictures, words.downloads, words.other, words.views],
  row: (d: TrafficDay) => [...[d.sent, d.pictures, d.downloads, otherOf(d)].map(formatBytes), count(d.views)],
}

const figures = (d: TrafficDay) => (
  <DayFigures
    day={d.day}
    parts={PARTS.map((p) => ({ name: p.name, value: formatBytes(p.value(d)), mark: p }))}
    totals={[
      { name: words.sent, value: formatBytes(d.sent) },
      { name: words.views, value: count(d.views) },
    ]}
  />
)

export function TrafficChart({
  series,
  period,
  className,
}: {
  series: TrafficDay[]
  period: TrafficPeriod
  className?: string
}) {
  return (
    <DayChart
      slot="traffic-chart"
      series={series}
      lit={LIT[period]}
      metrics={METRICS}
      words={words.chart}
      table={TABLE}
      figures={figures}
      className={className}
    />
  )
}
