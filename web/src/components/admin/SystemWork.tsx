import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CircleCheck } from 'lucide-react'
import type { PeriodicWork, ServerWork, WorkItem, WorkKind, WorkQueue } from '@/api/types'
import { Rows } from '@/components/ui/motion'
import { adminPath } from '@/lib/urls'
import { absoluteTime, momentText, relativeTime } from '@/lib/time'
import { tip } from '@/i18n/ipPlaces'
import { tss } from '@/i18n/systemStatus'
import { countText } from './home/format'
import { cardLinkClass, HomeCard } from './home/HomeCard'
import { SEVERITY_UI, type Severity } from './home/severity'
import { StatusBadge, type StatusTone } from './StatusBadge'
import { StatusDot } from './StatusDot'
import { tc } from '@/i18n/console'

// The queues and the work the server does by itself (GET /api/admin/status/work), and what of the two needs a look.
// Everything here is only shown: nothing is started, stopped or emptied from it.

const word = (map: object, key: string): string =>
  Object.hasOwn(map, key) ? (map as Record<string, string>)[key] : key

export function spanText(seconds: number): string {
  const s = Math.floor(seconds)
  if (s < 1) return tss.span.under
  if (s < 60) return tss.span.seconds(s)
  if (s < 3600) return tss.span.minutes(Math.floor(s / 60))
  if (s < 86_400) return tss.span.hours(Math.floor(s / 3600))
  return tss.span.days(Math.floor(s / 86_400))
}

// --- what needs a look ---

const SEVERITY: Record<WorkKind, Severity> = {
  storageCritical: 'critical',
  mailFailing: 'critical',
  restoreHeld: 'warning',
  queueSlow: 'warning',
  workFailed: 'warning',
  workLate: 'warning',
  serverJobsFailed: 'warning',
  jobsFailed: 'warning',
}
const known = (k: string): k is WorkKind => Object.hasOwn(SEVERITY, k)

// Where a thing is handled; null when the page itself has all there is.
function pathOf(it: WorkItem): string | null {
  switch (it.kind) {
    case 'storageCritical':
      return adminPath('storage', 'manage')
    case 'mailFailing':
      return adminPath('mail', 'mail')
    case 'jobsFailed':
      return `${adminPath('status', 'jobs')}?state=trouble`
    case 'queueSlow':
      // The server's own jobs are in no list.
      if (it.key === 'other') return null
      return it.key === 'mail' ? adminPath('mail', 'mail') : `${adminPath('status', 'jobs')}?state=queued`
    case 'workFailed':
    case 'workLate':
      return it.key === 'addresses' ? `${adminPath('audit', 'places')}` : null
    default:
      return null
  }
}

function lineOf(it: WorkItem, work: ServerWork): string {
  const ta = tss.attention
  switch (it.kind) {
    case 'restoreHeld':
      return it.at ? ta.held(absoluteTime(it.at)) : ''
    case 'storageCritical':
      return ta.storage
    case 'mailFailing':
      return [it.count ? ta.mailFailed(it.count) : '', it.message ?? ''].filter(Boolean).join(' · ')
    case 'queueSlow': {
      const wait = work.queues.find((q) => q.key === it.key)?.waitSeconds
      return wait == null ? '' : ta.waited(spanText(wait))
    }
    case 'workFailed':
      return errorOf(work.periodic.find((p) => p.key === it.key))
    case 'workLate':
      return it.at ? ta.due(momentText(it.at)) : ''
    case 'serverJobsFailed':
    case 'jobsFailed':
      return [ta.jobs(countText(it.count ?? 0, it.more ?? false)), it.message].filter(Boolean).join(' · ')
    default:
      return ''
  }
}

function titleOf(it: WorkItem): string {
  const ta = tss.attention
  if (!known(it.kind)) return ta.other
  const kind = ta.kinds[it.kind]
  if (!it.key) return kind
  return ta.of(kind, word(it.kind === 'queueSlow' ? tss.queues.names : tss.work.names, it.key))
}

export function WorkAttention({ work }: { work: ServerWork }) {
  const ta = tss.attention
  const { items, checked } = work.attention
  const rank = (it: WorkItem) => (known(it.kind) && SEVERITY[it.kind] === 'critical' ? 0 : 1)
  const sorted = [...items].sort((a, b) => rank(a) - rank(b))
  return (
    <HomeCard id="work-attention" slot="work-attention" title={ta.title} flush>
      {items.length === 0 ? (
        <div className="flex min-w-0 flex-col gap-1.5 p-4" data-slot="work-quiet">
          <p className="flex items-center gap-2 text-sm font-medium">
            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
            {ta.nothing}
          </p>
          <p className="text-xs break-words text-muted-foreground" data-slot="work-checked">
            {ta.checked(
              checked
                .filter(known)
                .map((k) => ta.kinds[k])
                .join(' · '),
            )}
          </p>
        </div>
      ) : (
        <Rows className="grid min-w-0 divide-y divide-border/60" data-slot="work-items">
          {sorted.map((it) => {
            const sev = known(it.kind) ? SEVERITY[it.kind] : 'info'
            const ui = SEVERITY_UI[sev]
            const line = lineOf(it, work)
            const to = pathOf(it)
            return (
              <li
                key={`${it.kind}:${it.key ?? ''}`}
                data-kind={it.kind}
                data-key={it.key}
                className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-l-4 ${ui.bar} px-3 py-2.5 forced-colors:border-l-[CanvasText]`}
              >
                <StatusBadge tone={ui.tone} icon={ui.icon}>
                  {tc.dashboard.attention.severity[sev]}
                </StatusBadge>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium break-words">{titleOf(it)}</p>
                  {line && <p className="line-clamp-3 text-xs break-words text-muted-foreground">{line}</p>}
                </div>
                {to && (
                  <Link to={to} className={cardLinkClass}>
                    {ta.review}
                    <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                  </Link>
                )}
              </li>
            )
          })}
        </Rows>
      )}
    </HomeCard>
  )
}

// --- a table of figures: a table where the card is wide; in a narrow one a list, each row its name and state and one
// muted line of its facts, as the cards of the console's lists are ---

interface Col<T> {
  id: string
  header: string
  cell: (row: T) => ReactNode
}

interface Narrow {
  name: ReactNode
  state?: ReactNode
  facts: (string | false | null | undefined)[]
  note?: string
}

function Figures<T>({
  label,
  cols,
  rows,
  rowKey,
  narrow,
}: {
  label: string
  cols: Col<T>[]
  rows: T[]
  rowKey: (row: T) => string
  narrow: (row: T) => Narrow
}) {
  return (
    <>
      <table aria-label={label} className="hidden w-full table-fixed text-left text-sm @min-[40rem]/body:table">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {cols.map((c, i) => (
              <th key={c.id} scope="col" className={`py-2 font-medium ${i === 0 ? 'w-[28%] pr-2 pl-4' : 'px-2'}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.map((r) => (
            <tr key={rowKey(r)} data-row={rowKey(r)} className="align-baseline">
              {cols.map((c, i) => (
                <td
                  key={c.id}
                  data-col={c.id}
                  className={`py-2.5 break-words tabular-nums ${i === 0 ? 'pr-2 pl-4 font-medium' : 'px-2'}`}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul aria-label={label} className="divide-y divide-border/60 @min-[40rem]/body:hidden">
        {rows.map((r) => {
          const n = narrow(r)
          return (
            <li key={rowKey(r)} data-card={rowKey(r)} className="grid min-w-0 gap-0.5 px-4 py-2.5 text-sm">
              <div className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="min-w-0 font-medium break-words">{n.name}</span>
                {n.state && <span className="max-w-[45%] shrink-0">{n.state}</span>}
              </div>
              <p className="text-xs break-words text-muted-foreground tabular-nums">
                {n.facts.filter(Boolean).join(' · ')}
              </p>
              {n.note && <p className="text-xs break-words text-muted-foreground">{n.note}</p>}
            </li>
          )
        })}
      </ul>
    </>
  )
}

const Muted = ({ children }: { children: ReactNode }) => <span className="text-muted-foreground">{children}</span>
const Sub = ({ children }: { children: ReactNode }) => (
  <span className="block text-xs font-normal break-words text-muted-foreground">{children}</span>
)

// --- the queues ---

export function WorkQueues({ work }: { work: ServerWork }) {
  const tq = tss.queues
  const slow = new Set(work.attention.items.filter((it) => it.kind === 'queueSlow').map((it) => it.key))
  const number = (n: number) => (n === 0 ? <Muted>0</Muted> : n)
  const cols: Col<WorkQueue>[] = [
    {
      id: 'name',
      header: tq.cols.name,
      cell: (q) => (
        <>
          {word(tq.names, q.key)}
          {q.behind && <Sub>{tq.behind(word(tq.names, q.behind))}</Sub>}
        </>
      ),
    },
    { id: 'running', header: tq.cols.running, cell: (q) => number(q.running) },
    {
      id: 'waiting',
      header: tq.cols.waiting,
      cell: (q) => (
        <>
          {number(q.waiting)}
          {q.later > 0 && <Sub>{tq.later(q.later)}</Sub>}
        </>
      ),
    },
    {
      id: 'wait',
      header: tq.cols.wait,
      cell: (q) =>
        q.waitSeconds === null ? (
          <Muted>{q.failed === null ? tq.unknown : tq.none}</Muted>
        ) : slow.has(q.key) ? (
          <StatusDot tone="warning" wrap>
            {spanText(q.waitSeconds)} · {tq.slow}
          </StatusDot>
        ) : (
          spanText(q.waitSeconds)
        ),
    },
    {
      id: 'failed',
      header: tq.cols.failed,
      cell: (q) =>
        q.failed === null ? (
          <Muted>{tq.unknown}</Muted>
        ) : q.failed === 0 ? (
          <Muted>0</Muted>
        ) : (
          <StatusDot tone="danger" wrap>
            {tq.failedIn(q.failed, q.failedHours ?? 24)}
          </StatusDot>
        ),
    },
  ]
  const fact = (name: string, value: string) => `${name} ${value}`
  const card = (q: WorkQueue): Narrow => ({
    name: word(tq.names, q.key),
    state: slow.has(q.key) ? (
      <StatusDot tone="warning">{tq.slow}</StatusDot>
    ) : q.failed ? (
      <StatusDot tone="danger" wrap>
        {tq.failedCount(tq.failedIn(q.failed, q.failedHours ?? 24))}
      </StatusDot>
    ) : null,
    facts:
      q.running + q.waiting === 0
        ? [tq.idle]
        : [
            fact(tq.cols.running, String(q.running)),
            fact(tq.cols.waiting, String(q.waiting)),
            q.waitSeconds !== null && fact(tq.cols.wait, spanText(q.waitSeconds)),
            q.later > 0 && tq.later(q.later),
          ],
    note: [
      q.behind && tq.behind(word(tq.names, q.behind)),
      slow.has(q.key) && !!q.failed && tq.failedCount(tq.failedIn(q.failed, q.failedHours ?? 24)),
    ]
      .filter(Boolean)
      .join(' · '),
  })
  return (
    <HomeCard id="work-queues" slot="work-queues" title={tq.title} help={tq.help} flush>
      <Figures label={tq.title} cols={cols} rows={work.queues} rowKey={(q) => q.key} narrow={card} />
    </HomeCard>
  )
}

// --- the work the server does by itself ---

const WORK_TONE: Record<string, StatusTone> = { ok: 'success', failed: 'danger', running: 'info', never: 'neutral' }

// The database of places says why by a code, the others in the server's own words.
function errorOf(p: PeriodicWork | undefined): string {
  if (!p) return ''
  return p.key === 'addresses' ? word(tip.panel.errors, p.error) : p.error
}

function everyText(seconds: number): string {
  const e = tss.work.every
  if (seconds === 0) return e.due
  if (seconds === 60) return e.minute
  if (seconds === 3600) return e.hour
  if (seconds === 86_400) return e.day
  return e.other(spanText(seconds))
}

export function PeriodicWorkCard({ work }: { work: ServerWork }) {
  const tw = tss.work
  // In the order of the words, so that a row keeps its place; one this app does not know goes last.
  const order = Object.keys(tw.names)
  const at = (p: PeriodicWork) => (order.indexOf(p.key) + 1 || order.length + 1) - 1
  const rows = [...work.periodic].sort((a, b) => at(a) - at(b))
  const nextText = (p: PeriodicWork) =>
    !p.nextAt
      ? p.everySeconds === 0
        ? tw.nothingDue
        : tw.none
      : Date.parse(p.nextAt) <= Date.parse(work.at)
        ? tw.soon
        : momentText(p.nextAt)
  const state = (p: PeriodicWork) => (
    <StatusDot tone={WORK_TONE[p.state] ?? 'neutral'} wrap>
      {word(tw.states, p.state)}
    </StatusDot>
  )
  const cols: Col<PeriodicWork>[] = [
    {
      id: 'name',
      header: tw.cols.name,
      cell: (p) => (
        <>
          {word(tw.names, p.key)}
          {p.state === 'failed' && errorOf(p) && <Sub>{errorOf(p)}</Sub>}
        </>
      ),
    },
    { id: 'every', header: tw.cols.every, cell: (p) => everyText(p.everySeconds) },
    {
      id: 'result',
      header: tw.cols.result,
      cell: state,
    },
    {
      id: 'last',
      header: tw.cols.last,
      cell: (p) =>
        p.startedAt ? (
          <time dateTime={p.startedAt} title={absoluteTime(p.startedAt)}>
            {relativeTime(p.startedAt)}
          </time>
        ) : (
          <Muted>{tw.none}</Muted>
        ),
    },
    {
      id: 'took',
      header: tw.cols.took,
      cell: (p) => (p.tookMs === null ? <Muted>{tw.none}</Muted> : spanText(p.tookMs / 1000)),
    },
    {
      id: 'next',
      header: tw.cols.next,
      cell: (p) =>
        p.late ? (
          <StatusDot tone="warning" wrap>
            {tw.late}
          </StatusDot>
        ) : !p.nextAt ? (
          <Muted>{nextText(p)}</Muted>
        ) : (
          <time dateTime={p.nextAt} title={absoluteTime(p.nextAt)}>
            {nextText(p)}
          </time>
        ),
    },
  ]
  const card = (p: PeriodicWork): Narrow => ({
    name: word(tw.names, p.key),
    state: p.late ? <StatusDot tone="warning">{tw.late}</StatusDot> : state(p),
    facts: [
      everyText(p.everySeconds),
      p.startedAt && tw.lastAt(relativeTime(p.startedAt)),
      !p.late && (p.nextAt ? tw.nextAt(nextText(p)) : p.everySeconds === 0 && tw.nothingDue),
    ],
    note: p.state === 'failed' ? errorOf(p) : '',
  })
  return (
    <HomeCard id="work-periodic" slot="work-periodic" title={tw.title} help={tw.help} flush>
      <Figures label={tw.title} cols={cols} rows={rows} rowKey={(p) => p.key} narrow={card} />
    </HomeCard>
  )
}
