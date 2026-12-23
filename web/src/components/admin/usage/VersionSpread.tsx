import { useEffect, useState } from 'react'
import { ChartColumn } from 'lucide-react'
import { useUsageVersions } from '@/api/admin'
import { absoluteDay } from '@/components/admin/home/format'
import { PANEL } from '@/components/admin/Panel'
import { saveFile } from '@/components/stats/csv'
import { DayChart, type ChartMetric } from '@/components/stats/DayChart'
import { DayFigures } from '@/components/stats/DayFigures'
import { ReadFailed } from '@/components/stats/ReadFailed'
import { RefreshFailed } from '@/components/stats/RefreshFailed'
import { shareOf } from '@/components/stats/share'
import { useKeptAnswer } from '@/components/stats/useKeptAnswer'
import { Arrive, Swap } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tov } from '@/i18n/usageOverview'
import { spreadCsv } from './csv'
import { OUTSIDE, rangeOf, REST, spreadOf, UNKNOWN, type Spread, type SpreadDay } from './spread'
import { SpreadFilters } from './SpreadFilters'
import { SpreadRing } from './SpreadRing'
import { useSpreadParams } from './useSpreadParams'
import { versionName } from './words'

const words = tov.spread
const LAST: Partial<Record<string, number>> = { today: 1, days7: 7 }

// What the filters stand on while nothing could be read: no versions, and no first day that is kept (`since` "", which
// holds no typed day back).
function unreadSpread(choice: ReturnType<typeof useSpreadParams>): Spread {
  const today = new Date().toISOString().slice(0, 10)
  const month = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
  const client = choice.platform
  return {
    enabled: true,
    client,
    today,
    from: choice.from || month,
    to: choice.to || today,
    since: '',
    clients: client ? [{ client, people: 0, devices: 0 }] : [],
    versions: [],
    days: [],
  }
}

const note = (text: string) => <p className={`${PANEL} px-4 py-8 text-center text-sm text-muted-foreground`}>{text}</p>

// The page's own shape while the first answer is read: the filters, the ring with its list, the days.
function SpreadSkeleton() {
  return (
    <div data-slot="usage-spread-skeleton" className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-8 w-20" />
      </div>
      <Skeleton className="h-72" />
      <Skeleton className="h-56" />
    </div>
  )
}

// Who was on which version of one app platform: the filters, what falls in the range, the ring with its list and the
// days. `client` fixes the platform; `prefix` keeps the names of its filters in the address apart from another one's.
export function VersionSpread({ client, prefix = '', still }: { client?: string; prefix?: string; still?: boolean }) {
  const choice = useSpreadParams(prefix, still)
  const query = useUsageVersions({
    client: client ?? (choice.platform || undefined),
    from: choice.from || undefined,
    to: choice.to || undefined,
  })
  const { data: answer, stale, failed, dimmed } = useKeptAnswer(query)
  const data = answer?.enabled ? answer : undefined

  // An address that named something that does not exist is put right, and the page says so until a filter is chosen.
  const [corrected, setCorrected] = useState(false)
  const wrong = data && !stale && !still ? choice.corrections(data, client !== undefined) : {}
  const isWrong = Object.keys(wrong).length > 0
  if (isWrong && !corrected) setCorrected(true)
  useEffect(() => {
    if (isWrong) choice.set(wrong as Record<string, string>)
  })
  const chosen = {
    ...choice,
    set: (next: Record<string, string>) => {
      setCorrected(false)
      choice.set(next)
    },
  }

  if (!answer && query.isError) {
    // The filters stay, so that something else can be asked for. Without an answer they know only what the address says.
    const unread = unreadSpread(choice)
    return (
      <div data-slot="usage-spread" className="flex min-w-0 flex-col gap-4">
        <SpreadFilters data={unread} range={choice.versions} choice={chosen} platformChoice={client === undefined} />
        <ReadFailed
          slot="usage-spread-error"
          message={t.fmt.labeled(words.loadFailed, query.error.message)}
          onRetry={() => void query.refetch()}
        />
      </div>
    )
  }
  return (
    <div data-slot="usage-spread" aria-busy={(stale && query.isFetching) || undefined} className="min-w-0">
      <Arrive waiting={!answer && <SpreadSkeleton />}>
        {data && (
          <div className="flex min-w-0 flex-col gap-4">
            <RefreshFailed
              message={failed ? t.fmt.labeled(tov.refreshFailed, failed) : ''}
              fetching={query.isFetching}
              attempt={query.errorUpdateCount}
              onRetry={() => void query.refetch()}
            />
            <Content data={data} choice={chosen} fixed={client !== undefined} corrected={corrected} dimmed={dimmed} />
          </div>
        )}
      </Arrive>
    </div>
  )
}

function Content({
  data,
  choice,
  fixed,
  corrected,
  dimmed,
}: {
  data: Spread
  choice: ReturnType<typeof useSpreadParams>
  fixed: boolean
  corrected: boolean
  dimmed: string
}) {
  if (!fixed && !data.client)
    return (
      <div data-slot="usage-spread-none" className={`${PANEL} flex flex-col items-center gap-2 px-4 py-12 text-center`}>
        <ChartColumn aria-hidden="true" className="size-6 text-muted-foreground" />
        <h2 className="text-sm font-medium">{words.none}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{words.noneHelp}</p>
      </div>
    )
  if (fixed && data.versions.length === 0)
    return (
      <p data-slot="usage-spread-none" className="text-sm text-muted-foreground">
        {words.noPlatform}
      </p>
    )

  const { count } = choice
  const range = rangeOf(data, choice.versions)
  // The shorter ranges are the end of the answer for the last 30 days.
  const last = LAST[choice.range]
  const spread = spreadOf(data, last ? data.days.slice(-last) : data.days, range, count)
  const { parts, days, state, figures, rows, ranged } = spread

  const name = (id: string) =>
    id === REST ? words.others : id === OUTSIDE ? words.outside : id === UNKNOWN ? words.unknown : versionName(id)
  const figure = count === 'people' ? words.ofPeople : words.ofDevices

  // With one end chosen, "from it on" comes before "older than it"; with both, inside before outside.
  const cards = figures
    ? range.since && range.before
      ? [
          ['inside', words.inside, figures.within],
          ['outside', words.outside, figures.outside],
        ]
      : range.since
        ? [
            ['inside', words.onwards(range.since), figures.within],
            ['outside', words.older(range.since), figures.outside],
          ]
        : [
            ['outside', words.onwards(range.before), figures.outside],
            ['inside', words.older(range.before), figures.within],
          ]
    : []
  if (figures && figures.unknown > 0) cards.push(['unknown', words.unknown, figures.unknown])

  const missed = days.filter((d) => !d.counted).length
  const metric: ChartMetric<SpreadDay> = {
    id: count,
    label: words[count],
    name: words[count],
    share: true,
    parts: parts.map((p) => ({ color: p.mark.color, id: p.id, name: name(p.id), value: (d) => d.values[p.id] ?? 0 })),
    format: (n) => `${n}%`,
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SpreadFilters data={data} range={range} choice={choice} platformChoice={!fixed} />
      {corrected && (
        <p data-slot="usage-spread-corrected" role="status" className="pb-fade text-xs text-muted-foreground">
          {words.corrected}
        </p>
      )}
      <Swap on={data.client}>
        <div className={`flex min-w-0 flex-col gap-4 ${dimmed}`}>
          {!state ? (
            note(words.noCount)
          ) : (
            <>
              {state.total === 0 ? (
                note(words.nobody(absoluteDay(state.day)))
              ) : (
                <>
                  {figures && (
                    <dl
                      data-slot="usage-spread-figures"
                      aria-label={words.figures}
                      className="pb-fade grid gap-2 @2xl/stats:grid-flow-col @2xl/stats:auto-cols-fr @2xl/stats:gap-3"
                    >
                      {cards.map(([id, label, n]) => (
                        <div
                          key={id}
                          data-figure={id}
                          className={`${PANEL} flex items-center justify-between gap-3 px-4 py-3 @2xl/stats:block`}
                        >
                          <dt className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{label}</dt>
                          <dd className="flex shrink-0 items-baseline gap-2 tabular-nums @2xl/stats:mt-1">
                            <span className="text-xl leading-tight font-semibold">{figure(Number(n))}</span>
                            <span className="text-sm text-muted-foreground">
                              {shareOf(Number(n), figures.everybody)}
                            </span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <SpreadRing
                    slices={parts
                      .map((p) => ({ ...p, name: name(p.id), value: state.values[p.id] ?? 0 }))
                      .filter((p) => p.value > 0)}
                    rows={rows}
                    ranged={ranged}
                    total={state.total}
                    head={words[count]}
                    asOf={words.asOf(absoluteDay(state.day))}
                    figure={figure}
                    onExport={(shown) =>
                      saveFile(
                        `petalbook-version-distribution-${data.client}-${state.day}.csv`,
                        spreadCsv(shown, { client: data.client, day: state.day, total: state.total, count, ranged }),
                      )
                    }
                  />
                </>
              )}
              {/* One day says no more than the ring does. */}
              {days.length > 1 && (
                <DayChart
                  slot="usage-spread-chart"
                  series={days}
                  lit={days.length}
                  metrics={[metric]}
                  missing={{ is: (d) => !d.counted, label: words.notCounted }}
                  words={{
                    title: words.chart,
                    utc: missed ? `${words.utc} · ${words.missed(missed)}` : words.utc,
                    metric: words.count,
                    day: tov.chart.day,
                    keys: tov.chart.keys,
                    summary: () => words.chart,
                    nothing: () => words.noneInRange,
                  }}
                  table={{
                    head: parts.map((p) => name(p.id)),
                    row: (d) =>
                      parts.map((p, i) =>
                        d.counted ? shareOf(d.values[p.id] ?? 0, d.total) : i === 0 ? words.notCounted : '—',
                      ),
                  }}
                  figures={(d) => (
                    <DayFigures
                      day={d.day}
                      parts={
                        d.counted
                          ? parts.map((p) => ({
                              name: name(p.id),
                              value: shareOf(d.values[p.id] ?? 0, d.total),
                              mark: { color: p.mark.color },
                            }))
                          : [{ name: words.notCounted, value: '' }]
                      }
                      totals={d.counted ? [{ name: words[count], value: figure(d.total) }] : undefined}
                    />
                  )}
                />
              )}
            </>
          )}
        </div>
      </Swap>
    </div>
  )
}
