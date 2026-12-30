import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { consoleScopesQuery, useAdminDashboard, useAdminSpacesPage, useAdminStorage } from '@/api/admin'
import { ApiError } from '@/api/client'
import { usePeoplePage } from '@/api/manage'
import type { CacheState, StorageSummary } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { tg } from '@/i18n/manage'
import { tc } from '@/i18n/console'
import { ts } from '@/i18n/storage'
import { formatBytes } from '@/lib/bytes'
import { spaceUrls } from '@/lib/urls'
import { TrendChart } from '../home/TrendChart'
import { Panel } from '../Panel'
import { useAcrossSite, useAdminPaths, useConsoleOrganization, useMainClient } from '../TenantScope'

const tv = tg.visuals
const td = tc.dashboard.capacity
const TOP = 10

// A list the caller may not read is not drawn at all: the server answers 403, and the page says nothing of it.
const forbidden = (q: UseQueryResult): boolean => q.isError && q.error instanceof ApiError && q.error.status === 403

const item = 'grid min-w-0 gap-1 rounded-md px-2 py-1.5'
const link =
  'grid min-w-0 gap-1 rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11 pointer-coarse:min-h-11'

interface Bar {
  key: string
  name: string
  // Where it leads; an organization's console has no page of a person.
  to?: string
  value: number
  // The organization, named in the site's console only.
  tenant?: string
}

function BarItem({ to, children }: { to?: string; children: ReactNode }) {
  return to === undefined ? (
    <div className={item} data-slot="bar-item">
      {children}
    </div>
  ) : (
    <Link to={to} className={link} data-slot="bar-item">
      {children}
    </Link>
  )
}

// Horizontal bars, the longest being the first: the name, the size as text, and the bar as the picture of it. A name too
// long for the line is cut and kept whole in its title.
function BarList({ items, slot }: { items: Bar[]; slot: string }) {
  const max = Math.max(...items.map((i) => i.value))
  return (
    <ul className="-mx-2 grid min-w-0 gap-0.5" data-slot={slot}>
      {items.map((i) => (
        <li key={i.key} className="min-w-0">
          <BarItem to={i.to}>
            <span className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-medium" title={i.name}>
                {i.name}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatBytes(i.value)}</span>
            </span>
            {i.tenant && (
              <span className="min-w-0 truncate text-xs text-muted-foreground" title={tv.tenant(i.tenant)}>
                {i.tenant}
              </span>
            )}
            <span aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: `${max > 0 ? Math.max(2, (i.value / max) * 100) : 0}%` }}
              />
            </span>
          </BarItem>
        </li>
      ))}
    </ul>
  )
}

function Card({ title, help, slot, children }: { title: string; help?: string; slot: string; children: ReactNode }) {
  return (
    <Panel aria-label={title} className="grid content-start gap-2 p-4" data-slot="visual" data-visual={slot}>
      <div className="grid gap-0.5">
        <h4 className="text-sm font-medium">{title}</h4>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
      </div>
      {children}
    </Panel>
  )
}

function Waiting() {
  return <Skeleton className="h-24" data-slot="visual-loading" />
}

function Failed({ retry }: { retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-slot="visual-failed">
      {tv.loadFailed}
      <Button
        type="button"
        variant="ghost"
        size="sm"

        onClick={retry}
      >
        {tv.retry}
      </Button>
    </div>
  )
}

function Empty({ children }: { children: string }) {
  return (
    <p className="text-sm text-muted-foreground" data-slot="visual-empty">
      {children}
    </p>
  )
}

// What each state of the copy on the server looks like: a color for the bar and, always, the state's name beside its
// number in the legend. The 700 shades against a light card and the 400 ones against a dark one keep three to one.
const STATES: readonly { key: CacheState; fill: string }[] = [
  { key: 'local', fill: 'bg-sky-700 dark:bg-sky-400' },
  { key: 'full', fill: 'bg-emerald-700 dark:bg-emerald-400' },
  { key: 'partial', fill: 'bg-amber-600 dark:bg-amber-400' },
  { key: 'evicted', fill: 'bg-slate-500 dark:bg-slate-400' },
  { key: 'archived', fill: 'bg-violet-700 dark:bg-violet-400' },
  { key: 'restoring', fill: 'bg-rose-700 dark:bg-rose-400' },
]

// The spaces by the state of their copy as one bar cut in parts, and the legend that names each part with its count and
// share. A state with none has no part but keeps its line, so what is absent is said too. The server's restores are the
// site's own: a tenant's answer has none, and its legend has no line for them.
export function CacheStateBar({ spaces }: { spaces: StorageSummary['spaces'] }) {
  const rows = STATES.filter((s) => s.key !== 'restoring' || spaces.restoring !== undefined).map((s) => ({
    ...s,
    n: spaces[s.key] ?? 0,
  }))
  const total = rows.reduce((a, r) => a + r.n, 0)
  if (total === 0) return <Empty>{tv.where.empty}</Empty>
  const pct = (n: number) => Math.round((n / total) * 100)
  return (
    <div className="grid min-w-0 gap-3" data-slot="cache-states">
      <div
        role="img"
        aria-label={tv.where.label(total)}
        className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
        data-slot="cache-bar"
      >
        {rows
          .filter((r) => r.n > 0)
          .map((r) => (
            <span key={r.key} className={`block h-full min-w-1 ${r.fill}`} style={{ flex: `${r.n} 1 0` }} />
          ))}
      </div>
      <ul
        className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 text-sm @min-[28rem]:grid-cols-2"
        data-slot="cache-legend"
      >
        {rows.map((r) => (
          <li key={r.key} className="flex min-w-0 items-center gap-2" data-state={r.key}>
            <span aria-hidden="true" className={`size-3 shrink-0 rounded-sm ${r.fill}`} />
            <span className="min-w-0 break-words">{tv.where.item(ts.spaces.caches[r.key], r.n, pct(r.n))}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// The storage page's pictures, from what is stored (docs/api.md, "GET /api/admin/storage", "GET /api/admin/spaces",
// "GET /api/admin/storage/people" and "The administration's home"): the largest spaces, who holds the most, where the
// spaces are, and the bytes over thirty days. Each reads through the console's scope, so a tenant's console draws the
// tenant's. What the caller may not read is left out, and when that is all of it the part is not on the page.
export function StorageVisuals() {
  const site = useAcrossSite()
  const { path, userPath } = useAdminPaths()
  const accounts = useConsoleOrganization() === null
  const scopes = useQuery({ ...consoleScopesQuery, enabled: site }, useMainClient())
  const nameOf = (id: string | undefined): string | undefined =>
    site && id ? scopes.data?.find((s) => s.kind === 'tenant' && s.id === id)?.name : undefined

  const summary = useAdminStorage()
  const spaces = useAdminSpacesPage({ sort: 'bytes', order: 'desc', limit: TOP })
  const people = usePeoplePage({ sort: 'held', limit: TOP })
  const dash = useAdminDashboard()

  const series = dash.data?.capacity?.series
  // What an organization's pinned spaces keep on the disk, against its limit.
  const pinned = dash.data?.capacity?.pinned
  const hidden = {
    where: forbidden(summary) || (summary.isSuccess && !summary.data.summary),
    spaces: forbidden(spaces),
    people: forbidden(people),
    trend: forbidden(dash) || (dash.isSuccess && !series),
  }
  if (Object.values(hidden).every(Boolean)) return null

  const spaceBars: Bar[] = (spaces.data?.items ?? [])
    .filter((s) => (s.sizeBytes ?? 0) > 0)
    .map((s) => ({
      key: s.id,
      name: s.name,
      to: spaceUrls(s.id).home(),
      value: s.sizeBytes as number,
      tenant: nameOf(s.tenant),
    }))
  const personBars: Bar[] = (people.data?.items ?? [])
    .filter((p) => p.heldBytes > 0)
    .map((p) => ({
      key: p.user.id,
      name: p.user.name || p.user.username,
      to: accounts ? userPath(p.user.id) : undefined,
      value: p.heldBytes,
      tenant: nameOf(p.tenant),
    }))

  return (
    <SettingsSection title={tv.title} id="manage-visuals-heading" description={tv.help}>
      <div className="grid min-w-0 grid-cols-1 gap-3 @3xl:grid-cols-2" data-slot="storage-visuals">
        {!hidden.spaces && (
          <Card title={tv.spaces.title} help={tv.spaces.help} slot="spaces">
            {spaces.isPending ? (
              <Waiting />
            ) : spaces.isError ? (
              <Failed retry={() => void spaces.refetch()} />
            ) : spaceBars.length === 0 ? (
              <Empty>{tv.spaces.empty}</Empty>
            ) : (
              <>
                <BarList items={spaceBars} slot="largest-spaces" />
                <Link
                  to={`${path('spaces', 'all')}?sort=bytes&order=desc`}
                  className="-mx-2 flex min-h-9 items-center justify-between gap-2 rounded-md px-2 text-sm font-medium text-brand outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11 pointer-coarse:min-h-11"
                  data-slot="view-all"
                >
                  {tv.spaces.viewAll}
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
              </>
            )}
          </Card>
        )}
        {!hidden.people && (
          <Card title={tv.people.title} help={tv.people.help} slot="people">
            {people.isPending ? (
              <Waiting />
            ) : people.isError ? (
              <Failed retry={() => void people.refetch()} />
            ) : personBars.length === 0 ? (
              <Empty>{tv.people.empty}</Empty>
            ) : (
              <BarList items={personBars} slot="top-people" />
            )}
          </Card>
        )}
        {!hidden.where && (
          <Card title={tv.where.title} help={tv.where.help} slot="where">
            {summary.isPending ? (
              <Waiting />
            ) : summary.isError || !summary.data.summary ? (
              <Failed retry={() => void summary.refetch()} />
            ) : (
              <>
                <CacheStateBar spaces={summary.data.summary.spaces} />
                {pinned && (
                  <p className="text-sm break-words" data-slot="pinned">
                    {td.pinned}{' '}
                    <span className="text-muted-foreground tabular-nums">
                      {td.pinnedValue(formatBytes(pinned.used ?? 0), formatBytes(pinned.limit))}
                    </span>
                  </p>
                )}
              </>
            )}
          </Card>
        )}
        {!hidden.trend && (
          // The chart stands in the same frame as the other pictures.
          <>
            {dash.isPending || !series ? (
              dash.isError ? (
                <Card title={tv.trend.title} slot="trend-failed">
                  <Failed retry={() => void dash.refetch()} />
                </Card>
              ) : (
                <Card title={tv.trend.title} slot="trend-loading">
                  <Waiting />
                </Card>
              )
            ) : (
              <Panel className="p-4" data-visual="trend">
                <TrendChart
                  slot="stored"
                  title={tv.trend.title}
                  days={series.days}
                  values={series.bytes}
                  format={formatBytes}
                />
              </Panel>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  )
}
