import { Copy, ExternalLink, Globe, GlobeLock, LayoutGrid } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { usePublishingSiteTraffic } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { PublishSiteTraffic, TrafficPeriod } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'
import { StatusDot } from '../StatusDot'
import { useLiftTakedown } from '../useLiftTakedown'
import { copyAddress, liftError, takenDownText, titleOf } from './site'
import { TrafficChart } from './TrafficChart'

const words = tp.traffic
const td = words.drawer
const PERIODS = ['today', 'yesterday', 'days7', 'days30'] as const

// Where All spaces is from the traffic's own address, in the site's console or an organization's.
const allSpaces = (path: string, name: string) => ({
  pathname: path.replace(/\/traffic\/?$/, '/all'),
  search: name ? `?q=${encodeURIComponent(name)}` : '',
})

function Figures({ site }: { site: PublishSiteTraffic }) {
  return (
    <div data-slot="site-figures" className="grid grid-cols-2 gap-2">
      {PERIODS.map((period) => (
        <div key={period} data-period={period} className="min-w-0 rounded-lg border bg-card p-3">
          <h3 className="text-xs text-muted-foreground">{td.periods[period]}</h3>
          <p className="mt-0.5 text-lg leading-tight font-semibold break-words tabular-nums">
            <span className="sr-only">{words.sent} </span>
            {formatBytes(site[period].sent)}
          </p>
          <dl className="mt-1 space-y-0.5 text-xs">
            {(['views', 'pictures', 'downloads'] as const).map((m) => (
              <div key={m} className="flex flex-wrap justify-between gap-x-2">
                <dt className="text-muted-foreground">{words[m]}</dt>
                <dd className="tabular-nums">
                  {m === 'views' ? site[period][m].toLocaleString() : formatBytes(site[period][m])}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}

function Body({
  site,
  period,
  organization,
  manage,
  across,
  onTakedown,
}: {
  site: PublishSiteTraffic
  period: TrafficPeriod
  organization: string
  manage: boolean
  across: boolean
  onTakedown: () => void
}) {
  const lift = useLiftTakedown()
  const path = useLocation().pathname
  const down = takenDownText(site)
  // What the site took down only the site lifts (409 site_decision): an organization is told so, not offered it.
  const siteOnly = site.down && site.downBy === 'site' && !across
  return (
    <div className="space-y-4 px-4 pb-6">
      <dl className="space-y-3">
        {organization && (
          <div>
            <dt className="text-xs text-muted-foreground">{td.organization}</dt>
            <dd className="wrap-anywhere">{organization}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted-foreground">{td.state}</dt>
          <dd>
            <StatusDot tone={site.down ? 'warning' : site.slug ? 'success' : 'neutral'} wrap>
              {down ?? (site.slug ? td.publicNow : words.noAddress)}
            </StatusDot>
          </dd>
        </div>
        {site.url && (
          <div>
            <dt className="text-xs text-muted-foreground">{td.address}</dt>
            <dd className="space-y-2">
              <p className="break-all">{site.url}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => void copyAddress(site.url)}>
                  <Copy aria-hidden="true" />
                  {words.copy}
                </Button>
                {!site.down && (
                  <Button
                    variant="outline"
                    nativeButton={false}
                    render={<a href={site.url} target="_blank" rel="noreferrer" />}
                  >
                    <ExternalLink aria-hidden="true" />
                    {words.open}
                  </Button>
                )}
              </div>
            </dd>
          </div>
        )}
      </dl>
      <Figures site={site} />
      <TrafficChart series={site.series} period={period} />
      <div className="flex flex-wrap gap-2">
        {manage && !site.down && site.slug && (
          <Button type="button" variant="outline" onClick={onTakedown}>
            <GlobeLock aria-hidden="true" />
            {tp.admin.action}
          </Button>
        )}
        {manage && site.down && !siteOnly && (
          <Button type="button" variant="outline" onClick={() => void lift(site.space, liftError)}>
            <Globe aria-hidden="true" />
            {tp.admin.lift}
          </Button>
        )}
        <Button variant="ghost" nativeButton={false} render={<Link to={allSpaces(path, site.name)} />}>
          <LayoutGrid aria-hidden="true" />
          {td.allSpaces}
        </Button>
        {manage && siteOnly && <p className="w-full text-xs text-muted-foreground">{tp.admin.liftBySite}</p>}
      </div>
    </div>
  )
}

// One site: who it is, its state and address, its figures and its own chart, and what an administrator may do.
export function TrafficDrawer({
  space,
  period,
  organizationName,
  manage,
  across,
  onTakedown,
  onClose,
}: {
  space: string
  period: TrafficPeriod
  // '' where the organization is not named.
  organizationName: (tenant: string) => string
  manage: boolean
  across: boolean
  onTakedown: (site: PublishSiteTraffic) => void
  onClose: () => void
}) {
  const query = usePublishingSiteTraffic(space)
  const site = query.data
  const missing = query.error instanceof ApiError && query.error.status === 404
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        data-slot="traffic-drawer"
        className="gap-2 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="pr-12">
          <div className="flex min-w-0 items-start gap-2">
            {site && (
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
                <SpaceMark
                  icon={site.icon}
                  className="size-[18px]"
                  fallback={<Globe className="size-[18px] text-muted-foreground/60" strokeWidth={1.5} />}
                />
              </span>
            )}
            <SheetTitle className="min-w-0 wrap-anywhere">{site ? titleOf(site) : td.title}</SheetTitle>
          </div>
          <SheetDescription className="sr-only">{td.title}</SheetDescription>
        </SheetHeader>
        <FormNotice className="mx-4" stale={query.isFetching} attempt={query.errorUpdateCount}>
          {query.isError && !missing ? (
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{td.loadFailed}</span>
              <Button type="button" variant="outline" className="text-foreground" onClick={() => void query.refetch()}>
                {tc.table.retry}
              </Button>
            </span>
          ) : (
            ''
          )}
        </FormNotice>
        {site ? (
          <Body
            site={site}
            period={period}
            organization={organizationName(site.tenant)}
            manage={manage}
            across={across}
            onTakedown={() => onTakedown(site)}
          />
        ) : missing ? (
          <p className="px-4 text-sm text-muted-foreground">{td.notFound}</p>
        ) : query.isError ? null : (
          <div className="space-y-3 px-4" aria-busy="true">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
            <div className="grid grid-cols-2 gap-2">
              {PERIODS.map((p) => (
                <Skeleton key={p} className="h-28" />
              ))}
            </div>
            <Skeleton className="h-56" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
