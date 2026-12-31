import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useStartTenantMerge, useTenantMergePlan, useTenants } from '@/api/admin'
import { keys } from '@/api/hooks'
import { useJob } from '@/api/manage'
import type { Tenant, TenantMergePlan } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { formatBytes } from '@/lib/bytes'
import { tm } from '@/i18n/moves'
import { tmv } from '@/i18n/tenantMoves'
import { tt } from '@/i18n/tenants'
import { nameOf } from '../RuleDialog'
import { byCategory } from '../settings/categories'
import { JobView } from './BulkDialog'
import { moveReason } from '@/components/settings/jobView'
import { moveError, PlanBox, planBody, planDialog, QuotaLine } from './moveParts'
import { fitScreen, manageError } from './shared'
import { CARD_EDGE } from '@/lib/density'
import { cn } from '@/lib/utils'

// "Merge into…" (docs/api.md, "Moving spaces and organizations"; site administrators only): the target, the dry run the
// server makes when it is chosen with what will not carry over, one more confirmation, and then the job.
export function MergeTenantDialog({ tenant, onClose }: { tenant: Tenant; onClose: () => void }) {
  const tenants = useTenants(true, true)
  const [target, setTarget] = useState('')
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  const [jobId, setJobId] = useState<string | null>(null)
  const plan = useTenantMergePlan(tenant.id, target || null)
  const start = useStartTenantMerge(tenant.id)
  const job = useJob(jobId, start.data?.job)
  const qc = useQueryClient()

  // Not itself, and not the personal home.
  const options = useMemo(
    () => (tenants.data ?? []).filter((t) => !t.default && t.id !== tenant.id),
    [tenants.data, tenant.id],
  )
  const data = plan.data
  const blocked = !data || plan.isFetching || !data.quota.ok || !!data.blockerCount || start.isPending
  const targetName = options.find((t) => t.id === target)?.name ?? ''

  const running = jobId !== null
  const finished = !!job.data && job.data.state !== 'queued' && job.data.state !== 'running'
  useEffect(() => {
    if (finished) void qc.invalidateQueries({ queryKey: keys.tenants })
  }, [finished, qc])

  const go = () => {
    if (!target || blocked) return
    setError('')
    start.mutate(target, {
      onSuccess: (r) => setJobId(r.job.id),
      onError: (e) => {
        setSure(false)
        setError(moveError(e, tmv.merge.startFailed))
      },
    })
  }

  return (
    <Dialog open busy={running} onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent scroll className={`${fitScreen} ${planDialog} sm:max-w-lg`} data-slot="merge-tenant-dialog">
        <DialogHeader>
          <DialogTitle>{tmv.merge.title(tenant.name)}</DialogTitle>
        </DialogHeader>
        <DialogBody className={planBody}>
          {/* With what scrolls: large text on a small screen leaves the title and the buttons little room. */}
          <DialogDescription>{tmv.merge.help}</DialogDescription>
          {running ? (
            job.data ? (
              <JobView job={job.data} />
            ) : (
              <Spinner />
            )
          ) : sure ? (
            <p
              role="alert"
              className={`rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm ${CARD_EDGE}`}
              data-slot="merge-sure"
            >
              {tmv.merge.sure(tenant.name, targetName)}
            </p>
          ) : (
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="merge-target">{tmv.merge.target}</Label>
                <NativeSelect
                  id="merge-target"
                  aria-label={tmv.merge.target}
                  value={target}
                  disabled={tenants.isPending}
                  onChange={(e) => {
                    setTarget(e.target.value)
                    setError('')
                  }}
                >
                  <option value="">{tmv.merge.choose}</option>
                  {options.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </NativeSelect>
                {tenants.isError && (
                  <p role="alert" className="text-xs text-destructive">
                    {tmv.merge.loadTargetsFailed}
                  </p>
                )}
                {tenants.isSuccess && options.length === 0 && (
                  <p className="text-xs text-muted-foreground">{tmv.merge.noTargets}</p>
                )}
              </div>
              {target &&
                (plan.isError ? (
                  <p role="alert" className="text-sm text-destructive" data-slot="merge-plan-error">
                    {tmv.merge.checkFailed}: {manageError(plan.error, '')}
                  </p>
                ) : data && !plan.isFetching ? (
                  <Plan plan={data} />
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground" data-slot="merge-checking">
                    <Spinner /> {tmv.merge.checking}
                  </p>
                ))}
            </div>
          )}
        </DialogBody>
        <FormNotice>{error}</FormNotice>
        <DialogFooter>
          {running ? (
            <Button type="button" onClick={onClose} disabled={!finished}>
              {tmv.merge.close}
            </Button>
          ) : sure ? (
            <>
              <Button type="button" variant="outline" onClick={() => setSure(false)}>
                {tmv.merge.back}
              </Button>
              <Button
                type="button"
                variant="destructive"
                busy={start.isPending && tmv.merge.starting}
                disabled={blocked}
                onClick={go}
              >
                {tmv.merge.confirmAgain}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {tmv.merge.cancel}
              </Button>
              <Button type="button" disabled={blocked} onClick={() => setSure(true)}>
                {tmv.merge.confirm}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Plan({ plan }: { plan: TenantMergePlan }) {
  const t = tmv.merge
  const n = plan.notCarried
  const empty =
    n.settings.length + n.providers.length + n.domains.length + n.hosts.length + n.roles + n.storageTargets === 0
  return (
    <PlanBox label={t.plan} slot="merge-plan">
      <ul className="grid gap-1">
        <li>{t.people(plan.members.total, plan.members.alsoInTarget, plan.members.raised)}</li>
        <li>{t.groups(plan.groups.total, plan.groups.renamed)}</li>
        <li>{t.spaces(plan.spaces.total, formatBytes(plan.spaces.bytes), plan.spaces.pages)}</li>
        {!!plan.spaces.open && <li data-slot="merge-open-ends">{t.openEnds(plan.spaces.open, plan.source.name)}</li>}
        <li>{t.ended(plan.invitations, plan.requests)}</li>
      </ul>
      <QuotaLine quota={plan.quota} slot="merge-quota" />
      {!!plan.blockerCount && <Blockers list={plan.blockers ?? []} count={plan.blockerCount} />}
      <section
        className={`grid gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 ${CARD_EDGE}`}
        data-slot="merge-not-carried"
      >
        <h4 className="font-medium">{t.notCarried}</h4>
        <p className="text-xs text-muted-foreground">{t.notCarriedHelp}</p>
        {empty ? (
          <p className="text-xs">{t.nothingLeft}</p>
        ) : (
          <dl className="grid gap-1.5 text-xs">
            <Settings label={t.settings} keys={n.settings} />
            <Group label={t.providers} items={n.providers.map((p) => p.name || p.id)} />
            <Group label={t.domains} items={n.domains} mono />
            <Group label={t.hosts} items={n.hosts} mono />
            {n.roles > 0 && <dd>{t.roles(n.roles)}</dd>}
            {n.storageTargets > 0 && <dd>{t.storageTargets(n.storageTargets)}</dd>}
          </dl>
        )}
        <p className="text-xs">{t.release}</p>
      </section>
    </PlanBox>
  )
}

// The spaces that cannot come along: the merge cannot start before they are dealt with.
function Blockers({ list, count }: { list: NonNullable<TenantMergePlan['blockers']>; count: number }) {
  const t = tmv.merge
  const more = count - list.length
  const box = useRef<HTMLUListElement>(null)
  useScrollFadeDown(box)
  return (
    <section role="alert" className="grid gap-1.5" data-slot="merge-blockers">
      <p className="font-medium text-destructive">{t.blockers(count)}</p>
      <ul ref={box} className={cn('grid max-h-40 gap-0.5 text-xs', scrollFadeUpDownClass)}>
        {list.map((b) => (
          <li key={b.space} className="min-w-0 [overflow-wrap:anywhere]">
            {t.blocker(
              b.name,
              b.reason === 'one_way' ? tm.blockers.one_way : moveReason(b.reason),
              b.files === null ? '' : t.blockerFiles(b.files, formatBytes(b.bytes ?? 0)),
            )}
          </li>
        ))}
        {more > 0 && <li className="text-muted-foreground">{t.blockersMore(more)}</li>}
      </ul>
      {list.some((b) => b.reason !== 'one_way') && <p className="text-xs text-muted-foreground">{t.blockersHelp}</p>}
      {list.some((b) => b.reason === 'one_way') && <p className="text-xs text-muted-foreground">{t.blockersOwn}</p>}
    </section>
  )
}

// The settings by the names the settings page gives them, under its categories: some names say little without theirs.
function Settings({ label, keys }: { label: string; keys: string[] }) {
  if (keys.length === 0) return null
  return (
    <div className="grid gap-1">
      <dt className="font-medium">{label}</dt>
      {byCategory(keys, (k) => k).map(([id, of]) => (
        <dd key={id} className="grid gap-0.5" data-slot="merge-setting-group">
          <p className="text-muted-foreground" data-slot="merge-setting-category">
            {tt.settings.groups[id] ?? id}
          </p>
          <ul className="grid list-disc gap-0.5 pl-4">
            {of.map((k) => (
              <li key={k} className="[overflow-wrap:anywhere]">
                {nameOf(k)}
              </li>
            ))}
          </ul>
        </dd>
      ))}
    </div>
  )
}

function Group({ label, items, mono = false }: { label: string; items: string[]; mono?: boolean }) {
  if (items.length === 0) return null
  return (
    <div className="grid gap-0.5">
      <dt className="font-medium">{label}</dt>
      <dd className={mono ? 'font-mono [overflow-wrap:anywhere]' : '[overflow-wrap:anywhere]'}>{items.join(', ')}</dd>
    </div>
  )
}
