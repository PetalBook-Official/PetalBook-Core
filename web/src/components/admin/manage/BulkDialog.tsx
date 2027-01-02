import { useCallback, useEffect, useRef, useState } from 'react'
import { focusStep } from '@/lib/focusStep'
import { RefreshCw } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useConfirm, useJob, useStartBulk } from '@/api/manage'
import type {
  Job,
  ConfirmAction,
  ConfirmRequest,
  ConfirmResult,
  SpaceDeletionPreview,
  User,
  UserDeletionPlan,
} from '@/api/types'
import { Spinner } from '@/components/common'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal, Steps } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatBytes } from '@/lib/bytes'
import { momentText } from '@/lib/time'
import { tg } from '@/i18n/manage'
import { tm } from '@/i18n/moves'
import { manageError, UserPicker, fitScreen } from './shared'
import { CARD_EDGE } from '@/lib/density'

const isSpacePreview = (l: unknown): l is SpaceDeletionPreview =>
  !!l && typeof l === 'object' && 'heldBytes' in l && 'recycleDays' in l
// `files`, `bytes`: its attachments on the server, and `attachments` whether they stay there or move along.
type MoveLine = {
  space: { id: string; name: string }
  from: string
  to: string
  attachments?: 'move' | 'stay'
  files?: number
  bytes?: number
}
const isMoveLine = (l: unknown): l is MoveLine =>
  !!l && typeof l === 'object' && (l as { action?: unknown }).action === 'move_storage' && 'from' in l && 'to' in l
const isUserPlan = (l: unknown): l is UserDeletionPlan =>
  !!l && typeof l === 'object' && 'revoke' in l && 'recycle' in l

// One line of the plan, in words.
function PlanLine({ line }: { line: ConfirmResult['plan'][number] }) {
  if (isSpacePreview(line)) {
    return (
      <li data-slot="plan-line">
        <span className="font-medium">{line.space.name}</span>{' '}
        <span className="text-muted-foreground">
          {formatBytes(line.heldBytes)} · {tg.del.space.people(line.members, line.groups, line.drafts)}
        </span>
      </li>
    )
  }
  if (isMoveLine(line)) {
    const places = tm.to as Record<string, string>
    const held = line.attachments === 'stay' ? tm.stay.planLine : tm.stay.planLineMove
    return (
      <li data-slot="plan-line">
        <span className="font-medium">{line.space.name}</span>{' '}
        <span className="text-muted-foreground">
          {tm.planLine(places[line.from] ?? line.from, places[line.to] ?? line.to)}
          {!!line.files && ` · ${held(line.files, formatBytes(line.bytes ?? 0))}`}
        </span>
      </li>
    )
  }
  if (isUserPlan(line)) {
    return (
      <li data-slot="plan-line">
        <span className="font-medium">{line.user.username}</span>{' '}
        <span className="text-muted-foreground">
          {tg.bulk.perSpace(tg.del.user.recycle, String(line.recycle.length))} ·{' '}
          {tg.bulk.perSpace(tg.del.user.transfer, String(line.transfer.length))} ·{' '}
          {tg.bulk.perSpace(tg.del.user.leave, String(line.leave.length))}
        </span>
      </li>
    )
  }
  const l = line as Record<string, unknown>
  const name =
    (l.name as string | undefined) ??
    (l.space as { name?: string } | undefined)?.name ??
    (l.user as { username?: string } | undefined)?.username ??
    ''
  return (
    <li data-slot="plan-line">
      <span className="font-medium">{name}</span>
      {typeof l.bytes === 'number' && <span className="text-muted-foreground"> · {formatBytes(l.bytes)}</span>}
    </li>
  )
}

// `names` says what the ids of the failures are.
export function JobView({ job, names }: { job: Job; names?: ReadonlyMap<string, string> }) {
  // A bulk move only queues a move for each space: when it is done, none of them has moved yet.
  const moves = job.action === 'move_storage'
  const done = job.state !== 'queued' && job.state !== 'running'
  const bad = job.failed
  return (
    <div className="grid gap-3" data-slot="job" data-state={job.state}>
      <p role="status" className="text-sm">
        {moves && job.state === 'done'
          ? tm.bulk.queued
          : moves && job.state === 'running'
            ? tm.bulk.queuing
            : tg.bulk.states[job.state]}
      </p>
      <ProgressBar done={job.done} total={job.total} />
      <p className="text-xs text-muted-foreground tabular-nums">{tg.bulk.progress(job.done, job.total)}</p>
      <Reveal open={!!(done && job.state === 'done')}>
        {done && job.state === 'done' && (
          <p className="text-sm">
            {bad.length === 0
              ? (moves ? tm.bulk.queuedAll : tg.bulk.doneAll)(job.total)
              : (moves ? tm.bulk.queuedSome : tg.bulk.doneSome)(job.total - bad.length, bad.length)}
          </p>
        )}
      </Reveal>
      <Reveal open={!!(done && job.state !== 'done' && job.total - job.done > 0)}>
        {done && job.state !== 'done' && job.total - job.done > 0 && (
          <p className="text-sm text-destructive">{tg.bulk.notDone(job.total - job.done)}</p>
        )}
      </Reveal>
      <Reveal open={!!(bad.length > 0)}>
        {bad.length > 0 && (
          <div
            role="alert"
            className={`grid gap-1 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
            data-slot="job-failed"
          >
            <p className="font-medium">{moves ? tm.bulk.notQueued : tg.bulk.failedItems}</p>
            <ul className="list-disc pl-5 text-xs">
              {bad.map((f) => (
                <li key={`${f.id}:${f.code}`}>
                  {f.id ? `${names?.get(f.id) ?? f.id}: ` : ''}
                  {(moves ? (tm.blockers as Record<string, string>)[f.code ?? ''] : undefined) ??
                    (tg.errors as Record<string, string>)[f.code ?? ''] ??
                    f.error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Reveal>
    </div>
  )
}

// The second confirmation of an action on many things (or a purge): what it will do, the number of items typed, then
// the job with its progress.
export function BulkDialog({
  action,
  request,
  onClose,
  onStarted,
  label,
}: {
  action: ConfirmAction
  request: Omit<ConfirmRequest, 'action'>
  onClose: () => void
  // The job runs, also when the dialog is closed before it ends.
  onStarted?: (job: string) => void
  label: string
}) {
  const confirm = useConfirm()
  const start = useStartBulk(onStarted)
  const [plan, setPlan] = useState<ConfirmResult | null>(null)
  // The heir the plan was made with ('' for none): a plan made for another can never be confirmed.
  const [planHeir, setPlanHeir] = useState('')
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [typed, setTyped] = useState('')
  const [heir, setHeir] = useState<User | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const job = useJob(jobId, start.data?.job)
  const { mutate: ask } = confirm
  // Which plan was asked for last: an answer to an earlier question is not shown.
  const asked = useRef(0)

  const look = useCallback(
    (withHeir?: string) => {
      setError('')
      setStale(false)
      setTyped('')
      const mine = ++asked.current
      ask(
        { action, ...request, ...(withHeir ? { heir: withHeir } : {}) },
        {
          onSuccess: (r) => {
            if (mine !== asked.current) return
            setPlan(r)
            setPlanHeir(withHeir ?? '')
          },
          onError: (e) => {
            if (mine === asked.current) setError(manageError(e, tg.bulk.checkFailed))
          },
        },
      )
    },
    // The request is the caller's selection, fixed while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [action, ask],
  )
  useEffect(() => {
    const mine = ++asked.current
    ask(
      { action, ...request },
      {
        onSuccess: (r) => {
          if (mine !== asked.current) return
          setPlan(r)
          setPlanHeir('')
        },
        onError: (e) => {
          if (mine === asked.current) setError(manageError(e, tg.bulk.checkFailed))
        },
      },
    )
    // The request is the caller's selection, fixed while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, ask])

  // What the deletion preview of the first line says the bin keeps things for.
  const first = plan?.plan[0]
  const days = first && 'recycleDays' in first && typeof first.recycleDays === 'number' ? first.recycleDays : null
  // What stays on the server is not a reason to leave a space out: confirming says that it may.
  const blockers = (plan?.blockers ?? []).filter((b) => b.reason !== 'attachments_stay')
  const staying = (plan?.plan ?? []).flatMap((l): MoveLine[] =>
    isMoveLine(l) && l.files && (l as MoveLine).attachments === 'stay' ? [l as MoveLine] : [],
  )
  // The plan was asked without the word; the one that is confirmed is asked with it.
  const agreed = useConfirm()
  const needs = plan?.needsHeir ?? []
  // A move that cannot start for some of the spaces still goes ahead for the rest: those are listed as failed.
  const blocked =
    (blockers.length > 0 && action !== 'move_storage') || (needs.length > 0 && !heir) || planHeir !== (heir?.id ?? '')
  const matches = plan !== null && typed.trim() === String(plan.count)

  const go = () => {
    if (!plan || !matches || blocked || start.isPending) return
    setError('')
    if (staying.length === 0) return run(plan.confirm)
    if (agreed.isPending) return
    agreed.mutate(
      { action, ...request, attachments: 'stay' },
      { onSuccess: (r) => run(r.confirm), onError: (e) => setError(manageError(e, tg.bulk.checkFailed)) },
    )
  }
  const run = (confirmed: string) =>
    start.mutate(confirmed, {
      onSuccess: (r) => setJobId(r.job.id),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'confirm_stale') setStale(true)
        else if (e instanceof ApiError && e.status === 404) setError(tg.bulk.expired)
        else setError(manageError(e))
      },
    })

  const running = jobId !== null
  const finished = job.data && job.data.state !== 'queued' && job.data.state !== 'running'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className={`${fitScreen} sm:max-w-lg`} data-slot="bulk-dialog">
        <DialogHeader>
          <DialogTitle>
            {action === 'export'
              ? tg.bulk.exportTitle(plan?.count ?? (request.spaces ?? request.users ?? request.items ?? []).length)
              : tg.bulk.title(label, plan?.count ?? (request.spaces ?? request.users ?? request.items ?? []).length)}
          </DialogTitle>
          <DialogDescription>
            {action === 'delete_spaces' || action === 'delete_users' ? tg.bulk.deleteNote(days) : tg.bulk.plan}
          </DialogDescription>
        </DialogHeader>
        {/* The dialog's height goes from one state to the next. */}
        <Steps
          step={running ? 'job' : plan ? 'plan' : 'check'}
          depth={running ? 2 : plan ? 1 : 0}
          className="flex min-w-0 flex-col empty:hidden"
        >
          {running ? (
            <div key="job" data-step="job" tabIndex={-1} ref={focusStep} className="outline-none">
              {job.data ? (
                <JobView
                  job={job.data}
                  names={
                    new Map(plan?.plan.flatMap((l) => (isMoveLine(l) ? [[l.space.id, l.space.name] as const] : [])))
                  }
                />
              ) : (
                <Spinner />
              )}
            </div>
          ) : confirm.isPending && !plan ? (
            <p key="check" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> {tg.bulk.checking}
            </p>
          ) : plan ? (
            <div key="plan" data-step="plan" tabIndex={-1} ref={focusStep} className="grid gap-4 outline-none">
              <ul
                className={`grid max-h-56 gap-1.5 overflow-auto rounded-lg border p-3 text-sm ${CARD_EDGE}`}
                data-slot="plan"
              >
                {plan.plan.map((l, i) => (
                  <PlanLine key={i} line={l} />
                ))}
              </ul>
              {plan.bytes > 0 && (
                <p className="text-xs text-muted-foreground">{tg.bulk.bytes(formatBytes(plan.bytes))}</p>
              )}
              {blockers.length > 0 && action === 'move_storage' && (
                <div
                  role="alert"
                  className={`grid gap-1 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
                  data-slot="blockers"
                >
                  <p className="font-medium">{tm.planWillNot}</p>
                  <ul className="list-disc pl-5 text-xs">
                    {blockers.map((b, i) => (
                      <li key={i}>
                        {plan.plan
                          .map((l) => (isMoveLine(l) && l.space.id === b.space ? l.space.name : null))
                          .find(Boolean) ?? b.space}
                        :{' '}
                        {b.reason === 'move_cooldown' && b.retryAt
                          ? tm.cooldownUntil(momentText(b.retryAt))
                          : ((tm.blockers as Record<string, string>)[b.reason] ?? b.message ?? b.reason)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {blockers.length > 0 && action !== 'move_storage' && (
                <ul role="alert" className="grid gap-1 text-sm text-destructive" data-slot="blockers">
                  {blockers.map((b, i) => (
                    <li key={i}>{(tg.bulk.blockers as Record<string, string>)[b.reason] ?? b.reason}</li>
                  ))}
                </ul>
              )}
              {(needs.length > 0 || heir) && (
                <div className="grid gap-2" data-slot="needs-heir">
                  {needs.length > 0 && (
                    <p className="text-sm">
                      {tg.bulk.needsHeirFor}: {needs.flatMap((n) => n.spaces.map((s) => s.name)).join('、')}
                    </p>
                  )}
                  <UserPicker
                    label={tg.bulk.heir}
                    value={heir}
                    onChange={(u) => {
                      // The plan was made for the heir that was there: its confirmation is dropped and the
                      // plan is made again for the one chosen (or for none).
                      setHeir(u)
                      setPlan(null)
                      look(u?.id)
                    }}
                  />
                  <p className="text-xs text-muted-foreground">{tg.bulk.heirHelp}</p>
                </div>
              )}
              {stale && (
                <div
                  role="alert"
                  className={`grid gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
                  data-slot="stale"
                >
                  <p>{tg.bulk.stale}</p>
                  <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => look(heir?.id)}>
                    {tg.bulk.lookAgain}
                  </Button>
                </div>
              )}
              {staying.length > 0 && (
                <p className="text-sm" data-slot="attachments-stay">
                  {tm.stay.bulk(
                    staying.length,
                    staying.reduce((n, l) => n + (l.files ?? 0), 0),
                    formatBytes(staying.reduce((n, l) => n + (l.bytes ?? 0), 0)),
                  )}
                </p>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="bulk-count">{tg.bulk.typeCount(plan.count)}</Label>
                <Input
                  id="bulk-count"
                  inputMode="numeric"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
                <p className="text-xs text-muted-foreground">{tg.bulk.typeCountHelp(plan.count)}</p>
              </div>
            </div>
          ) : null}
        </Steps>
        <FormNotice>{error}</FormNotice>
        {error && !plan && (
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => look(heir?.id)}>
            <RefreshCw aria-hidden="true" />
            {tg.retry}
          </Button>
        )}
        <DialogFooter>
          {running ? (
            <Button type="button" onClick={onClose} disabled={!finished}>
              {tg.bulk.close}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {tg.cancel}
              </Button>
              <Button
                type="button"
                variant={action.startsWith('delete') || action === 'purge' ? 'destructive' : 'default'}
                busy={(start.isPending || agreed.isPending) && tg.bulk.starting}
                disabled={!plan || !matches || blocked || stale}
                onClick={go}
              >
                {staying.length > 0 ? tm.stay.moveConfirm : tg.bulk.confirm}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
