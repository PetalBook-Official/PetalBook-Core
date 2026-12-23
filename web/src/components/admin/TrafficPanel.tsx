import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Download, ExternalLink, Globe, GlobeLock, PanelRight, RefreshCw } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { adminApi, trafficKey, usePublishingTraffic, useTenants, type TrafficParams } from '@/api/admin'
import { useSession } from '@/api/hooks'
import type {
  PublishTraffic,
  TrafficPeriod,
  TrafficSite,
  TrafficSiteInfo,
  TrafficSort,
  TrafficState,
} from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Arrive } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { lang, t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/publish'
import { can } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { useTablePrefs } from '@/lib/tablePrefs'
import { useCursorPages } from '@/lib/useCursorPages'
import { useDebounced } from '@/lib/useDebounced'
import { usePhone } from '@/lib/usePhone'
import { RowActionsMenu } from './RowActionsMenu'
import { StatusDot } from './StatusDot'
import { TakedownDialog } from './TakedownDialog'
import { useAcrossSite } from './TenantScope'
import { changeOf, changeWords } from './traffic/change'
import { csvName, saveFile, trafficCsv } from './traffic/csv'
import { copyAddress, liftError, openSite, takenDownText, titleOf } from './traffic/site'
import { Sparkline } from './traffic/Sparkline'
import { TrafficChart } from './traffic/TrafficChart'
import { TrafficDrawer } from './traffic/TrafficDrawer'
import { TrafficSummary } from './traffic/TrafficSummary'
import { useLiftTakedown } from './useLiftTakedown'

const words = tp.traffic
const PERIODS: TrafficPeriod[] = ['today', 'days7', 'days30']
// The most the server lists at once: what an export asks for.
const EXPORT_PAGE = 200
const clock = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' })

const isSort = (v: string): v is TrafficSort =>
  v === 'sent' || v === 'views' || v === 'pictures' || v === 'downloads' || v === 'name'

const percentOf = (part: number, whole: number) => {
  const share = whole > 0 ? (part / whole) * 100 : 0
  return share > 0 && share < 0.5 ? words.underOne : `${Math.round(share)}%`
}

function ReadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div data-slot="traffic-summary-error" className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
      <p>{t.fmt.labeled(words.loadFailed, message)}</p>
      <Button type="button" variant="outline" className="mt-3" onClick={onRetry}>
        {tc.table.retry}
      </Button>
    </div>
  )
}

// The public sites' traffic (docs/api.md, "Traffic of public sites"): the figures and the days of the chosen period,
// then every site with its own, and one site's drawer. The server counts, searches, sorts and pages; nothing here says
// anything about readers.
export function TrafficPanel() {
  const [period, setPeriod] = useState<TrafficPeriod>('today')
  const [sort, setSort] = useState<{ key: TrafficSort; order: 'asc' | 'desc' }>({ key: 'sent', order: 'desc' })
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 300)
  const [state, setState] = useState<TrafficState | ''>('')
  const prefs = useTablePrefs('admin-traffic')
  const limit = prefs.prefs.pageSize
  const pages = useCursorPages(JSON.stringify([period, sort, q, state, limit]))
  const list: TrafficParams = {
    period,
    sort: sort.key,
    order: sort.order,
    q: q || undefined,
    state: state || undefined,
    cursor: pages.cursor || undefined,
    limit,
  }
  // Every figure of the page is of one answer of this list (each has the totals and the days of every site).
  const traffic = usePublishingTraffic(list)
  // The last answer that was read: what stays on the page when the next one, or reading it again, fails.
  const [kept, setKept] = useState<{ data: PublishTraffic; at: number }>()
  const fresh = traffic.isPlaceholderData ? undefined : traffic.data
  if (fresh && (fresh !== kept?.data || traffic.dataUpdatedAt !== kept.at))
    setKept({ data: fresh, at: traffic.dataUpdatedAt })
  // Why the last try failed, said until the next one has its answer.
  const [failure, setFailure] = useState('')
  const failed = traffic.isError ? traffic.error.message : traffic.isFetching ? failure : ''
  if (failed !== failure) setFailure(failed)
  const me = useSession().data?.user
  const manage = can(me, 'tenant.spaces.manage')
  const across = useAcrossSite()
  const tenants = useTenants(across)
  const several = across && (tenants.data?.length ?? 0) > 1
  const organizationName = (tenant: string) => (several ? (tenants.data?.find((x) => x.id === tenant)?.name ?? '') : '')
  const lift = useLiftTakedown()
  const [down, setDown] = useState<TrafficSiteInfo | null>(null)

  // The drawer is in the address, so that Back closes it and a link opens it.
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const open = params.get('site') ?? ''
  const show = (space: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('site', space)
        return next
      },
      { state: { trafficDrawer: true } },
    )
  // Going back has been asked for and the address has not changed yet: asking again would go two pages back.
  const leaving = useRef(false)
  useLayoutEffect(() => {
    leaving.current = false
  }, [location.key])
  const close = () => {
    // Opened from here: going back is what Back does. Opened by a link: the address just loses the site.
    if ((location.state as { trafficDrawer?: boolean } | null)?.trafficDrawer) {
      if (leaving.current) return
      leaving.current = true
      void navigate(-1)
    } else
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('site')
          return next
        },
        { replace: true },
      )
  }

  const data = traffic.data ?? kept?.data
  // What is on show is not the answer to what is asked: the next one is on its way, or could not be read.
  const stale = data !== undefined && (traffic.isPlaceholderData || !traffic.data)
  const dimmed = `transition-opacity duration-fast ${stale ? 'opacity-60' : ''}`
  const total = data?.total.now.sent ?? 0
  const dates = data?.series.map((d) => d.day) ?? []
  // The period of the numbers on show, which are the old ones while the next are on their way.
  const shownPeriod = data?.period ?? period

  const client = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const exportAll = async () => {
    setExporting(true)
    try {
      const all: TrafficSite[] = []
      let cursor = ''
      let day = ''
      do {
        const page: TrafficParams = { ...list, cursor: cursor || undefined, limit: EXPORT_PAGE }
        const got = await client.fetchQuery({
          queryKey: [...trafficKey(page), 'export'],
          queryFn: ({ signal }) => adminApi.publishingTraffic(page, signal),
          staleTime: 0,
          gcTime: 0,
        })
        all.push(...got.sites)
        day = got.day
        cursor = got.next && got.next !== cursor ? got.next : ''
      } while (cursor)
      saveFile(
        csvName(period, day),
        trafficCsv(all, (s) => organizationName(s.tenant)),
      )
    } catch (e) {
      toast.error(t.fmt.labeled(words.exportFailed, e instanceof Error ? e.message : ''))
    } finally {
      setExporting(false)
    }
  }

  const organization = (s: TrafficSite) =>
    organizationName(s.tenant) && (
      <div className="text-xs wrap-anywhere text-muted-foreground">{organizationName(s.tenant)}</div>
    )
  const marks = (s: TrafficSite) =>
    (s.down || !s.slug) && (
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        {s.down && (
          <StatusDot tone="warning" wrap>
            {takenDownText(s)}
          </StatusDot>
        )}
        {!s.slug && <span>{words.noAddress}</span>}
      </div>
    )
  const mark = (s: TrafficSite) => (
    <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
      <SpaceMark
        icon={s.icon}
        className="size-[18px]"
        fallback={<Globe className="size-[18px] text-muted-foreground/60" strokeWidth={1.5} />}
      />
    </span>
  )
  // `end` puts the bar at the right of its place, under a number of a right-aligned column.
  const share = (s: TrafficSite, end = '') => (
    <div data-slot="share-bar" className={`mt-1 h-1 w-full max-w-32 rounded-full bg-muted ${end}`}>
      <div
        className="h-full rounded-full bg-muted-foreground/50"
        style={{ width: `${total > 0 ? Math.min(100, (s.now.sent / total) * 100) : 0}%` }}
      />
      <span className="sr-only">{words.share(percentOf(s.now.sent, total))}</span>
    </div>
  )
  const change = (s: TrafficSite): ReactNode => {
    if (!s.before || shownPeriod === 'days30') return null
    const c = changeOf(s.now.sent, s.before.sent)
    const said = changeWords(c, shownPeriod)
    // No share to show: the words of the tiles.
    if (c.direction === 0 || c.percent === null)
      return <span className="block text-xs whitespace-normal text-muted-foreground">{said}</span>
    return (
      <span className="tabular-nums" title={said}>
        <span aria-hidden="true">
          {c.direction > 0 ? '↑ ' : '↓ '}
          {c.percent}
        </span>
        <span className="sr-only">{said}</span>
      </span>
    )
  }

  const actions = (s: TrafficSite) => (
    <RowActionsMenu
      label={words.actions(titleOf(s))}
      // As wide as why an organization cannot lift the site's takedown, on one line where the screen has the room.
      width="w-max min-w-44 max-w-(--available-width)"
      actions={[
        { label: words.details, icon: <PanelRight />, onSelect: () => show(s.space) },
        { label: words.open, icon: <ExternalLink />, hidden: !s.url || s.down, onSelect: () => openSite(s.url) },
        { label: words.copy, icon: <Copy />, hidden: !s.url, onSelect: () => void copyAddress(s.url) },
        // What the site took down only the site lifts (409 site_decision): an organization is told so, not offered it.
        s.downBy === 'site' && !across
          ? { label: tp.admin.liftBySite, icon: <Globe />, disabled: true, hidden: !manage, separated: true }
          : {
              label: tp.admin.lift,
              icon: <Globe />,
              hidden: !manage || !s.down,
              separated: true,
              onSelect: () => void lift(s.space, liftError),
            },
        // A space with no public name serves nothing here; one that is on GitHub Pages alone is taken down in All spaces.
        {
          label: tp.admin.action,
          icon: <GlobeLock />,
          hidden: !manage || s.down || !s.slug,
          separated: true,
          onSelect: () => setDown(s),
        },
      ]}
    />
  )

  const columns: Column<TrafficSite>[] = [
    {
      id: 'name',
      header: words.name,
      required: true,
      flex: true,
      // Wide enough that a long name is read on two lines.
      min: 224,
      narrowMin: 160,
      sortKey: 'name',
      cell: (s) => (
        <div className="flex min-w-0 items-center gap-2 whitespace-normal">
          {mark(s)}
          <div className="min-w-0">
            <button
              type="button"
              title={titleOf(s)}
              onClick={() => show(s.space)}
              className="relative touch-hit-y rounded-sm text-left font-medium wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="line-clamp-2">{titleOf(s)}</span>
            </button>
            {organization(s)}
            {marks(s)}
          </div>
        </div>
      ),
    },
    {
      id: 'sent',
      header: words.sent,
      sortKey: 'sent',
      align: 'right',
      min: 96,
      cell: (s) => (
        <div>
          <div className="tabular-nums">{formatBytes(s.now.sent)}</div>
          {share(s, 'ml-auto')}
        </div>
      ),
    },
    ...(['pictures', 'downloads'] as const).map((id): Column<TrafficSite> => ({
      id,
      header: words[id],
      sortKey: id,
      align: 'right',
      min: 88,
      priority: 3,
      cell: (s) => <span className="tabular-nums">{formatBytes(s.now[id])}</span>,
    })),
    {
      id: 'views',
      header: words.views,
      sortKey: 'views',
      align: 'right',
      min: 104,
      priority: 2,
      cell: (s) => <span className="tabular-nums">{s.now.views.toLocaleString()}</span>,
    },
    ...(shownPeriod === 'days30'
      ? []
      : [
          {
            id: 'change',
            header: words.change,
            align: 'right',
            min: 112,
            // Words stand in it where there is no share to show: they wrap rather than take the sparkline's room.
            maxAutoWidth: 112,
            priority: 4,
            cell: change,
          } satisfies Column<TrafficSite>,
        ]),
    {
      id: 'spark',
      header: words.spark,
      min: 104,
      priority: 5,
      cell: (s) => <Sparkline days={s.days} dates={dates} />,
    },
  ]

  const narrowed = q !== '' || state !== ''
  const phone = usePhone()
  const readAt = kept && (
    <span data-slot="traffic-read-at" className="text-xs text-muted-foreground tabular-nums">
      {words.readAt(clock.format(kept.at))}
    </span>
  )
  const retry = () => void traffic.refetch()

  return (
    <div className="@container/traffic flex min-w-0 flex-col gap-4">
      <Segmented
        label={words.period}
        value={period}
        onChange={(v) => setPeriod(v as TrafficPeriod)}
        options={PERIODS.map((p) => ({ value: p, label: words.periods[p] }))}
        className="w-full sm:w-72"
      />
      {!data && traffic.isError ? (
        <ReadFailed message={traffic.error.message} onRetry={retry} />
      ) : (
        <>
          <FormNotice stale={traffic.isFetching} attempt={traffic.errorUpdateCount}>
            {data && failed ? (
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>{t.fmt.labeled(words.refreshFailed, failed)}</span>
                <Button type="button" variant="outline" className="text-foreground" onClick={retry}>
                  {tc.table.retry}
                </Button>
              </span>
            ) : (
              ''
            )}
          </FormNotice>
          <div data-slot="traffic-summary" aria-busy={(stale && traffic.isFetching) || undefined} className={dimmed}>
            <Arrive
              waiting={
                !data && (
                  <div data-slot="traffic-skeleton" className="grid grid-cols-2 gap-2 @2xl/traffic:grid-cols-4">
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-24 sm:h-28" />
                    ))}
                  </div>
                )
              }
            >
              {data && <TrafficSummary data={data} />}
            </Arrive>
          </div>
          <Arrive
            waiting={
              !data && (
                <div data-slot="traffic-skeleton">
                  <Skeleton className="h-72" />
                </div>
              )
            }
          >
            {data && <TrafficChart series={data.series} period={data.period} className={dimmed} />}
          </Arrive>
          <section aria-label={words.list} className="min-w-0">
            <DataTable
              toolbar={
                <div className="space-y-2">
                  <ListToolbar
                    search={{
                      value: text,
                      onChange: setText,
                      label: words.search,
                      placeholder: words.searchPlaceholder,
                    }}
                    trailing={
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          title={words.export}
                          // Its icon alone on a phone: the filter and the tools are one line there.
                          size={phone ? 'icon' : 'default'}
                          busy={exporting && words.exporting}
                          disabled={!data || data.count === 0}
                          onClick={() => void exportAll()}
                        >
                          <Download aria-hidden="true" />
                          <span className={phone ? 'sr-only' : undefined}>{words.export}</span>
                        </Button>
                        {!phone && readAt}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={words.refresh}
                          title={words.refresh}
                          onClick={retry}
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={traffic.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}
                          />
                        </Button>
                      </>
                    }
                    help={
                      <>
                        <p>{words.help(data?.day ?? new Date().toISOString().slice(0, 10))}</p>
                        <p className="mt-2">{words.helpViews}</p>
                        <p className="mt-2">{words.helpParts}</p>
                      </>
                    }
                  >
                    <FilterChip
                      name="state"
                      label={words.state}
                      value={state}
                      allLabel={words.states.all}
                      options={(['up', 'down', 'none'] as const).map((v) => ({ value: v, label: words.states[v] }))}
                      onChange={(v) => setState(v as TrafficState | '')}
                    />
                  </ListToolbar>
                  {data && (
                    <p
                      data-slot="traffic-count"
                      className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground tabular-nums"
                    >
                      <span className={dimmed}>{words.count(data.count)}</span>
                      {phone && readAt}
                    </p>
                  )}
                </div>
              }
              card={{
                onOpen: (s) => show(s.space),
                render: (s) => (
                  <div className="min-w-0 flex-1 space-y-1 py-1">
                    <div className="flex min-w-0 items-start gap-2">
                      {mark(s)}
                      <span className="min-w-0 font-medium wrap-anywhere">{titleOf(s)}</span>
                    </div>
                    {organization(s)}
                    {marks(s)}
                    <div className="text-sm">
                      {/* One under the other: side by side only some cards would have the room. */}
                      <p>
                        <span className="text-muted-foreground">{words.sent} </span>
                        <span className="tabular-nums">{formatBytes(s.now.sent)}</span>
                        <span className="text-muted-foreground tabular-nums" aria-hidden="true">
                          {' · '}
                          {percentOf(s.now.sent, total)}
                        </span>
                      </p>
                      {share(s, 'mb-1')}
                      <p>
                        <span className="text-muted-foreground">{words.views} </span>
                        <span className="tabular-nums">{s.now.views.toLocaleString()}</span>
                      </p>
                    </div>
                    <Sparkline days={s.days} dates={dates} />
                  </div>
                ),
                actions,
              }}
              prefs={prefs}
              sort={sort}
              onSort={(next) => {
                if (!isSort(next.key)) return
                // A column just picked starts the way it is read: a name from A, a number from the most.
                const picked = next.key !== sort.key
                setSort({ key: next.key, order: picked ? (next.key === 'name' ? 'asc' : 'desc') : next.order })
              }}
              columns={columns}
              rows={data?.sites ?? []}
              rowId={(s) => s.space}
              rowLabel={titleOf}
              loading={!data}
              fetching={stale && traffic.isFetching}
              stale={stale}
              empty={
                narrowed ? (
                  <div>
                    <p>{words.noMatch}</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-3"
                      onClick={() => {
                        setText('')
                        setState('')
                      }}
                    >
                      {words.clear}
                    </Button>
                  </div>
                ) : (
                  words.empty
                )
              }
              actions={actions}
              paging={{
                page: pages.page,
                hasPrev: pages.hasPrev,
                hasNext: !stale && Boolean(data?.next),
                onPrev: pages.prev,
                onNext: () => pages.next(data?.next ?? ''),
              }}
            />
          </section>
        </>
      )}
      {open && (
        <TrafficDrawer
          space={open}
          period={period}
          organizationName={organizationName}
          manage={manage}
          across={across}
          onTakedown={setDown}
          onClose={close}
        />
      )}
      {down && <TakedownDialog space={{ id: down.space, name: titleOf(down) }} onClose={() => setDown(null)} />}
    </div>
  )
}
