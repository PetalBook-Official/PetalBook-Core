import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ChevronRight, CircleCheck } from 'lucide-react'
import type { Dashboard, DashboardItem, DashboardRef } from '@/api/types'
import { useSession } from '@/api/hooks'
import { Badge } from '@/components/ui/badge'
import { Rows } from '@/components/ui/motion'
import { can } from '@/lib/access'
import { tc } from '@/i18n/console'
import { relativeTime } from '@/lib/time'
import { useAdminPaths } from '../TenantScope'
import { StatusBadge } from '../StatusBadge'
import { absoluteDay, countText } from './format'
import { HomeCard } from './HomeCard'
import { rowPath, viewAllKey, viewAllPath } from './kindLinks'
import { bySeverity, knownAttention, SEVERITIES, SEVERITY_UI, severityOf, type Severity } from './severity'
import { PILL, PILL_GROUP } from '@/lib/density'

const td = tc.dashboard.attention
const detailOf = (d: string): string => (td.detail as Record<string, string>)[d] ?? d

// What a sample is called: the mail check's name is a key for which of the senders failed.
const nameOf = (kind: DashboardItem['kind'], r: DashboardRef): string =>
  kind === 'mailNotSent' ? detailOf(r.name) : r.name

function when(kind: DashboardItem['kind'], at: string): string {
  return kind === 'certificateExpiring' || kind === 'tokenExpiring'
    ? td.endsOn(absoluteDay(at.slice(0, 10)))
    : relativeTime(at)
}

// Where a sample is, what is wrong with it and since when: "in Acme · sign-in failed · 2 days ago". The tenant is named
// across the site only.
function facts(kind: DashboardItem['kind'], r: DashboardRef, site: boolean): string[] {
  return [
    site && r.tenant ? td.in(r.tenant.name) : '',
    r.detail ? detailOf(r.detail) : '',
    r.at ? when(kind, r.at) : '',
  ].filter(Boolean)
}

// The one muted line under a row's title: the one sample in full, or the first few names and how many more there are.
// Every sample is in the expanded row.
const NAMES = 3
function summary(it: DashboardItem, site: boolean): string {
  if (it.sample.length === 0) return ''
  if (it.sample.length === 1 && it.count <= 1) {
    const r = it.sample[0]
    return [nameOf(it.kind, r), ...facts(it.kind, r, site)].join(' · ')
  }
  const shown = it.sample.slice(0, NAMES)
  const rest = it.count - shown.length
  return [...shown.map((r) => nameOf(it.kind, r)), ...(rest > 0 ? [td.moreRows(countText(rest, it.more))] : [])].join(
    ' · ',
  )
}

// The muted line of a kind that is not known: a few names, and how many more. Details and times are codes and dates
// whose meaning is not known here.
function otherLine(it: DashboardItem, site: boolean): string {
  const names = it.sample
    .map((r) => r.name)
    .filter(Boolean)
    .slice(0, NAMES)
  if (names.length === 0) return ''
  const tenant = site && it.sample.length === 1 ? it.sample[0].tenant : undefined
  const rest = it.count - names.length
  return [...names, tenant ? td.in(tenant.name) : '', rest > 0 ? td.moreRows(countText(rest, it.more)) : '']
    .filter(Boolean)
    .join(' · ')
}

function Sample({
  kind,
  r,
  to,
  site,
}: {
  kind: DashboardItem['kind']
  r: DashboardRef
  to: string | null
  site: boolean
}) {
  const parts = facts(kind, r, site)
  const body = (
    <>
      <span className="min-w-0 font-medium break-words">{nameOf(kind, r)}</span>
      {parts.length > 0 && (
        <span className="min-w-0 text-xs break-words text-muted-foreground">{parts.join(' · ')}</span>
      )}
    </>
  )
  const cls = 'flex min-h-11 min-w-0 flex-col justify-center rounded-md px-2 py-1 text-sm md:min-h-9'
  return (
    <li>
      {to === null ? (
        <div className={cls} data-slot="attention-row">
          {body}
        </div>
      ) : (
        <Link
          to={to}
          className={`${cls} outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50`}
          data-slot="attention-row"
        >
          {body}
        </Link>
      )}
    </li>
  )
}

// One kind that has something: a bar in the color of its severity, the severity as a badge (an icon and its word, never
// the color alone), the title, the count, one muted line from the samples, and a link to the list for whom may open it.
// The row opens (a disclosure button) to every sample, each a link to where it is.
function Row({
  it,
  all,
  site,
  to,
}: {
  it: DashboardItem
  all: string | null
  site: boolean
  to: (id: string) => string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const sev = severityOf(it.kind)
  const ui = SEVERITY_UI[sev]
  // Of an unknown kind a sentence and a few names are shown: nothing to open, nowhere to go.
  const known = knownAttention(it.kind)
  const title = known ? td.kinds[it.kind] : td.other
  const line = known ? summary(it, site) : otherLine(it, site)
  const expandable = known && it.sample.length > 0
  const head = (
    <>
      {expandable ? (
        <ChevronRight
          className={`mt-1 @min-[36rem]/body:mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-base ease-move ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      ) : (
        <span className="size-4 shrink-0" aria-hidden="true" />
      )}
      <span className="grid min-w-0 justify-items-start gap-1 @min-[36rem]/body:flex @min-[36rem]/body:items-center @min-[36rem]/body:gap-x-2 pointer-coarse:flex pointer-coarse:flex-wrap pointer-coarse:items-center pointer-coarse:gap-x-2">
        <StatusBadge tone={ui.tone} icon={ui.icon} data-slot="severity">
          {td.severity[sev]}
        </StatusBadge>
        <span className="min-w-0 text-sm font-medium break-words">
          {title}
          {/* A no-break space keeps the count with the last word of the title. */}
          {'\u00a0'}
          <Badge variant="outline" className="inline-flex align-middle tabular-nums" data-slot="attention-count">
            {countText(it.count, it.more)}
          </Badge>
        </span>
      </span>
    </>
  )
  const headCls =
    'grid min-h-11 min-w-0 grid-cols-[1rem_minmax(0,1fr)] content-center items-start gap-x-2 py-2.5 text-left md:min-h-9 md:@min-[36rem]/body:py-1.5'
  return (
    <li
      data-kind={it.kind}
      data-severity={sev}
      data-slot="attention-item"
      className={`min-w-0 border-l-4 ${ui.bar} px-3 pt-1 pb-1.5 max-md:px-4 forced-colors:border-l-[CanvasText]`}
    >
      <div className="grid min-w-0 grid-cols-1 gap-x-2 @min-[32rem]/body:grid-cols-[minmax(0,1fr)_auto]">
        {expandable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
            className={`${headCls} rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
            data-slot="attention-toggle"
          >
            {head}
          </button>
        ) : (
          <div className={headCls}>{head}</div>
        )}
        {line && !open && (
          <p
            className="min-w-0 pb-1 pl-6 text-xs break-words text-muted-foreground @min-[32rem]/body:pb-2"
            data-slot="attention-line"
          >
            {line}
          </p>
        )}
        {all !== null && (
          // Under the muted line where the card is narrow, at the right of the title where it is wide.
          <Link
            to={all}
            className="ml-4 touch-hit-y inline-flex w-fit pointer-fine:min-h-11 pointer-fine:md:min-h-9 pointer-coarse:mt-1 pointer-coarse:h-9 items-center gap-1 rounded-md px-2 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 @min-[32rem]/body:col-start-2 @min-[32rem]/body:row-start-1 @min-[32rem]/body:ml-0 @min-[32rem]/body:self-start"
            data-slot="view-all"
          >
            {it.count > it.sample.length ? td.viewAll : td.review}
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        )}
      </div>
      {expandable && (
        <ul id={id} hidden={!open} className="pb-fade grid gap-0.5 pb-1 pl-4" data-slot="attention-samples">
          {open &&
            it.sample.map((r) => (
              <Sample key={r.id} kind={it.kind} r={r} site={site} to={all === null ? null : to(r.id)} />
            ))}
        </ul>
      )}
    </li>
  )
}

function Chip({
  on,
  onClick,
  filter,
  children,
}: {
  on: boolean
  onClick: () => void
  filter: string
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-filter={filter}
      className={`${PILL} inline-flex items-center rounded-full border px-3 text-xs font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-fine:min-h-11 pointer-fine:md:min-h-8 ${on ? 'border-foreground/40 bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60'}`}
    >
      {children}
    </button>
  )
}

// What needs acting on, as one list graded by severity (critical, warning, notice; inside a grade the server's order), with
// chips that narrow it to one grade. With nothing, one quiet line and a muted list of what was looked at (so it never
// claims more than the caller may check).
export function Attention({ data }: { data: Dashboard }) {
  const { path } = useAdminPaths()
  const me = useSession().data?.user
  const [filter, setFilter] = useState<Severity | 'all'>('all')
  const site = data.scope === 'site'
  const { items, checked } = data.attention
  const names = checked.filter(knownAttention).map((k) => td.kinds[k])
  if (names.length < checked.length) names.push(td.otherItems)
  const sorted = bySeverity(items)
  const n = (s: Severity) => sorted.filter((it) => severityOf(it.kind) === s).length
  // A filter whose grade has since emptied (the data was refreshed) shows everything.
  const chips = SEVERITIES.filter((s) => n(s) > 0).length > 1
  const shown = filter === 'all' || n(filter) === 0 ? sorted : sorted.filter((it) => severityOf(it.kind) === filter)
  return (
    <HomeCard id="home-attention" slot="home-attention" title={td.title} help={td.help} flush>
      {items.length === 0 ? (
        <div data-slot="attention-quiet" className="flex min-w-0 flex-col gap-1.5 p-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
            {checked.length === 0 ? td.checkedNothing : td.nothing}
          </p>
          {names.length > 0 && (
            <p className="text-xs break-words text-muted-foreground" data-slot="attention-checked">
              {td.checked(names.join(' · '))}
            </p>
          )}
        </div>
      ) : (
        <>
          {chips && (
            <div className="min-w-0 p-4" data-slot="attention-chips">
              <div
                role="group"
                aria-label={td.filterLabel}
                className={`flex min-w-0 flex-wrap gap-2 ${PILL_GROUP}`}
                data-slot="attention-filter"
              >
                <Chip on={shown === sorted} filter="all" onClick={() => setFilter('all')}>
                  {`${td.filterAll} ${sorted.length}`}
                </Chip>
                {SEVERITIES.filter((s) => n(s) > 0).map((s) => (
                  <Chip key={s} on={shown !== sorted && filter === s} filter={s} onClick={() => setFilter(s)}>
                    {`${td.severity[s]} ${n(s)}`}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {/* The list runs edge to edge: under the chips it has a rule over it, and without them it is the card's first block. */}
          <Rows
            className={`grid min-w-0 divide-y divide-border/60 ${chips ? 'border-t' : ''}`}
            data-slot="attention-list"
          >
            {shown.map((it) => (
              // The list is linked only for whom may open it.
              <Row
                key={it.kind}
                it={it}
                site={site}
                all={
                  knownAttention(it.kind) && can(me, viewAllKey(it.kind, site))
                    ? viewAllPath(it.kind, site, path)
                    : null
                }
                to={(id) => rowPath(it.kind, id, site, path)}
              />
            ))}
          </Rows>
        </>
      )}
    </HomeCard>
  )
}
