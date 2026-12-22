import { useState, type ReactNode } from 'react'
import { Globe, GlobeLock } from 'lucide-react'
import { usePublishingTraffic, useTenants } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { TrafficBytes, TrafficSite, TrafficSort } from '@/api/types'
import { DataTable, type Column } from '@/components/ui/data-table'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Segmented } from '@/components/ui/segmented'
import { t } from '@/i18n'
import { tp } from '@/i18n/publish'
import { can } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { useTablePrefs } from '@/lib/tablePrefs'
import { RowActionsMenu } from './RowActionsMenu'
import { actionError } from './spaceActionError'
import { StatusDot } from './StatusDot'
import { TakedownDialog } from './TakedownDialog'
import { useAcrossSite } from './TenantScope'
import { useLiftTakedown } from './useLiftTakedown'

// The most the server lists at once.
const LIMIT = 200

// What a site is called where its space has no name.
const titleOf = (s: TrafficSite) => s.name || s.slug || s.space

// The site may take a site down after the list was read: the refusal of the lift says it in the same words.
const liftError = (e: unknown) =>
  e instanceof ApiError && e.code === 'site_decision' ? tp.admin.liftBySite : actionError(e)

// The public sites by what they sent (docs/api.md, "Traffic of public sites"), the most first, with an administrator's
// takedown on each row. The server counts and sorts; nothing here says anything about readers.
export function TrafficPanel() {
  const words = tp.traffic
  const [sort, setSort] = useState<TrafficSort>('today')
  const traffic = usePublishingTraffic(sort, LIMIT)
  const prefs = useTablePrefs('admin-traffic')
  const me = useSession().data?.user
  const manage = can(me, 'tenant.spaces.manage')
  const site = useAcrossSite()
  const tenants = useTenants(site)
  const several = site && (tenants.data?.length ?? 0) > 1
  const organizationName = (s: TrafficSite) => tenants.data?.find((x) => x.id === s.tenant)?.name ?? ''
  const lift = useLiftTakedown()
  const [down, setDown] = useState<TrafficSite | null>(null)

  // A link looks like one, as in the other lists. Its tap area is 44px on a touch screen: an invisible box around it,
  // but padding in a table, whose cells cut off what reaches out of them (what follows is pulled back up under it).
  const name = (s: TrafficSite, tap = 'relative touch-hit-y'): ReactNode =>
    s.url && !s.down ? (
      <a
        href={s.url}
        target="_blank"
        rel="noreferrer"
        className={`font-medium wrap-anywhere underline decoration-muted-foreground/50 underline-offset-4 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50 ${tap}`}
      >
        {titleOf(s)}
      </a>
    ) : (
      <span className="font-medium wrap-anywhere">{titleOf(s)}</span>
    )
  const organization = (s: TrafficSite) =>
    several && <div className="text-xs wrap-anywhere text-muted-foreground">{organizationName(s)}</div>
  const marks = (s: TrafficSite) =>
    (s.down || !s.slug) && (
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        {s.down && (
          <StatusDot tone="warning" wrap>
            {s.downBy === 'site' ? tp.admin.badgeBySite : tp.admin.badge}
          </StatusDot>
        )}
        {!s.slug && <span>{words.noAddress}</span>}
      </div>
    )
  const parts = (b: TrafficBytes) => (
    <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
      <span>{words.pictures(formatBytes(b.pictures))}</span>
      <span>{words.downloads(formatBytes(b.downloads))}</span>
    </div>
  )
  const figures = (b: TrafficBytes) => (
    <div className="whitespace-normal">
      <div className="tabular-nums">{formatBytes(b.sent)}</div>
      {parts(b)}
    </div>
  )

  const actions = (s: TrafficSite) => (
    <RowActionsMenu
      label={words.actions(titleOf(s))}
      // Room for why an organization cannot lift the site's takedown, on one line.
      width="min-w-56"
      actions={[
        // What the site took down only the site lifts (409 site_decision): an organization is told so, not offered it.
        s.downBy === 'site' && !site
          ? { label: tp.admin.liftBySite, icon: <Globe />, disabled: true }
          : { label: tp.admin.lift, icon: <Globe />, hidden: !s.down, onSelect: () => void lift(s.space, liftError) },
        // A space with no public name serves nothing here; one that is on GitHub Pages alone is taken down in All spaces.
        { label: tp.admin.action, icon: <GlobeLock />, hidden: s.down || !s.slug, onSelect: () => setDown(s) },
      ]}
    />
  )

  const columns: Column<TrafficSite>[] = [
    {
      id: 'name',
      header: words.name,
      required: true,
      flex: true,
      min: 200,
      cell: (s) => (
        <div className="min-w-0 whitespace-normal">
          {name(s, 'peer relative z-10 inline-block max-w-full pointer-coarse:py-3')}
          <div className="empty:hidden pointer-coarse:peer-[a]:-mt-3">
            {organization(s)}
            {marks(s)}
          </div>
        </div>
      ),
    },
    { id: 'today', header: words.sort.today, min: 160, cell: (s) => figures(s.today) },
    { id: 'days30', header: words.sort.days30, min: 160, cell: (s) => figures(s.days30) },
  ]

  const sorts = (['today', 'days30'] as const).map((value) => ({ value, label: words.sort[value] }))
  return (
    <section aria-label={words.list} className="min-w-0">
      <DataTable
        toolbar={
          <ListToolbar
            help={
              <>
                <p>{words.help(traffic.data?.day ?? new Date().toISOString().slice(0, 10))}</p>
                <p className="mt-2">{words.helpParts}</p>
              </>
            }
          >
            <Segmented
              label={words.sort.label}
              options={sorts}
              value={sort}
              onChange={(v) => setSort(v as TrafficSort)}
              className="w-52 max-w-full"
            />
          </ListToolbar>
        }
        card={{
          render: (s) => (
            <div className="min-w-0 space-y-1 py-1">
              {name(s)}
              {organization(s)}
              {marks(s)}
              {(['today', 'days30'] as const).map((period) => (
                <div key={period} className="min-w-0">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">{words.sort[period]}</span>
                    <span className="tabular-nums">{formatBytes(s[period].sent)}</span>
                  </div>
                  {parts(s[period])}
                </div>
              ))}
            </div>
          ),
          // A row with no action keeps the room of the button, so the figures of all cards line up.
          actions: manage ? (s) => (s.down || s.slug ? actions(s) : <span className="size-9" />) : undefined,
        }}
        prefs={prefs}
        columns={columns}
        rows={traffic.data?.sites ?? []}
        rowId={(s) => s.space}
        rowLabel={titleOf}
        loading={traffic.isPending}
        fetching={traffic.isFetching && !traffic.isPending}
        error={traffic.isError ? t.fmt.labeled(words.loadFailed, traffic.error.message) : undefined}
        onRetry={() => void traffic.refetch()}
        empty={words.empty}
        actions={manage ? actions : undefined}
        footer={
          !traffic.isError &&
          traffic.data?.more && (
            <p className="text-sm text-muted-foreground" data-slot="traffic-more">
              {words.more(traffic.data.sites.length)}
            </p>
          )
        }
      />
      {down && <TakedownDialog space={{ id: down.space, name: titleOf(down) }} onClose={() => setDown(null)} />}
    </section>
  )
}
