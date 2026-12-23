import type { UsageDay, UsagePeriod } from '@/api/types'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { MARKS } from '@/components/stats/marks'
import { tov } from '@/i18n/usageOverview'

const words = tov.chart
const LIT: Record<UsagePeriod, number> = { today: 1, days7: 7, days30: 30 }
const count = (n: number) => n.toLocaleString()

const METRICS: ChartMetric<UsageDay>[] = [
  {
    id: 'people',
    label: words.people,
    name: words.peopleName,
    parts: [{ id: 'people', name: words.peopleName, value: (d) => d.people, ...MARKS.first }],
    format: count,
  },
  {
    id: 'devices',
    label: words.devices,
    name: words.devicesName,
    parts: [
      { id: 'apps', name: words.inApps, value: (d) => d.appDevices, ...MARKS.first },
      { id: 'browsers', name: words.inBrowsers, value: (d) => d.browserDevices, ...MARKS.second },
    ],
    format: count,
  },
]

const TABLE = {
  head: [words.peopleName, words.devicesName, words.appDevices, words.browserDevices],
  row: (d: UsageDay) => [d.people, d.devices, d.appDevices, d.browserDevices].map(count),
}

const figures = (d: UsageDay) => (
  <DayFigures
    day={d.day}
    parts={[
      { name: words.appDevices, value: count(d.appDevices), mark: MARKS.first },
      { name: words.browserDevices, value: count(d.browserDevices), mark: MARKS.second },
    ]}
    totals={[
      { name: words.peopleName, value: count(d.people) },
      { name: words.devicesName, value: count(d.devices) },
    ]}
  />
)

export function UsageChart({
  series,
  period,
  className,
}: {
  series: UsageDay[]
  period: UsagePeriod
  className?: string
}) {
  return (
    <DayChart
      slot="usage-chart"
      series={series}
      lit={LIT[period]}
      metrics={METRICS}
      words={words}
      table={TABLE}
      figures={figures}
      className={className}
    />
  )
}
