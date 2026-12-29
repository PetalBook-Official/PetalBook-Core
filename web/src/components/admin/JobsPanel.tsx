import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { jobActive, MANAGE_PAGE_SIZE, useJobs } from '@/api/manage'
import type { Job, JobKind, JobsParams } from '@/api/types'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { whyMoveEnded } from '@/components/settings/jobView'
import { formatBytes } from '@/lib/bytes'
import { useTablePrefs } from '@/lib/tablePrefs'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tg } from '@/i18n/github'
import { tss } from '@/i18n/systemStatus'
import type { StatusTone } from './StatusBadge'
import { StatusDot } from './StatusDot'

// The server's background jobs, newest first (GET /api/admin/jobs): a list to look at, with the state and the type as
// filters, kept in the address. A job opens to say why it failed. Nothing is stopped or tried again from here.

const tj = tss.jobs
const STATES = ['queued', 'running', 'done', 'trouble', 'failed', 'interrupted', 'cancelled'] as const
const KINDS = Object.keys(tj.kinds) as JobKind[]
const EVERY_MS = 10_000
// The failed items a job's details list: a bulk action may have thousands.
const MAX_ITEMS = 100

const TONE: Record<string, StatusTone> = {
  queued: 'neutral',
  running: 'info',
  done: 'success',
  failed: 'danger',
  interrupted: 'warning',
  cancelled: 'neutral',
}

const kindText = (j: Job) => (Object.hasOwn(tj.kinds, j.kind) ? tj.kinds[j.kind] : tj.otherKind)
const nameOf = (j: Job) => [kindText(j), j.subjectName].filter(Boolean).join(' · ')
const partly = (j: Job) => j.state === 'done' && j.failed.length > 0

function State({ job }: { job: Job }) {
  return (
    <StatusDot tone={partly(job) ? 'warning' : (TONE[job.state] ?? 'neutral')}>
      {partly(job) ? tj.partly : tj.states[job.state]}
    </StatusDot>
  )
}

function progress(j: Job): string {
  if (j.total > 0) return tj.of(String(j.done), String(j.total))
  if (j.bytesTotal > 0) return tj.of(formatBytes(j.bytesDone), formatBytes(j.bytesTotal))
  return ''
}

const Time = ({ iso }: { iso: string }) => (
  <time dateTime={iso} title={absoluteTime(iso)}>
    {relativeTime(iso)}
  </time>
)

export function JobsPanel() {
  const prefs = useTablePrefs('jobs')
  const [params, setParams] = useSearchParams()
  const [opened, setOpened] = useState<Job | null>(null)
  const state = STATES.find((s) => s === params.get('state')) ?? ''
  const kind = KINDS.find((k) => k === params.get('kind')) ?? ''
  const set = (patch: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v)
          else next.delete(k)
        }
        return next
      },
      { replace: true },
    )
  const asked: Omit<JobsParams, 'cursor' | 'limit'> = { state: state || undefined, kind: kind || undefined }
  const q = useJobs(
    asked,
    // New ones show by themselves while only the first page is open; past it, only what still runs is worth asking for.
    (items) => items.length <= MANAGE_PAGE_SIZE || items.some(jobActive),
    () => EVERY_MS,
  )
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const shown = opened && (items.find((j) => j.id === opened.id) ?? opened)
  const columns: Column<Job>[] = [
    {
      id: 'what',
      header: tj.cols.what,
      required: true,
      min: 220,
      cell: (j) => (
        <button
          type="button"
          onClick={() => setOpened(j)}
          aria-label={tj.open(nameOf(j))}
          className="-my-2.5 max-w-full min-w-0 truncate py-2.5 text-left outline-none hover:underline focus-visible:underline"
        >
          {nameOf(j)}
        </button>
      ),
    },
    { id: 'state', header: tj.cols.state, min: 110, cell: (j) => <State job={j} /> },
    { id: 'done', header: tj.cols.done, min: 90, priority: 3, cell: (j) => progress(j) },
    { id: 'tenant', header: tj.cols.tenant, min: 130, maxAutoWidth: 220, priority: 2, cell: (j) => j.tenant?.name },
    { id: 'by', header: tj.cols.by, min: 110, maxAutoWidth: 180, priority: 4, cell: (j) => j.madeBy.username },
    { id: 'created', header: tj.cols.created, min: 110, priority: 2, cell: (j) => <Time iso={j.created} /> },
  ]
  const filtered = state !== '' || kind !== ''
  return (
    <div className="min-w-0" data-slot="jobs-panel">
      <DataTable
        toolbar={
          <ListToolbar active={filtered} onClear={() => set({ state: '', kind: '' })}>
            <FilterChip
              name="state"
              label={tj.state}
              allLabel={tj.anyState}
              value={state}
              onChange={(v) => set({ state: v })}
              options={STATES.map((s) => ({ value: s, label: tj.states[s] }))}
            />
            <FilterChip
              name="kind"
              label={tj.kind}
              allLabel={tj.anyKind}
              value={kind}
              onChange={(v) => set({ kind: v })}
              options={KINDS.map((k) => ({ value: k, label: tj.kinds[k] }))}
            />
          </ListToolbar>
        }
        card={{
          onOpen: setOpened,
          render: (j) => (
            <>
              <div className="line-clamp-2 text-sm font-medium break-words">{nameOf(j)}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <State job={j} />
                {progress(j) && <span className="tabular-nums">{progress(j)}</span>}
                {j.tenant && <span className="max-w-full truncate">{j.tenant.name}</span>}
                <Time iso={j.created} />
              </div>
            </>
          ),
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(j) => j.id}
        rowLabel={nameOf}
        rowAttrs={(j) => ({ 'data-job': j.id, 'data-state': j.state })}
        loading={q.isPending}
        error={q.isError ? tj.loadFailed : undefined}
        onRetry={() => void q.refetch()}
        empty={filtered ? tj.noMatch : tj.empty}
        footer={
          q.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              busy={q.isFetchingNextPage && tj.more}
              onClick={() => void q.fetchNextPage()}
            >
              {tj.more}
            </Button>
          ) : undefined
        }
      />
      <Dialog open={opened !== null} onOpenChange={(o) => !o && setOpened(null)}>
        <DialogContent scroll className="sm:max-w-xl" data-slot="job-detail">
          {shown && <Detail job={shown} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Why a job ended without doing its work: in plain words where the server gave a code, else as the server said it.
function why(j: Job): string {
  if (j.kind === 'storage.move' && j.state === 'failed') return whyMoveEnded(j)
  if (j.state === 'interrupted') return j.error || tj.detail.interrupted
  if (j.state === 'cancelled') return j.error || tj.detail.stopped
  if (j.code && Object.hasOwn(tg.sync.problems, j.code)) return (tg.sync.problems as Record<string, string>)[j.code]
  return j.error || tj.detail.noWhy
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}

function Detail({ job: j }: { job: Job }) {
  const td = tj.detail
  const ended = j.state === 'failed' || j.state === 'interrupted' || j.state === 'cancelled'
  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="break-words">{kindText(j)}</DialogTitle>
        <DialogDescription className="break-words">
          {[j.subjectName, j.tenant?.name].filter(Boolean).join(' · ') || tj.states[j.state]}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Field label={tj.cols.state}>
            <State job={j} />
          </Field>
          {progress(j) && <Field label={tj.cols.done}>{progress(j)}</Field>}
          <Field label={tj.cols.by}>{j.madeBy.username}</Field>
          <Field label={tj.cols.created}>{absoluteTime(j.created)}</Field>
          {j.started && <Field label={td.started}>{absoluteTime(j.started)}</Field>}
          <Field label={td.updated}>{absoluteTime(j.updated)}</Field>
          {j.notBefore && <Field label={td.notBefore}>{absoluteTime(j.notBefore)}</Field>}
          <Field label={td.id}>
            <code className="text-xs break-all select-text">{j.id}</code>
          </Field>
        </dl>
        {ended && (
          <div className="mt-4 grid min-w-0 gap-1" data-slot="job-why">
            <h3 className="text-xs font-medium text-muted-foreground">{td.why}</h3>
            <p className="text-sm break-words whitespace-pre-wrap select-text">{why(j)}</p>
          </div>
        )}
        {j.failed.length > 0 && (
          <div className="mt-4 grid min-w-0 gap-1.5" data-slot="job-items">
            <h3 className="text-xs font-medium text-muted-foreground">{td.items(j.failed.length)}</h3>
            <ul className="grid min-w-0 gap-2">
              {j.failed.slice(0, MAX_ITEMS).map((f, i) => (
                <li key={`${f.id}:${i}`} className="min-w-0 text-sm">
                  <code className="text-xs break-all text-muted-foreground select-text">{f.id}</code>
                  <p className="break-words select-text">{f.error}</p>
                </li>
              ))}
            </ul>
            {j.failed.length > MAX_ITEMS && (
              <p className="text-xs text-muted-foreground">{td.moreItems(j.failed.length - MAX_ITEMS)}</p>
            )}
          </div>
        )}
      </DialogBody>
    </>
  )
}
