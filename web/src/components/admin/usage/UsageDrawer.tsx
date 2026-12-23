import { AppWindow, CircleQuestionMark, Globe, MonitorSmartphone, Users } from 'lucide-react'
import type { UsagePeriod, UsageVersion } from '@/api/types'
import { absoluteDay } from '@/components/admin/home/format'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { MARKS } from '@/components/stats/marks'
import { StatTiles } from '@/components/stats/StatTiles'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { tov } from '@/i18n/usageOverview'
import { changeWordsOf, entryName, isApp, isBrowser, versionName, type Entry } from './words'

const LIT: Record<UsagePeriod, number> = { today: 1, days7: 7, days30: 30 }

interface Day {
  day: string
  people: number
}

const METRICS: ChartMetric<Day>[] = [
  {
    id: 'people',
    label: tov.chart.people,
    name: tov.chart.peopleName,
    parts: [{ id: 'people', name: tov.chart.peopleName, value: (d) => d.people, ...MARKS.first }],
    format: (n) => n.toLocaleString(),
  },
]

function Body({
  entry,
  versions,
  dates,
  period,
}: {
  entry: Entry
  versions: UsageVersion[]
  dates: string[]
  period: UsagePeriod
}) {
  const series = entry.days.map((people, i) => ({ day: dates[i], people }))
  return (
    <div className="@container/stats space-y-4 px-4 pb-6">
      <StatTiles
        slot="usage-drawer-tile"
        tiles={(['people', 'devices'] as const).map((metric) => ({
          metric,
          label: tov.tiles[metric],
          Icon: metric === 'people' ? Users : MonitorSmartphone,
          value: entry.now[metric].toLocaleString(),
          compare: entry.before
            ? {
                now: entry.now[metric],
                before: entry.before[metric],
                underOne: tov.underOne,
                words: changeWordsOf(period),
              }
            : undefined,
        }))}
      />
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {isApp(entry) ? (
          <AppWindow aria-hidden="true" className="size-3.5 shrink-0" />
        ) : isBrowser(entry) ? (
          <Globe aria-hidden="true" className="size-3.5 shrink-0" />
        ) : (
          <CircleQuestionMark aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        {tov.firstSeen} {absoluteDay(entry.firstSeen)}
      </p>
      <DayChart
        slot="usage-drawer-chart"
        series={series}
        lit={LIT[period]}
        metrics={METRICS}
        words={tov.chart}
        table={{ head: [tov.chart.peopleName], row: (d) => [d.people.toLocaleString()] }}
        figures={(d) => (
          <DayFigures day={d.day} parts={[{ name: tov.chart.peopleName, value: d.people.toLocaleString() }]} />
        )}
      />
      {versions.length > 0 && (
        <section aria-label={tov.drawer.versions}>
          <h3 className="mb-1 text-sm font-medium">{tov.drawer.versions}</h3>
          <ul className="divide-y divide-border/60 rounded-lg border">
            {versions.map((v) => (
              <li key={v.version} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="max-w-full min-w-0 truncate" title={versionName(v.version)}>
                    {versionName(v.version)}
                  </span>
                  {v.state && <Badge variant="outline">{tov.states[v.state]}</Badge>}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {tov.people} {v.now.people.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// One platform or version: its figures, its days and, for a platform, its versions. `entry` is undefined while the
// counts are read, null when they have nothing of that name.
export function UsageDrawer({
  open,
  entry,
  versions,
  dates,
  period,
  onClose,
}: {
  open: boolean
  entry: Entry | null | undefined
  versions: UsageVersion[]
  dates: string[]
  period: UsagePeriod
  onClose: () => void
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        data-slot="usage-drawer"
        className="gap-2 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="pr-12">
          <SheetTitle className="min-w-0 truncate" title={entry ? entryName(entry) : undefined}>
            {entry ? entryName(entry) : tov.drawer.title}
          </SheetTitle>
          <SheetDescription className="sr-only">{tov.drawer.title}</SheetDescription>
        </SheetHeader>
        {entry ? (
          <Body entry={entry} versions={versions} dates={dates} period={period} />
        ) : entry === null ? (
          <p className="px-4 text-sm text-muted-foreground">{tov.drawer.notFound}</p>
        ) : (
          <div className="space-y-3 px-4" aria-busy="true">
            <Skeleton className="h-28" />
            <Skeleton className="h-56" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
