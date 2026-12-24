import { useEffect, useRef, useState } from 'react'
import { LifeBuoy, RefreshCw } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useConfirm, useJob } from '@/api/manage'
import { useRebuildSiteStorage } from '@/api/siteStorage'
import type { ConfirmResult, Job, SiteStorageTarget } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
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
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tss } from '@/i18n/siteStorage'
import { fitScreen } from './manage/shared'
import { CARD_EDGE } from '@/lib/density'

const active = (j: Job) => j.state === 'queued' || j.state === 'running'

const errorText = (e: unknown) =>
  e instanceof ApiError ? (tss.rebuild.errors[e.code] ?? e.message) : e instanceof Error ? e.message : t.auth.failed

// The line of rebuild_site's plan: the organization that would be read.
interface PlanLine {
  action: string
  target: string
  owner: string
  installation: number
}
const planLines = (r: ConfirmResult) => r.plan as unknown as PlanLine[]

// Rebuilding spaces from the organization's repositories (docs/api.md, "The site's storage organization"): the second
// confirmation (the plan: which organization is read), then a job whose progress and result stay in the page.
export function SiteStorageRebuild({ target }: { target: SiteStorageTarget }) {
  const [asking, setAsking] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const job = useJob(jobId)
  const running = jobId !== null && (!job.data || active(job.data))
  return (
    <SettingsSection title={tss.rebuild.title} description={tss.rebuild.help}>
      <div data-slot="site-rebuild" className="grid min-w-0 gap-3">
        <div>
          <Button type="button" disabled={running} onClick={() => setAsking(true)}>
            {running ? <Spinner /> : <LifeBuoy aria-hidden="true" />}
            {tss.rebuild.button}
          </Button>
        </div>
        {job.data && <RebuildJob job={job.data} />}
      </div>
      {asking && (
        <Ask
          target={target}
          onClose={() => setAsking(false)}
          onStarted={(id) => {
            setAsking(false)
            setJobId(id)
          }}
        />
      )}
    </SettingsSection>
  )
}

// The confirmation, in the style of the bulk actions' dialog: what will happen, the number typed, then the start.
function Ask({
  target,
  onClose,
  onStarted,
}: {
  target: SiteStorageTarget
  onClose: () => void
  onStarted: (job: string) => void
}) {
  const confirm = useConfirm()
  const start = useRebuildSiteStorage()
  const [plan, setPlan] = useState<ConfirmResult | null>(null)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [typed, setTyped] = useState('')
  // Which plan was asked for last: an answer to an earlier question is not shown.
  const asked = useRef(0)
  const { mutate: ask } = confirm
  const look = () => {
    const mine = ++asked.current
    setError('')
    setStale(false)
    setTyped('')
    setPlan(null)
    ask(
      { action: 'rebuild_site' },
      {
        onSuccess: (r) => mine === asked.current && setPlan(r),
        onError: (e) => mine === asked.current && setError(`${tss.rebuild.checkFailed}: ${errorText(e)}`),
      },
    )
  }
  useEffect(() => {
    const mine = ++asked.current
    ask(
      { action: 'rebuild_site' },
      {
        onSuccess: (r) => mine === asked.current && setPlan(r),
        onError: (e) => mine === asked.current && setError(`${tss.rebuild.checkFailed}: ${errorText(e)}`),
      },
    )
  }, [ask])
  const matches = plan !== null && typed.trim() === String(plan.count)
  const go = () => {
    if (!plan || !matches || start.isPending) return
    setError('')
    start.mutate(plan.confirm, {
      onSuccess: (r) => onStarted(r.job.id),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'confirm_stale') setStale(true)
        else if (e instanceof ApiError && e.status === 404) setError(tss.rebuild.expired)
        else setError(errorText(e))
      },
    })
  }
  const lines = plan ? planLines(plan) : []
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${fitScreen} sm:max-w-lg`} data-slot="rebuild-dialog">
        <DialogHeader>
          <DialogTitle>{tss.rebuild.dialogTitle}</DialogTitle>
          <DialogDescription>{tss.rebuild.dialogBody}</DialogDescription>
        </DialogHeader>
        {!plan && !error ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> {tss.rebuild.checking}
          </p>
        ) : plan ? (
          <div className="grid gap-4">
            <ul className={`grid gap-1.5 rounded-lg border p-3 text-sm ${CARD_EDGE}`} data-slot="plan">
              {lines.map((l, i) => (
                <li key={i} data-slot="plan-line">
                  {tss.rebuild.planLine(l.owner || target.owner, l.installation ?? target.installation)}
                </li>
              ))}
            </ul>
            <Reveal open={!!stale}>
              {stale && (
                <div
                  role="alert"
                  className={`grid gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
                  data-slot="stale"
                >
                  <p>{tss.rebuild.stale}</p>
                  <Button type="button" variant="outline" className="w-fit" onClick={look}>
                    {tss.rebuild.lookAgain}
                  </Button>
                </div>
              )}
            </Reveal>
            <div className="grid gap-1.5">
              <Label htmlFor="rebuild-count">{tss.rebuild.typeCount(plan.count)}</Label>
              <Input
                id="rebuild-count"
                className="min-h-11 sm:min-h-9"
                inputMode="numeric"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">{tss.rebuild.typeCountHelp(plan.count)}</p>
            </div>
          </div>
        ) : null}
        <FormNotice>{error}</FormNotice>
        {error && !plan && (
          <Button type="button" variant="outline" className="w-fit" onClick={look}>
            <RefreshCw aria-hidden="true" />
            {tss.rebuild.retry}
          </Button>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {tss.rebuild.cancel}
          </Button>
          <Button type="button" disabled={!plan || !matches || start.isPending || stale} onClick={go}>
            {start.isPending && <Spinner />}
            {start.isPending ? tss.rebuild.starting : tss.rebuild.start}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// How the rebuild stands: its bar while it runs and, once it ends, what it made, what it left alone and what failed.
function RebuildJob({ job }: { job: Job }) {
  const running = active(job)
  const bad = job.state === 'failed' || job.state === 'interrupted' || job.state === 'cancelled'
  const pct = job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : job.state === 'done' ? 100 : 0
  const made = job.result?.made ?? []
  return (
    <div className="grid min-w-0 gap-3" data-slot="rebuild-job" data-state={job.state}>
      <p role="status" className={`text-sm ${bad ? 'text-destructive' : ''}`}>
        {tss.rebuild.states[job.state] ?? job.state}
      </p>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={tss.rebuild.progressLabel}
        aria-valuemin={0}
        aria-valuemax={Math.max(job.total, 1)}
        aria-valuenow={job.done}
      >
        <div
          className={`h-full transition-all ${bad ? 'bg-destructive' : 'bg-primary'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {job.total > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">{tss.rebuild.progress(job.done, job.total)}</p>
      )}
      <Reveal open={!!(!running && job.result)}>
        {!running && job.result && (
          <div className="grid min-w-0 gap-2" data-slot="rebuild-result">
            {made.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-slot="rebuild-none">
                {tss.rebuild.madeNone}
              </p>
            ) : (
              <>
                <p className="text-sm font-medium">{tss.rebuild.madeTitle(made.length)}</p>
                <p className="text-xs text-muted-foreground">{tss.rebuild.madeHelp}</p>
                <ul className="grid grid-cols-1 gap-2" data-slot="rebuild-made">
                  {made.map((m) => (
                    <li
                      key={m.space}
                      className={`min-w-0 rounded-md border p-3 text-sm ${CARD_EDGE}`}
                      data-space={m.space}
                    >
                      <div className="min-w-0 font-medium break-words">{m.name}</div>
                      <dl className="mt-1 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                        <dt>{tss.rebuild.space}</dt>
                        <dd className="font-mono break-all">{m.space}</dd>
                        <dt>{tss.rebuild.tenant}</dt>
                        <dd className="font-mono break-all">{m.tenant}</dd>
                        <dt>{tss.rebuild.repository}</dt>
                        <dd className="font-mono break-all">{m.repository}</dd>
                        {m.assetsRepository && (
                          <>
                            <dt>{tss.rebuild.assetsRepository}</dt>
                            <dd className="font-mono break-all">{m.assetsRepository}</dd>
                          </>
                        )}
                      </dl>
                      {m.wanted && m.wanted !== m.tenant && (
                        <p className="mt-1 text-xs break-words" data-slot="rebuild-wanted">
                          {tss.rebuild.wanted(m.wanted)}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {job.result.known > 0 && (
              <p className="text-xs text-muted-foreground" data-slot="rebuild-known">
                {tss.rebuild.known(job.result.known)}
              </p>
            )}
          </div>
        )}
      </Reveal>
      <Reveal open={!!(!running && job.failed.length > 0)}>
        {!running && job.failed.length > 0 && (
          <div
            role="alert"
            className={`grid gap-1 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
            data-slot="rebuild-failed"
          >
            <p className="font-medium">{tss.rebuild.failedTitle}</p>
            <ul className="grid gap-1 text-xs">
              {job.failed.map((f) => (
                <li key={f.id} className="min-w-0 break-words">
                  <span className="font-mono break-all">{f.id}</span>
                  {t.fmt.colon}
                  {tss.rebuild.failed[f.code ?? ''] ?? tss.rebuild.failed.other}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Reveal>
      <FormNotice>{!running && job.error}</FormNotice>
    </div>
  )
}
