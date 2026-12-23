import type { UsageDay, UsagePeriod } from '@/api/types'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { MARKS } from '@/components/stats/marks'
import { tov } from '@/i18n/usageOverview'

const words = tov.chart
const LIT: Record<UsagePeriod, number> = { today: 1, days7: 7, days30: 30 }
const count = (n: number) => n.toLocaleString()

// Those the server could not tell for an app or a browser.
const unknownOf = (d: UsageDay) => Math.max(0, d.devices - d.appDevices - d.browserDevices)

// The parts, the table and a day's figures; the unknown ones only where there are any.
function chartOf(unknown: boolean) {
  const metrics: ChartMetric<UsageDay>[] = [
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
        ...(unknown ? [{ id: 'unknown', name: words.inUnknown, value: unknownOf, ...MARKS.third }] : []),
      ],
      format: count,
    },
  ]
  const table = {
    head: [
      words.peopleName,
      words.devicesName,
      words.appDevices,
      words.browserDevices,
      ...(unknown ? [words.unknownDevices] : []),
    ],
    row: (d: UsageDay) =>
      [d.people, d.devices, d.appDevices, d.browserDevices, ...(unknown ? [unknownOf(d)] : [])].map(count),
  }
  const figures = (d: UsageDay) => (
    <DayFigures
      day={d.day}
      parts={[
        { name: words.appDevices, value: count(d.appDevices), mark: MARKS.first },
        { name: words.browserDevices, value: count(d.browserDevices), mark: MARKS.second },
        ...(unknown ? [{ name: words.unknownDevices, value: count(unknownOf(d)), mark: MARKS.third }] : []),
      ]}
      totals={[
        { name: words.peopleName, value: count(d.people) },
        { name: words.devicesName, value: count(d.devices) },
      ]}
    />
  )
  return { metrics, table, figures }
}

export function UsageChart({
  series,
  period,
  className,
}: {
  series: UsageDay[]
  period: UsagePeriod
  className?: string
}) {
  const { metrics, table, figures } = chartOf(series.some((d) => unknownOf(d) > 0))
  return (
    <DayChart
      slot="usage-chart"
      series={series}
      lit={LIT[period]}
      metrics={metrics}
      words={words}
      table={table}
      figures={figures}
      className={className}
    />
  )
}
