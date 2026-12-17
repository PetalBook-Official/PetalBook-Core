import { TableSkeleton } from '@/components/skeletons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Download, Ellipsis, RefreshCw, Trash2 } from 'lucide-react'
import { adminApi, auditQuery, useAuditKinds, useAuditLog, useTenants } from '@/api/admin'
import { useSession } from '@/api/hooks'
import type { AuditCapacity, AuditCategory, AuditFilters, AuditItem } from '@/api/types'
import { ErrorState } from '@/components/common'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FilterChip, TextFilterChip, type ChipOption } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { rowMenuTrigger } from '@/components/ui/data-table'
import { scrollFadeClass, useScrollFade } from '@/components/ui/scroll-fade'
import { AdminPageActions } from './AdminPageHeader'
import { useAcrossSite } from './TenantScope'
import { AuditDrawer } from './AuditDrawer'
import { AuditPurgeDialog } from './AuditPurge'
import {
  actorOf,
  auditTone,
  categoryLabel,
  groupByDay,
  kindLabel,
  nameIndex,
  rangeFrom,
  rangeOf,
  rangeOfParam,
  RANGE_PARAM,
  shortId,
  targetOf,
  type AuditRange,
} from './auditView'
import { useFeature } from '@/lib/features'
import { scopeOfClient } from '@/lib/scopedClient'
import { absoluteTime, clockTime } from '@/lib/time'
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

// The audit log, newest first, as a table under a heading for each day: category chips, filters (action, target, actor,
// time, and the organisation for a site administrator) kept in the address, a CSV download of what they show, and a drawer
// with everything a row holds. Purging is in the "..." menu of the page header.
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
  const downloadOn = useFeature('features.auditDownload') === true
  // Purging is the site's alone: not in a tenant's scope, whoever is signed in.
  const site = useAcrossSite()
  // The scope of the client the log is read through: the download is the same rows.
  const scope = scopeOfClient(useQueryClient())
  const me = useSession().data?.user
  const count = activeCount(filters)
  const anyFilter = count + filters.category.length + (filters.sensitive ? 1 : 0) > 0
  const names = useMemo(() => nameIndex(rows, me ? { id: me.id, name: me.name } : undefined), [rows, me])
  const days = useMemo(() => groupByDay(rows), [rows])
  const [open, setOpen] = useState<AuditItem | null>(null)
  const [purging, setPurging] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const tenants = useTenants(site).data ?? []

  // The kinds of the chosen categories (all of them when none is), in the registry's order.
  const kindOptions = useMemo<ChipOption[]>(() => {
    const out: ChipOption[] = (kinds.data?.categories ?? [])
      .filter((c) => filters.category.length === 0 || filters.category.includes(c.id))
      .flatMap((c) => c.kinds.map((k) => ({ value: k.name, label: kindLabel(k.name), group: categoryLabel(c.id) })))
    if (filters.kind !== '' && !out.some((o) => o.value === filters.kind))
      out.push({ value: filters.kind, label: kindLabel(filters.kind) })
    return out
  }, [kinds.data, filters.category, filters.kind])

  return (
    <div className="min-w-0 space-y-4" data-slot="audit-log">
      {site && (
        <AdminPageActions>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={ta.moreActions} className={`${rowMenuTrigger} border`}>
              <Ellipsis className="size-4" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem className="min-h-10" data-slot="audit-purge-open" onClick={() => setPurging(true)}>
                <Trash2 />
                {ta.purge.open}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </AdminPageActions>
      )}
      {purging && <AuditPurgeDialog onClose={() => setPurging(false)} />}
      <Chips filters={filters} set={set} infos={kinds.data?.categories} />
      <ListToolbar
        help={<p>{ta.help}</p>}
        active={anyFilter}
        onClear={() => set(NO_FILTERS)}
        trailing={
          <>
            <Range filters={filters} set={set} param={rangeParam} asked={customOpen} setAsked={setCustomOpen} />
            <Button
              type="button"
              variant="ghost"
              className="size-10 px-0"
              aria-label={ta.refresh}
              title={ta.refresh}
              onClick={() => {
                if (rangeOfParam(rangeParam) && !filters.to) restart()
                else void log.refetch()
              }}
            >
              <RefreshCw aria-hidden="true" className={log.isFetching && !log.isPending ? 'animate-spin' : ''} />
            </Button>
            {downloadOn && (
              <a
                href={adminApi.auditDownloadUrl(filters, scope)}
                download
                title={ta.downloadHelp}
                aria-label={ta.download}
                className={buttonVariants({ variant: 'ghost', className: 'h-10 px-2.5' })}
                data-slot="audit-download"
              >
                <Download aria-hidden="true" />
                <span className="hidden sm:inline">{ta.download}</span>
              </a>
            )}
          </>
        }
      >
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
        {site && tenants.length > 1 && (
          <FilterChip
            name="tenant"
            label={ta.tenant}
            allLabel={ta.allTenants}
            value={filters.tenant}
            options={tenants.map((x) => ({ value: x.id, label: x.name }))}
            onChange={(v) => set({ tenant: v })}
          />
        )}
      </ListToolbar>
      {(customOpen || rangeOf(filters, rangeParam) === 'custom') && <Custom filters={filters} set={set} />}
      {log.isPending ? (
        <TableSkeleton toolbar={false} rows={6} columns={5} sortable={false} />
      ) : log.isError ? (
        <ErrorState message={t.fmt.labelled(ta.loadFailed, log.error.message)} onRetry={() => void log.refetch()} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {count + filters.category.length > 0 ? ta.emptyFiltered : ta.empty}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <table data-slot="audit-rows" className="w-full table-auto border-collapse text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-16 px-3 py-2 font-medium">
                  {ta.columns.time}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">
                  {ta.columns.actor}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {ta.columns.action}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">
                  {ta.columns.target}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium lg:table-cell">
                  {ta.columns.category}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium xl:table-cell">
                  {ta.columns.ip}
                </th>
              </tr>
            </thead>
            {days.map((d) => (
              <tbody key={d.key || 'unknown'} data-day={d.key} className="divide-y border-t">
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={6}
                    className="bg-muted/30 px-3 py-1.5 text-xs font-medium text-muted-foreground"
                  >
                    {d.label}
                  </th>
                </tr>
                {d.rows.map((r) => (
                  <Row key={r.id} r={r} names={names} onOpen={() => setOpen(r)} />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {log.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={log.isFetchingNextPage}
            onClick={() => void log.fetchNextPage()}
          >
            {log.isFetchingNextPage ? ta.loading : ta.loadMore}
          </Button>
        </div>
      )}
      {downloadOn && (
        <p className="text-xs text-muted-foreground" data-slot="audit-download-note">
          {ta.downloadNote}
        </p>
      )}
      <AuditDrawer
        row={open}
        names={names}
        onClose={() => setOpen(null)}
        onOnly={(f) => {
          set(f)
          setOpen(null)
        }}
      />
    </div>
  )
}

// The time as presets (24 hours, 7 days, 30 days) and "Custom", which shows the two dates. The filters' days stay the
// source of truth: a preset is only a way to set `from`, and an address with its own days opens on Custom.
function Range({
  filters,
  set,
  param,
  asked,
  setAsked,
}: {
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
    `h-8 pointer-coarse:h-9 px-3 text-sm outline-none transition-colors first:rounded-l-lg last:rounded-r-lg focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit-y ${pressed ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`
  return (
    <div role="group" aria-label={ta.range} data-slot="audit-range" className="inline-flex divide-x rounded-lg border">
      {(['h24', 'd7', 'd30'] as const).map((r) => (
        <button
          key={r}
          type="button"
          data-range={r}
          aria-pressed={range === r}
          className={btn(range === r)}
          onClick={() => pick(r)}
        >
          {ta.ranges[r]}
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
        {ta.ranges.custom}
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
          className="h-10 w-44"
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
          className="h-10 w-44"
          value={filters.to.slice(0, 10)}
          min={filters.from.slice(0, 10) || undefined}
          onChange={(e) => set({ to: e.target.value })}
        />
      </div>
      <p className="pb-2.5 text-xs text-muted-foreground" data-slot="audit-custom-hint">
        {ta.customHint}
      </p>
    </div>
  )
}

// The categories as a strip of toggles, scrolling sideways without a bar where it does not fit (its edges fade). An
// optional category that is off says so: nothing is being written to it.
function Chips({
  filters,
  set,
  infos,
}: {
  filters: AuditFilters
  set: (p: Partial<AuditFilters>) => void
  infos: { id: AuditCategory; on: boolean; setting: string | null }[] | undefined
}) {
  const strip = useRef<HTMLDivElement>(null)
  useScrollFade(strip)
  const toggle = (c: AuditCategory) =>
    set({ category: filters.category.includes(c) ? filters.category.filter((x) => x !== c) : [...filters.category, c] })
  const sensitive = filters.sensitive === true
  return (
    <div className="min-w-0" role="group" aria-label={ta.categoriesLabel} data-slot="audit-categories">
      <div ref={strip} className={`${scrollFadeClass} -mx-1 flex gap-2 px-1 py-1`}>
        <Button
          type="button"
          size="sm"
          variant={filters.category.length === 0 ? 'default' : 'outline'}
          aria-pressed={filters.category.length === 0}
          className="h-10 shrink-0 lg:h-8"
          data-category=""
          onClick={() => set({ category: [] })}
        >
          {ta.allCategories}
        </Button>
        {CATEGORIES.map((c) => {
          const info = infos?.find((i) => i.id === c)
          const off = info !== undefined && !info.on
          const pressed = filters.category.includes(c)
          return (
            <Button
              key={c}
              type="button"
              size="sm"
              variant={pressed ? 'default' : 'outline'}
              aria-pressed={pressed}
              title={off && info.setting ? ta.categoryOffHint(info.setting) : undefined}
              className="h-10 shrink-0 lg:h-8"
              data-category={c}
              data-off={off ? '' : undefined}
              onClick={() => toggle(c)}
            >
              {ta.categories[c]}
              {off && <span className="text-xs font-normal opacity-70">{ta.categoryOff}</span>}
            </Button>
          )
        })}
        {/* The sensitive actions, across the categories: what the home's "View all" opens. */}
        <Button
          type="button"
          size="sm"
          variant={sensitive ? 'default' : 'outline'}
          aria-pressed={sensitive}
          className="h-10 shrink-0 lg:h-8"
          data-filter="sensitive"
          onClick={() => set({ sensitive: !sensitive })}
        >
          {ta.sensitive}
        </Button>
      </div>
    </div>
  )
}

// One row. The whole row opens the drawer (a click anywhere), and the action's name is a button, so the keyboard can too.
// Under 640px the actor and the target move under the action's name; the category and the address wait for room (they
// are in the drawer).
function Row({ r, names, onOpen }: { r: AuditItem; names: ReadonlyMap<string, string>; onOpen: () => void }) {
  const tone = auditTone(r)
  const actor = actorOf(r, names)
  const target = targetOf(r)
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
      <td className="px-3 py-2.5 align-top whitespace-nowrap text-muted-foreground">
        <time dateTime={r.at} title={absoluteTime(r.at)}>
          {clockTime(new Date(r.at))}
        </time>
      </td>
      <td className="hidden max-w-48 px-3 py-2.5 align-top sm:table-cell">
        <span
          className={`block truncate ${mono} ${actor.kind === 'none' ? 'text-muted-foreground' : ''}`}
          title={actor.title}
          data-actor={actor.kind}
        >
          {actor.text}
        </span>
      </td>
      <th scope="row" className="min-w-0 px-3 py-2.5 text-left align-top font-normal">
        <button
          type="button"
          aria-label={ta.drawer.open(label)}
          className="-my-2.5 flex min-h-11 w-full min-w-0 items-start gap-2 rounded-sm py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-10"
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
          {target || <span className="text-muted-foreground">{'—'}</span>}
        </span>
      </td>
      <td className="hidden px-3 py-2.5 align-top whitespace-nowrap text-muted-foreground lg:table-cell">
        {categoryLabel(r.category)}
      </td>
      <td className="hidden px-3 py-2.5 align-top font-mono text-xs break-all whitespace-nowrap text-muted-foreground xl:table-cell">
        {r.ip}
      </td>
    </tr>
  )
}
