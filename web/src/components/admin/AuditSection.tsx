import { useEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CircleHelp, Download, Ellipsis, RefreshCw, Trash2 } from 'lucide-react'
import { adminApi, auditQuery, useAuditKinds, useAuditLog, useTenants } from '@/api/admin'
import { useSession } from '@/api/hooks'
import type { AuditCapacity, AuditCategory, AuditFilters, AuditItem } from '@/api/types'
import { ErrorState } from '@/components/common'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FilterChip, TextFilterChip, ToggleChip, type ChipOption } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Skeleton } from '@/components/ui/skeleton'
import { Reveal } from '@/components/ui/motion'
import { useAcrossSite } from './TenantScope'
import { useConsoleScopes } from './ScopeSelector'
import { AuditDrawer, OrgLink } from './AuditDrawer'
import { AddressPlace, PlaceSource } from './AddressPlace'
import { AuditHelpDialog } from './AuditHelp'
import { AuditPurgeDialog } from './AuditPurge'
import { TenantFilter } from './TenantFilter'
import {
  actorOf,
  auditTone,
  categoryLabel,
  groupByDay,
  kindLabel,
  nameIndex,
  orgOf,
  rangeFrom,
  rangeOf,
  rangeOfParam,
  RANGE_PARAM,
  shortId,
  targetOf,
  type AuditRange,
} from './auditView'
import { useFeature } from '@/lib/features'
import { isOn, useWhileClosed } from '@/lib/known'
import { scopeOfClient } from '@/lib/scopedClient'
import { absoluteTime, clockTime } from '@/lib/time'
import { cn } from 'cn'
import { t } from '@/i18n'
import { tsec } from '@/i18n/security'

const ta = tsec.audit

const CATEGORIES: AuditCategory[] = ['security', 'admin', 'data', 'system', 'signins', 'reads', 'downloads', 'api']
const CAPACITIES: AuditCapacity[] = ['site_admin', 'tenant_admin']
// A day, or a time (RFC 3339: the presets send one, and the server takes both).
const DAY = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/

const show = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v))

// A row's detail as short `key=value` pairs; a nested object (what a change was from and to) is flattened one level.
export function detailText(detail: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(detail ?? {})) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v))
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) parts.push(`${k}.${k2}=${show(v2)}`)
    else parts.push(`${k}=${show(v)}`)
  }
  return parts.join(' ')
}

// The filters an address says: the same names as the API's query, so a link reproduces the view. Anything that is not
// a category, a capacity or a day is left out.
export function auditFiltersOf(p: URLSearchParams): AuditFilters {
  const day = (k: string) => (DAY.test(p.get(k) ?? '') ? p.get(k)! : '')
  const capacity = p.get('capacity') as AuditCapacity
  return {
    category: (p.get('category') ?? '').split(',').filter((c): c is AuditCategory => CATEGORIES.includes(c as never)),
    kind: p.get('kind') ?? '',
    user: p.get('user') ?? '',
    actor: p.get('actor') ?? '',
    capacity: CAPACITIES.includes(capacity) ? capacity : '',
    from: day('from'),
    to: day('to'),
    tenant: p.get('tenant') ?? '',
    sensitive: p.get('sensitive') === '1',
  }
}

// How many of the filters below the categories are set (what the "Clear filters" button answers to).
const activeCount = (f: AuditFilters) => [f.kind, f.user, f.actor, f.from, f.to, f.tenant].filter(Boolean).length

const NO_FILTERS: Partial<AuditFilters> = {
  category: [],
  kind: '',
  user: '',
  actor: '',
  capacity: '',
  from: '',
  to: '',
  tenant: '',
  sensitive: false,
}

// The audit log, newest first, as a table under a heading for each day, under one toolbar row: the filters as chips
// (category, sensitive actions, action, target, actor, and the organization for a site administrator), kept in the address,
// and at the right the time range, refresh and a "..." menu (the CSV of what the filters show, the help with what is not
// recorded, and purging for the site). A drawer holds everything a row does.
export function AuditSection() {
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => auditFiltersOf(params), [params])
  // `range` is the preset a change of `from` was made by (kept in the address so a preset stays one); any other change of
  // the days leaves it out, and a change of something else leaves it as it is.
  const set = (patch: Partial<AuditFilters>, range?: AuditRange | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        const merged = { ...auditFiltersOf(prev), ...patch }
        for (const k of ['category', 'kind', 'user', 'actor', 'capacity', 'from', 'to', 'tenant', 'sensitive'])
          next.delete(k)
        for (const [k, v] of auditQuery(merged)) next.set(k, v)
        if (range !== undefined || 'from' in patch || 'to' in patch) next.delete('range')
        if (range) next.set('range', RANGE_PARAM[range])
        return next
      },
      { replace: true },
    )
  const rangeParam = params.get('range')
  // A preset is "the last N" from now: an address that names one (a reload, a shared link) starts it again from now,
  // and so does Refresh, rather than keeping the time it was first pressed at.
  const restart = () => {
    const named = rangeOfParam(rangeParam)
    if (named && !filters.to) set({ from: rangeFrom(named) }, named)
  }
  // Once, when the page opens: later presses set a fresh time themselves.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(restart, [])
  const log = useAuditLog(filters)
  const kinds = useAuditKinds()
  const rows = useMemo(() => log.data?.pages.flatMap((p) => p.items) ?? [], [log.data])
  // Shown once it is known to be on: nothing is offered and then taken away.
  const downloadOn = isOn(useFeature('features.auditDownload'))
  const [menuOpen, setMenuOpen] = useState(false)
  const downloadThere = useWhileClosed(menuOpen, downloadOn)
  // Purging is the site's alone: not in a tenant's scope, whoever is signed in.
  const site = useAcrossSite()
  // The scope of the client the log is read through: the download is the same rows.
  const scope = scopeOfClient(useQueryClient())
  const me = useSession().data?.user
  const count = activeCount(filters)
  const anyFilter = count + filters.category.length + (filters.sensitive ? 1 : 0) > 0
  // What the newest page says of the places, and whether a row shown has one that a source is to be named for.
  const places = log.data?.pages[0]?.places
  const placed = rows.some((r) => r.place && !r.place.private)
  const names = useMemo(() => nameIndex(rows, me ? { id: me.id, name: me.name } : undefined), [rows, me])
  const days = useMemo(() => groupByDay(rows), [rows])
  const [open, setOpen] = useState<AuditItem | null>(null)
  const [purging, setPurging] = useState(false)
  const [helping, setHelping] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const times = useRef<HTMLDivElement>(null)
  const tight = useTight(times)
  const busy = log.isFetching && !log.isPending
  const refresh = () => {
    if (rangeOfParam(rangeParam) && !filters.to) restart()
    else void log.refetch()
  }
  const tenantList = useTenants(site).data
  const tenants = useMemo(() => tenantList ?? [], [tenantList])
  // The organizations the page can name: the site's list, and the scopes the person may enter (an organization's
  // administrator sees its own).
  const scopes = useConsoleScopes().data
  const orgs = useMemo(() => {
    const out = new Map<string, string>()
    for (const sc of scopes ?? []) if (sc.id && sc.name) out.set(sc.id, sc.name)
    for (const x of tenants) out.set(x.id, x.name)
    return out
  }, [scopes, tenants])

  // The kinds of the chosen categories (all of them when none is), in the registry's order.
  const kindOptions = useMemo<ChipOption[]>(() => {
    const out: ChipOption[] = (kinds.data?.categories ?? [])
      .filter((c) => filters.category.length === 0 || filters.category.includes(c.id))
      .flatMap((c) => c.kinds.map((k) => ({ value: k.name, label: kindLabel(k.name), group: categoryLabel(c.id) })))
    if (filters.kind !== '' && !out.some((o) => o.value === filters.kind))
      out.push({ value: filters.kind, label: kindLabel(filters.kind) })
    return out
  }, [kinds.data, filters.category, filters.kind])
  // The category is one chip. A link may name several (`category=security,data`): they are one choice of the chip, which
  // says them all, and a pick of its menu replaces them.
  const categoryValue = filters.category.join(',')
  const categoryOptions = useMemo<ChipOption[]>(() => {
    const out: ChipOption[] = CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))
    if (filters.category.length > 1)
      out.unshift({ value: categoryValue, label: filters.category.map(categoryLabel).join(', ') })
    return out
  }, [filters.category, categoryValue])

  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="audit-log">
      {purging && <AuditPurgeDialog onClose={() => setPurging(false)} />}
      {helping && (
        <AuditHelpDialog
          categories={kinds.data?.categories}
          downloadOn={downloadOn}
          onClose={() => setHelping(false)}
        />
      )}
      <ListToolbar
        active={anyFilter}
        onClear={() => set(NO_FILTERS)}
        trailing={
          <>
            <Range
              ref={times}
              tight={tight}
              filters={filters}
              set={set}
              param={rangeParam}
              asked={customOpen}
              setAsked={setCustomOpen}
            />
            {!tight && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={ta.refresh}
                title={ta.refresh}
                onClick={refresh}
              >
                <RefreshCw aria-hidden="true" className={busy ? 'animate-spin' : ''} />
              </Button>
            )}
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger
                aria-label={ta.moreActions}
                title={ta.moreActions}
                className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }))}
              >
                {tight && busy ? (
                  <RefreshCw aria-hidden="true" className="animate-spin" />
                ) : (
                  <Ellipsis aria-hidden="true" />
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                {tight && (
                  <DropdownMenuItem className="min-h-10" data-slot="audit-refresh" onClick={refresh}>
                    <RefreshCw />
                    {ta.refresh}
                  </DropdownMenuItem>
                )}
                {downloadThere && (
                  <DropdownMenuItem
                    className="min-h-10"
                    data-slot="audit-download"
                    title={ta.downloadHelp}
                    render={<a href={adminApi.auditDownloadUrl(filters, scope)} download />}
                  >
                    <Download />
                    {ta.download}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem className="min-h-10" data-slot="audit-help-open" onClick={() => setHelping(true)}>
                  <CircleHelp />
                  {ta.helpLabel}
                </DropdownMenuItem>
                {site && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="min-h-10"
                      data-slot="audit-purge-open"
                      onClick={() => setPurging(true)}
                    >
                      <Trash2 />
                      {ta.purge.open}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      >
        <FilterChip
          name="category"
          label={ta.category}
          allLabel={ta.allCategories}
          value={categoryValue}
          options={categoryOptions}
          onChange={(v) => set({ category: v ? (v.split(',') as AuditCategory[]) : [] })}
        />
        <ToggleChip
          name="sensitive"
          label={ta.sensitive}
          on={filters.sensitive === true}
          onChange={(on) => set({ sensitive: on })}
        />
        <FilterChip
          name="kind"
          label={ta.action}
          allLabel={ta.allKinds}
          value={filters.kind}
          options={kindOptions}
          onChange={(v) => set({ kind: v })}
        />
        <TextFilterChip
          name="user"
          label={ta.target}
          value={filters.user}
          shown={names.get(filters.user) ?? (filters.user ? shortId(filters.user) : undefined)}
          placeholder={ta.userPlaceholder}
          onChange={(v) => set({ user: v })}
        />
        <TextFilterChip
          name="actor"
          label={ta.actorLabel}
          value={filters.actor}
          shown={names.get(filters.actor) ?? (filters.actor ? shortId(filters.actor) : undefined)}
          placeholder={ta.actorPlaceholder}
          onChange={(v) => set({ actor: v })}
        />
      </ListToolbar>
      {/* Under the toolbar, not among its chips: on a phone they are a strip that scrolls, which would cut the list. */}
      {site && tenants.length > 1 && (
        <TenantFilter
          value={filters.tenant}
          name={tenants.find((x) => x.id === filters.tenant)?.name ?? filters.tenant}
          onPick={(v) => set({ tenant: v })}
        />
      )}
      <Reveal open={!!(customOpen || rangeOf(filters, rangeParam) === 'custom')}>
        {(customOpen || rangeOf(filters, rangeParam) === 'custom') && <Custom filters={filters} set={set} />}
      </Reveal>
      {log.isPending ? (
        <AuditSkeleton />
      ) : log.isError ? (
        <ErrorState
          error={log.error}
          message={t.fmt.labeled(ta.loadFailed, log.error.message)}
          onRetry={() => void log.refetch()}
        />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{anyFilter ? ta.emptyFiltered : ta.empty}</p>
      ) : (
        // In large text its columns are wider than a phone (13rem is the time and the longest words of an action): it
        // scrolls sideways then.
        <div className="grid min-w-0 grid-cols-1 gap-2">
          <div className="overflow-x-auto rounded-lg border">
            <table data-slot="audit-rows" className="w-full min-w-[13rem] table-auto border-collapse text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs font-medium text-muted-foreground">
                <tr className="h-9 pointer-coarse:h-10">
                  <th scope="col" className="w-16 px-3 font-medium max-md:pl-4">
                    {ta.columns.time}
                  </th>
                  <th scope="col" className="hidden px-3 font-medium sm:table-cell">
                    {ta.columns.actor}
                  </th>
                  <th scope="col" className="px-3 font-medium">
                    {ta.columns.action}
                  </th>
                  <th scope="col" className="hidden px-3 font-medium md:table-cell">
                    {ta.columns.target}
                  </th>
                  <th scope="col" className="hidden px-3 font-medium lg:table-cell">
                    {ta.columns.category}
                  </th>
                  <th scope="col" className="hidden px-3 font-medium xl:table-cell">
                    {ta.columns.ip}
                  </th>
                </tr>
              </thead>
              {days.map((d) => (
                <tbody key={d.key || 'unknown'} data-day={d.key} className="divide-y divide-border/60 border-t">
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={6}
                      className="bg-muted/30 px-3 py-1.5 max-md:px-4 text-xs font-medium text-muted-foreground"
                    >
                      {d.label}
                    </th>
                  </tr>
                  {d.rows.map((r) => (
                    <Row key={r.id} r={r} names={names} orgs={orgs} link={site} onOpen={() => setOpen(r)} />
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          {/* Below xl the list shows no address, so no place. */}
          {placed && <PlaceSource source={places?.source} credit={places?.credit} className="hidden xl:block" />}
        </div>
      )}
      {log.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            busy={log.isFetchingNextPage && ta.loading}
            onClick={() => void log.fetchNextPage()}
          >
            {ta.loadMore}
          </Button>
        </div>
      )}
      <AuditDrawer
        row={open}
        names={names}
        orgs={orgs}
        link={site}
        places={places}
        onClose={() => setOpen(null)}
        onOnly={(f) => {
          set(f)
          setOpen(null)
        }}
      />
    </div>
  )
}

// Whether the times, Refresh and the menu are too wide together for one line of the toolbar: Refresh is in the menu then,
// and the times stand closer. What they would take is worked out from their texts, so it does not change with the answer.
function useTight(times: RefObject<HTMLDivElement | null>): boolean {
  const [tight, setTight] = useState(false)
  useEffect(() => {
    const el = times.current
    const tools = el?.parentElement
    const bar = el?.closest<HTMLElement>('[data-slot=list-toolbar]')
    if (!el || !tools || !bar || typeof ResizeObserver !== 'function') return
    // Told at once, before the first paint, and again when the bar or a text (another language, a late font) changes.
    const seen = new ResizeObserver(() => {
      const menu = tools.querySelector<HTMLElement>('[aria-haspopup=menu]')
      if (!menu || bar.clientWidth === 0) return
      const px = (v: string) => parseFloat(v) || 0
      const pad = 1.25 * px(getComputedStyle(document.documentElement).fontSize) // px-2.5 on both sides
      let need = 2 * (menu.offsetWidth + px(getComputedStyle(tools).columnGap)) + 2
      for (const text of el.querySelectorAll<HTMLElement>('button > span')) need += text.scrollWidth + pad + 1
      setTight(need > bar.clientWidth)
    })
    seen.observe(bar)
    seen.observe(el)
    return () => seen.disconnect()
  }, [times])
  return tight
}

// The time as presets (24 hours, 7 days, 30 days) and "Custom", which shows the two dates. The filters' days stay the
// source of truth: a preset is only a way to set `from`, and an address with its own days opens on Custom.
function Range({
  ref,
  tight,
  filters,
  set,
  param,
  asked,
  setAsked,
}: {
  ref: Ref<HTMLDivElement>
  tight: boolean
  filters: AuditFilters
  set: (p: Partial<AuditFilters>, range?: AuditRange | null) => void
  param: string | null
  asked: boolean
  setAsked: (v: boolean) => void
}) {
  const range = rangeOf(filters, param)
  const custom = range === 'custom' || asked
  const pick = (r: AuditRange) => {
    setAsked(false)
    if (range === r) set({ from: '', to: '' })
    else set({ from: rangeFrom(r), to: '' }, r)
  }
  const btn = (pressed: boolean) =>
    `h-full min-w-0 max-sm:flex-1 ${tight ? 'px-2' : 'px-2.5'} text-sm outline-none transition-colors first:rounded-l-full last:rounded-r-full focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit-y ${pressed ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`
  return (
    <div
      ref={ref}
      role="group"
      aria-label={ta.range}
      data-slot="audit-range"
      data-tools-start=""
      className="inline-flex h-8 max-w-full pointer-coarse:h-9 divide-x rounded-full border max-sm:flex-1 sm:phone:mr-auto"
    >
      {(['h24', 'd7', 'd30'] as const).map((r) => (
        <button
          key={r}
          type="button"
          data-range={r}
          aria-pressed={range === r}
          className={btn(range === r)}
          onClick={() => pick(r)}
        >
          <span className="block truncate">{ta.ranges[r]}</span>
        </button>
      ))}
      <button
        type="button"
        data-range="custom"
        aria-pressed={custom}
        className={btn(custom)}
        onClick={() => {
          // From a preset, Custom keeps the days it set (as a custom range); with no days it opens the two empty dates.
          // It never throws days away: the pressed preset, or "Clear filters", does that.
          if (range === '') setAsked(!asked)
          else {
            setAsked(false)
            if (range !== 'custom') set({}, null)
          }
        }}
      >
        <span className="block truncate">{ta.ranges.custom}</span>
      </button>
    </div>
  )
}

// The two dates of a custom range.
function Custom({ filters, set }: { filters: AuditFilters; set: (p: Partial<AuditFilters>) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-3" data-slot="audit-custom-range">
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="audit-from">{ta.from}</Label>
        <Input
          id="audit-from"
          type="date"
          className="h-8 w-44"
          value={filters.from.slice(0, 10)}
          max={filters.to.slice(0, 10) || undefined}
          onChange={(e) => set({ from: e.target.value })}
        />
      </div>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="audit-to">{ta.to}</Label>
        <Input
          id="audit-to"
          type="date"
          className="h-8 w-44"
          value={filters.to.slice(0, 10)}
          min={filters.from.slice(0, 10) || undefined}
          onChange={(e) => set({ to: e.target.value })}
        />
      </div>
      <p className="pb-1.5 text-xs text-muted-foreground" data-slot="audit-custom-hint">
        {ta.customHint}
      </p>
    </div>
  )
}

// A table of the shape the rows will have while they load: the header, and rows of the height a row has.
function AuditSkeleton() {
  return (
    <div data-slot="audit-skeleton" aria-busy="true" className="grid min-w-0 grid-cols-1 gap-2">
      <div className="overflow-hidden rounded-lg border">
        <span role="status" className="sr-only">
          {ta.loading}
        </span>
        <div className="h-9 border-b bg-muted/40 pointer-coarse:h-10" />
        <div className="divide-y divide-border/60">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex h-11 items-center gap-4 px-3 max-md:px-4 sm:h-10">
              <Skeleton className="h-3.5 w-12 shrink-0" />
              <Skeleton className="hidden h-3.5 w-24 shrink-0 sm:block" />
              <Skeleton className="h-3.5 w-40 max-w-full min-w-0 flex-1 sm:flex-none" />
              <Skeleton className="hidden h-3.5 w-28 shrink-0 md:block" />
            </div>
          ))}
        </div>
      </div>
      {/* The line of the places' source. */}
      <div className="hidden h-4 xl:block" />
    </div>
  )
}

// One row. The whole row opens the drawer (a click anywhere), and the action's name is a button, so the keyboard can too.
// Under 640px the actor and the target move under the action's name; the category and the address wait for room (they
// are in the drawer).
function Row({
  r,
  names,
  orgs,
  link,
  onOpen,
}: {
  r: AuditItem
  names: ReadonlyMap<string, string>
  orgs: ReadonlyMap<string, string>
  // Whether an organization is linked to its page (the site's console has one).
  link: boolean
  onOpen: () => void
}) {
  const tone = auditTone(r)
  const actor = actorOf(r, names)
  const target = targetOf(r, orgs)
  const org = link ? orgOf(r) : ''
  const label = kindLabel(r.kind)
  const mono = actor.kind === 'id' ? 'font-mono text-xs' : ''
  return (
    <tr
      className="cursor-pointer transition-colors hover:bg-muted/40"
      data-audit={r.id}
      data-category={r.category}
      data-tone={tone}
      onClick={onOpen}
    >
      <td className="px-3 py-2.5 align-top whitespace-nowrap max-md:pl-4 pointer-coarse:py-3 text-muted-foreground">
        <time dateTime={r.at} title={absoluteTime(r.at)}>
          {clockTime(new Date(r.at))}
        </time>
      </td>
      <td className="hidden max-w-48 px-3 py-2.5 align-top pointer-coarse:py-3 sm:table-cell">
        <span
          className={`block truncate ${mono} ${actor.kind === 'none' ? 'text-muted-foreground' : ''}`}
          title={actor.title}
          data-actor={actor.kind}
        >
          {actor.text}
        </span>
      </td>
      <th scope="row" className="min-w-0 max-sm:w-full max-sm:max-w-0 px-3 py-2.5 text-left align-top font-normal">
        <button
          type="button"
          aria-label={ta.drawer.open(label)}
          className="-my-2.5 flex min-h-10 w-full min-w-0 items-start gap-2 rounded-sm py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11 pointer-coarse:py-3"
        >
          {tone !== 'neutral' && (
            <span
              aria-hidden="true"
              className={`mt-1.5 size-2 shrink-0 rounded-full ${tone === 'danger' ? 'bg-danger' : 'bg-warning'}`}
            />
          )}
          <span className="min-w-0">
            <span className="block font-medium break-words" data-slot="audit-kind">
              {label}
            </span>
            {tone !== 'neutral' && (
              <span className="sr-only">{tone === 'danger' ? ta.toneDanger : ta.toneWarning}</span>
            )}
            <span className="mt-0.5 block truncate text-xs text-muted-foreground sm:hidden">
              {[actor.kind === 'none' ? '' : actor.text, target].filter(Boolean).join(' → ')}
            </span>
          </span>
        </button>
      </th>
      <td className="hidden max-w-48 px-3 py-2.5 align-top md:table-cell">
        <span className="block truncate" title={target}>
          {org && target ? (
            <OrgLink id={org} name={target} />
          ) : (
            target || <span className="text-muted-foreground">{'—'}</span>
          )}
        </span>
      </td>
      <td className="hidden px-3 py-2.5 align-top whitespace-nowrap text-muted-foreground lg:table-cell">
        {categoryLabel(r.category)}
      </td>
      <td className="hidden px-3 py-2.5 align-top whitespace-nowrap text-muted-foreground xl:table-cell">
        <AddressPlace ip={r.ip} place={r.place} />
      </td>
    </tr>
  )
}
