import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { useSession } from '@/api/hooks'
import type { Dashboard, DashboardSeries } from '@/api/types'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { MARKS } from '@/components/stats/marks'
import { tc } from '@/i18n/console'
import { tov } from '@/i18n/usageOverview'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { can } from '@/lib/access'
import { useAdminPaths } from '../TenantScope'
import { cardLinkClass } from './HomeCard'
import { meterName, plain } from './marks'

const td = tc.dashboard.trends
const tn = tc.dashboard.numbers

interface Day {
  day: string
  // null: nothing is known of that day, which is not 0.
  values: Record<string, number | null>
}

// Each day of the last 30, one series at a time: the only place that has the days. The tiles above say where each
// series stands now and how far it moved. Under it, by their names, the pages of statistics: who uses the site, and what the
// public sites send.
export function Trends({ data }: { data: Dashboard }) {
  const { path } = useAdminPaths()
  const me = useSession().data?.user
  const { capacity: c, activity: a } = data
  const more = [
    ...(data.scope === 'site' && can(me, 'site.status.read')
      ? [{ to: path('statistics', 'usage'), label: tc.tabs.statistics.usage }]
      : []),
    ...(can(me, 'tenant.spaces.read')
      ? [{ to: path('statistics', 'traffic'), label: tc.tabs.statistics.traffic }]
      : []),
  ]
  const series: { id: string; name: string; days: string[]; values: DashboardSeries; bytes?: boolean }[] = [
    ...(a
      ? [
          { id: 'activePeople', name: tn.active, days: a.days, values: a.activePeople },
          { id: 'edits', name: tn.edits, days: a.days, values: a.edits },
        ]
      : []),
    ...(c?.series
      ? [
          { id: 'people', name: meterName('people'), days: c.series.days, values: c.series.people },
          { id: 'spaces', name: meterName('spaces'), days: c.series.days, values: c.series.spaces },
          { id: 'bytes', name: meterName('bytes'), days: c.series.days, values: c.series.bytes, bytes: true },
        ]
      : []),
  ]
  if (series.length === 0) return null
  const dates = [...new Set(series.flatMap((s) => s.days))].sort()
  const days: Day[] = dates.map((day) => ({
    day,
    values: Object.fromEntries(series.map((s) => [s.id, s.values[s.days.indexOf(day)] ?? null])),
  }))
  const format = (s: (typeof series)[number]) => (s.bytes ? formatBytes : plain)
  const cell = (s: (typeof series)[number], d: Day) => {
    const v = d.values[s.id]
    return v === null ? tc.dashboard.chart.noValue : format(s)(v)
  }
  const metrics: ChartMetric<Day>[] = series.map((s) => ({
    id: s.id,
    label: s.name,
    name: s.name,
    parts: [{ id: s.id, name: s.name, ...MARKS.first, value: (d) => d.values[s.id] ?? 0 }],
    format: format(s),
    bytes: s.bytes,
  }))
  return (
    <DayChart
      slot="home-trends"
      series={days}
      lit={days.length}
      metrics={metrics}
      missing={{ is: (d, metric) => d.values[metric] === null, label: tc.dashboard.chart.noValue, quiet: true }}
      words={{
        ...tov.chart,
        title: td.title,
        utc: c?.measuredAt ? `${td.utc} · ${td.measured(absoluteTime(c.measuredAt))}` : td.utc,
      }}
      table={{ head: series.map((s) => s.name), row: (d) => series.map((s) => cell(s, d)) }}
      figures={(d) => <DayFigures day={d.day} parts={series.map((s) => ({ name: s.name, value: cell(s, d) }))} />}
      footer={
        more.length > 0 && (
          <nav aria-label={td.more} className="-mx-2 mt-2 -mb-2 flex flex-wrap gap-x-2" data-slot="statistics-links">
            {more.map((l) => (
              <Link key={l.to} to={l.to} className={cardLinkClass}>
                {l.label}
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            ))}
          </nav>
        )
      }
    />
  )
}
