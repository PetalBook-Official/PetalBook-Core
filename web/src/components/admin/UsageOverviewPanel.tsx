import { useState } from 'react'
import { AppWindow, ChartColumn, Globe, MonitorSmartphone, PanelRight, Users } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useUsageClients } from '@/api/admin'
import type { UsageOverview, UsagePeriod } from '@/api/types'
import { ChangeCell } from '@/components/stats/ChangeCell'
import { saveFile } from '@/components/stats/csv'
import { ListTools } from '@/components/stats/ListTools'
import { PeriodSwitch } from '@/components/stats/PeriodSwitch'
import { ReadFailed } from '@/components/stats/ReadFailed'
import { RefreshFailed } from '@/components/stats/RefreshFailed'
import { Sparkline } from '@/components/stats/Sparkline'
import { StatTiles, StatTilesSkeleton } from '@/components/stats/StatTiles'
import { useDrawerParam } from '@/components/stats/useDrawerParam'
import { useKeptAnswer } from '@/components/stats/useKeptAnswer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column, type DataTableSort } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Arrive, Swap } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { lang, t } from '@/i18n'
import { tov } from '@/i18n/usageOverview'
import { useTablePrefs } from '@/lib/tablePrefs'
import { adminPath } from '@/lib/urls'
import { usePhone } from '@/lib/usePhone'
import { PANEL } from './Panel'
import { RowActionsMenu } from './RowActionsMenu'
import { groupOfKey } from './settings/categories'
import { usageCsv } from './usage/csv'
import { UsageChart } from './usage/UsageChart'
import { UsageDrawer } from './usage/UsageDrawer'
import { VersionSpread } from './usage/VersionSpread'
import { changeWordsOf, entryId, entryName, isApp, isBrowser, isVersion, sparkSummary, type Entry } from './usage/words'

type Counted = Extract<UsageOverview, { enabled: true }>
type View = 'clients' | 'versions'

const clock = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' })

const TILES = [
  { metric: 'people', Icon: Users },
  { metric: 'devices', Icon: MonitorSmartphone },
  { metric: 'appPeople', Icon: AppWindow },
  { metric: 'browserPeople', Icon: Globe },
] as const

function Summary({ data }: { data: Counted }) {
  const { total, period } = data
  return (
    <>
      <StatTiles
        slot="usage-tile"
        tiles={TILES.map(({ metric, Icon }) => ({
          metric,
          label: tov.tiles[metric],
          Icon,
          value: total.now[metric].toLocaleString(),
          compare: total.before
            ? {
                now: total.now[metric],
                before: total.before[metric],
                underOne: tov.underOne,
                words: changeWordsOf(period),
              }
            : undefined,
        }))}
      />
      <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {data.since && <span>{tov.since(data.since)}</span>}
        {period === 'today' && <span>{tov.todayNote}</span>}
      </p>
    </>
  )
}

function Notice({ title, help, children }: { title: string; help: string; children?: React.ReactNode }) {
  return (
    <div className={`${PANEL} flex flex-col items-center gap-2 px-4 py-12 text-center`} data-slot="usage-notice">
      <ChartColumn aria-hidden="true" className="size-6 text-muted-foreground" />
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{help}</p>
      {children}
    </div>
  )
}

// Who uses the site, in numbers (docs/api.md, "Usage overview"): people and devices, by platform and app version. The
// list is whole, so it is searched, filtered and sorted here.
export function UsageOverviewPanel() {
  const [period, setPeriod] = useState<UsagePeriod>('today')
  const query = useUsageClients(period)
  const { data, readAt: keptAt, stale, failed, dimmed } = useKeptAnswer(query)
  const retry = () => void query.refetch()
  // The page on show is in the address, so that a link opens it.
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const page = params.get('view') === 'spread' ? 'spread' : 'overview'
  const setPage = (next: string) =>
    setParams(
      (prev) => {
        const to = new URLSearchParams(prev)
        if (next === 'overview') to.delete('view')
        else to.set('view', next)
        return to
      },
      { replace: true, state: location.state },
    )

  if (data?.enabled === false)
    return (
      <Notice title={tov.off.title} help={tov.off.help}>
        <Button
          variant="outline"
          className="mt-2"
          nativeButton={false}
          render={<Link to={`${adminPath('settings', groupOfKey('usage.overview'))}?category=usage`} />}
        >
          {tov.off.link}
        </Button>
      </Notice>
    )
  const overview =
    data && data.since === null ? (
      <Notice title={tov.empty.title} help={tov.empty.help} />
    ) : (
      <div className="flex min-w-0 flex-col gap-4">
        <PeriodSwitch label={tov.period} names={tov.periods} value={period} onChange={setPeriod} />
        {!data && query.isError ? (
          <ReadFailed slot="usage-error" message={t.fmt.labeled(tov.loadFailed, query.error.message)} onRetry={retry} />
        ) : (
          <>
            <RefreshFailed
              message={data && failed ? t.fmt.labeled(tov.refreshFailed, failed) : ''}
              fetching={query.isFetching}
              attempt={query.errorUpdateCount}
              onRetry={retry}
            />
            <div aria-busy={(stale && query.isFetching) || undefined} className={dimmed}>
              <Arrive waiting={!data && <StatTilesSkeleton slot="usage-skeleton" />}>
                {data && <Summary data={data} />}
              </Arrive>
            </div>
            <Arrive waiting={!data && <Skeleton className="h-72" />}>
              {data && <UsageChart series={data.series} period={data.period} className={dimmed} />}
            </Arrive>
            <Clients
              data={data}
              period={period}
              stale={stale}
              fetching={query.isFetching}
              readAt={keptAt === undefined ? '' : tov.readAt(clock.format(keptAt))}
              onRefresh={retry}
            />
          </>
        )}
      </div>
    )

  return (
    <div className="@container/stats flex min-w-0 flex-col gap-4">
      <Segmented
        label={tov.page}
        value={page}
        onChange={setPage}
        options={(['overview', 'spread'] as const).map((v) => ({ value: v, label: tov.pages[v] }))}
        className="w-full sm:w-64"
      />
      <Swap on={page}>{page === 'spread' ? <VersionSpread /> : overview}</Swap>
    </div>
  )
}

const SORTS: Record<string, (a: Entry, b: Entry) => number> = {
  name: (a, b) => entryName(a).localeCompare(entryName(b), lang, { numeric: true }),
  people: (a, b) => a.now.people - b.now.people,
  devices: (a, b) => a.now.devices - b.now.devices,
}

function Clients({
  data,
  period,
  stale,
  fetching,
  readAt,
  onRefresh,
}: {
  data: Counted | undefined
  period: UsagePeriod
  stale: boolean
  fetching: boolean
  readAt: string
  onRefresh: () => void
}) {
  const [view, setView] = useState<View>('clients')
  const [text, setText] = useState('')
  const [kind, setKind] = useState<'' | 'app' | 'browser'>('')
  const [state, setState] = useState<'' | 'new' | 'leaving'>('')
  const [sort, setSort] = useState<DataTableSort>({ key: 'people', order: 'desc' })
  const prefs = useTablePrefs('admin-usage')
  const phone = usePhone()
  const { open, show, close } = useDrawerParam('client', 'd.')

  const all: Entry[] = (view === 'clients' ? data?.clients : data?.versions) ?? []
  const q = text.trim().toLowerCase()
  const rows = all
    .filter((e) => !q || entryName(e).toLowerCase().includes(q))
    // Every version is an app's: the kind narrows the platforms only, the state the versions only.
    .filter((e) => view === 'versions' || !kind || (kind === 'app' ? isApp(e) : isBrowser(e)))
    .filter((e) => !isVersion(e) || !state || e.state === state)
    .sort((a, b) => (SORTS[sort.key] ?? SORTS.people)(a, b) * (sort.order === 'asc' ? 1 : -1))
  const narrowed = q !== '' || (view === 'clients' ? kind !== '' : state !== '')
  const dates = data?.series.map((d) => d.day) ?? []
  const shownPeriod = data?.period ?? period

  // The drawer's entry, a platform or "platform@version"; what it showed stays while it closes.
  const [last, setLast] = useState(open)
  if (open && open !== last) setLast(open)
  const opened = last
    ? data
      ? ([...data.clients, ...data.versions].find((e) => entryId(e) === last) ?? null)
      : undefined
    : undefined

  const marks = (e: Entry) =>
    isVersion(e) &&
    e.state && (
      <Badge variant="outline" title={tov.stateHelp[e.state]}>
        {tov.states[e.state]}
      </Badge>
    )
  const change = (e: Entry) =>
    e.before && (
      <ChangeCell
        now={e.now.people}
        before={e.before.people}
        underOne={tov.underOne}
        words={changeWordsOf(shownPeriod)}
      />
    )
  const spark = (e: Entry) => <Sparkline days={e.days} summary={sparkSummary(dates)} />
  const actions = (e: Entry) => (
    <RowActionsMenu
      label={tov.actions(entryName(e))}
      actions={[{ label: tov.details, icon: <PanelRight />, onSelect: () => show(entryId(e)) }]}
    />
  )
  const number = (id: 'people' | 'devices'): Column<Entry> => ({
    id,
    header: tov[id],
    sortKey: id,
    align: 'right',
    min: 96,
    priority: id === 'people' ? 1 : 2,
    cell: (e) => <span className="tabular-nums">{e.now[id].toLocaleString()}</span>,
  })
  const columns: Column<Entry>[] = [
    {
      id: 'name',
      header: tov.name,
      required: true,
      flex: true,
      min: 224,
      narrowMin: 160,
      sortKey: 'name',
      cell: (e) => (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            title={entryName(e)}
            onClick={() => show(entryId(e))}
            className="relative max-w-full min-w-0 touch-hit-y truncate rounded-sm text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {entryName(e)}
          </button>
          {marks(e)}
        </div>
      ),
    },
    number('people'),
    number('devices'),
    { id: 'change', header: tov.change, align: 'right', min: 112, maxAutoWidth: 112, priority: 3, cell: change },
    {
      id: 'firstSeen',
      header: tov.firstSeen,
      min: 104,
      priority: 5,
      cell: (e) => <span className="tabular-nums">{e.firstSeen}</span>,
    },
    { id: 'spark', header: tov.spark, min: 104, priority: 4, cell: spark },
  ]
  const readAtText = readAt && <span className="text-xs text-muted-foreground tabular-nums">{readAt}</span>

  return (
    <section aria-label={tov.list} className="flex min-w-0 flex-col gap-2">
      <Segmented
        label={tov.view}
        value={view}
        onChange={(v) => setView(v as View)}
        options={(['clients', 'versions'] as const).map((v) => ({ value: v, label: tov.views[v] }))}
        className="w-full sm:w-64"
      />
      <DataTable
        toolbar={
          <div className="space-y-2">
            <ListToolbar
              search={{ value: text, onChange: setText, label: tov.search, placeholder: tov.searchPlaceholder }}
              trailing={
                <ListTools
                  phone={phone}
                  exportLabel={tov.export}
                  exportDisabled={rows.length === 0}
                  onExport={() => saveFile(`petalbook-${view}-${data!.day}.csv`, usageCsv(rows, data!.series, view))}
                  readAt={readAtText}
                  refreshLabel={tov.refresh}
                  refreshing={fetching}
                  onRefresh={onRefresh}
                />
              }
              help={
                <>
                  <p>{tov.help}</p>
                  <p className="mt-2">{tov.helpWho}</p>
                  <p className="mt-2">{tov.helpKept}</p>
                </>
              }
            >
              {view === 'clients' ? (
                <FilterChip
                  name="kind"
                  label={tov.kind}
                  value={kind}
                  allLabel={tov.kinds.all}
                  options={(['app', 'browser'] as const).map((v) => ({ value: v, label: tov.kinds[v] }))}
                  onChange={(v) => setKind(v as typeof kind)}
                />
              ) : (
                <FilterChip
                  name="state"
                  label={tov.state}
                  value={state}
                  allLabel={tov.states.all}
                  options={(['new', 'leaving'] as const).map((v) => ({ value: v, label: tov.states[v] }))}
                  onChange={(v) => setState(v as typeof state)}
                />
              )}
            </ListToolbar>
            {data && (
              <p
                data-slot="usage-count"
                className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground tabular-nums"
              >
                <span>{tov.count(rows.length)}</span>
                {phone && readAtText}
              </p>
            )}
          </div>
        }
        card={{
          onOpen: (e) => show(entryId(e)),
          render: (e) => (
            <div className="min-w-0 flex-1 space-y-1 py-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="max-w-full min-w-0 truncate font-medium" title={entryName(e)}>
                  {entryName(e)}
                </span>
                {marks(e)}
              </div>
              <p className="text-sm tabular-nums">
                <span className="text-muted-foreground">{tov.people} </span>
                {e.now.people.toLocaleString()}
                <span className="text-muted-foreground"> · {tov.devices} </span>
                {e.now.devices.toLocaleString()}
              </p>
              {spark(e)}
            </div>
          ),
          actions,
        }}
        prefs={prefs}
        sort={sort}
        onSort={(next) =>
          setSort(next.key === sort.key ? next : { key: next.key, order: next.key === 'name' ? 'asc' : 'desc' })
        }
        columns={columns}
        rows={rows}
        rowId={entryId}
        rowLabel={entryName}
        loading={!data}
        fetching={stale && fetching}
        stale={stale}
        empty={
          narrowed ? (
            <div>
              <p>{tov.noMatch}</p>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                onClick={() => {
                  setText('')
                  setKind('')
                  setState('')
                }}
              >
                {tov.clear}
              </Button>
            </div>
          ) : view === 'versions' ? (
            tov.noVersions
          ) : (
            tov.noRows
          )
        }
        actions={actions}
      />
      {/* Mounted before it is asked for, so that it slides in. */}
      <UsageDrawer open={open !== ''} entry={opened} dates={dates} period={shownPeriod} onClose={close} />
    </section>
  )
}
