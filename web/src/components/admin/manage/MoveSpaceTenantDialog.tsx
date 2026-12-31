import { useEffect, useMemo, useState } from 'react'
import { focusStep } from '@/lib/focusStep'
import { useQueryClient } from '@tanstack/react-query'
import { useStartSpaceMove, useSpaceMovePlan, useTenants } from '@/api/admin'
import { keys, useSession } from '@/api/hooks'
import { useJob } from '@/api/manage'
import { useRoleList } from '@/api/roles'
import type { AdminSpace, SpaceMovePlan, User } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Badge } from '@/components/ui/badge'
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
import { Reveal, Steps } from '@/components/ui/motion'
import { administeredTenants } from '@/lib/access'
import { HOME_TENANT } from '@/lib/currentTenant'
import { formatBytes } from '@/lib/bytes'
import { isBuiltInRole, spaceRoleName } from '@/lib/roleNames'
import { tsh } from '@/i18n/sharing'
import { tmv } from '@/i18n/tenantMoves'
import { JobView } from './BulkDialog'
import { moveError, PlanBox, planBody, planDialog, QuotaLine } from './moveParts'
import { fitScreen, manageError, UserPicker, useIsSite } from './shared'
import { ScrollDown } from '@/components/ui/scroll-down'

const PERSONAL = 'personal'
const place = (mode: string) => tmv.space.storagePlaces[mode] ?? mode

// "Move to another organization" (docs/api.md, "Moving spaces and organizations"): the target, a new owner when the
// space needs one, the dry run the server makes by itself whenever either changes, and then the job.
export function MoveSpaceTenantDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const site = useIsSite()
  const tenants = useTenants(site, true)
  const session = useSession()
  const [target, setTarget] = useState('')
  const [owner, setOwner] = useState<User | null>(null)
  const [error, setError] = useState('')
  const [jobId, setJobId] = useState<string | null>(null)
  const start = useStartSpaceMove(space.id)
  const job = useJob(jobId, start.data?.job)
  const qc = useQueryClient()

  // The organizations that can be chosen: every one for a site administrator, those the person administers otherwise;
  // never the space's own, and the personal spaces unless it is already one.
  const options = useMemo(() => {
    const list: { id: string; name: string; default: boolean }[] = site
      ? (tenants.data ?? []).map((t) => ({ id: t.id, name: t.name, default: t.default }))
      : administeredTenants(session.data?.user).map((t) => ({ id: t.id, name: t.name, default: t.id === HOME_TENANT }))
    return list.filter((t) => !t.default && t.id !== space.tenant)
  }, [site, tenants.data, session.data, space.tenant])
  const home = !space.tenant || space.tenant === HOME_TENANT
  const from = (site ? (tenants.data ?? []) : administeredTenants(session.data?.user)).find(
    (t) => t.id === space.tenant,
  )?.name
  const loading = site && tenants.isPending

  const req = target ? { tenant: target, ...(owner ? { owner: owner.id } : {}) } : null
  const plan = useSpaceMovePlan(space.id, req)
  const data = plan.data
  const blocked =
    !data ||
    plan.isFetching ||
    (data.ownerRequired && !owner) ||
    !data.quota.ok ||
    data.storage.blocked ||
    !!data.attachments?.blocked ||
    start.isPending

  const running = jobId !== null
  const finished = !!job.data && job.data.state !== 'queued' && job.data.state !== 'running'
  const go = () => {
    if (!req || blocked) return
    setError('')
    start.mutate(req, {
      onSuccess: (r) => setJobId(r.job.id),
      onError: (e) => setError(moveError(e, tmv.space.startFailed)),
    })
  }
  useEffect(() => {
    if (finished) void qc.invalidateQueries({ queryKey: keys.adminSpaces })
  }, [finished, qc])

  return (
    <Dialog open busy={running} onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent scroll className={`${fitScreen} ${planDialog} sm:max-w-lg`} data-slot="move-tenant-dialog">
        <DialogHeader>
          <DialogTitle>{tmv.space.title(space.name)}</DialogTitle>
        </DialogHeader>
        {/* The room a part that opens has for focus rings, below the last one too. */}
        <DialogBody className={`${planBody} -mb-1 pb-1`}>
          {/* With what scrolls: large text on a small screen leaves the title and the buttons little room. */}
          <DialogDescription>{tmv.space.help}</DialogDescription>
          <Steps step={running ? 'job' : 'form'} depth={running ? 1 : 0} className="flex min-w-0 flex-col">
            {running ? (
              <div key="job" data-step="job" tabIndex={-1} ref={focusStep} className="outline-none">
                {job.data ? <JobView job={job.data} /> : <Spinner />}
              </div>
            ) : (
              <div key="form" className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="move-target">{tmv.space.target}</Label>
                  <NativeSelect
                    id="move-target"
                    aria-label={tmv.space.target}
                    value={target}
                    disabled={loading}
                    onChange={(e) => {
                      setTarget(e.target.value)
                      setOwner(null)
                      setError('')
                    }}
                  >
                    <option value="">{tmv.space.choose}</option>
                    {!home && <option value={PERSONAL}>{tmv.space.personal}</option>}
                    {options.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <Reveal open={!!(tenants.isError && site)}>
                    {tenants.isError && site && (
                      <p role="alert" className="text-xs text-destructive">
                        {tmv.space.loadTargetsFailed}
                      </p>
                    )}
                  </Reveal>
                  <Reveal open={!!(!loading && !tenants.isError && home && options.length === 0)}>
                    {!loading && !tenants.isError && home && options.length === 0 && (
                      <p className="text-xs text-muted-foreground">{tmv.space.noTargets}</p>
                    )}
                  </Reveal>
                </div>
                <Reveal open={!!target}>
                  {target && (
                    <div className="grid gap-4">
                      <div className="grid gap-2" data-slot="move-owner">
                        {data?.ownerRequired && <Badge className="w-fit">{tmv.space.ownerMark}</Badge>}
                        <UserPicker
                          label={tmv.space.owner}
                          value={owner}
                          onChange={setOwner}
                          tenant={target === PERSONAL ? '' : target}
                        />
                        {!data?.ownerRequired && (
                          <p className="text-xs text-muted-foreground">{tmv.space.ownerOptional}</p>
                        )}
                      </div>
                      {/* The check gives way to what it found, and the dialog's height goes along. */}
                      <Steps
                        step={plan.isError ? 'error' : data && !plan.isFetching ? 'plan' : 'checking'}
                        depth={data && !plan.isFetching ? 1 : 0}
                        className="flex min-w-0 flex-col"
                      >
                        {plan.isError ? (
                          <p key="error" role="alert" className="text-sm text-destructive" data-slot="move-plan-error">
                            {tmv.space.checkFailed}: {manageError(plan.error, '')}
                          </p>
                        ) : data && !plan.isFetching ? (
                          <Plan key="plan" plan={data} owner={owner} from={from} />
                        ) : (
                          <p
                            key="checking"
                            className="flex items-center gap-2 text-sm text-muted-foreground"
                            data-slot="move-checking"
                          >
                            <Spinner /> {tmv.space.checking}
                          </p>
                        )}
                      </Steps>
                    </div>
                  )}
                </Reveal>
              </div>
            )}
          </Steps>
        </DialogBody>
        <FormNotice>{error}</FormNotice>
        <DialogFooter>
          {running ? (
            <Button type="button" onClick={onClose} disabled={!finished}>
              {tmv.space.close}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {tmv.space.cancel}
              </Button>
              <Button type="button" busy={start.isPending && tmv.space.starting} disabled={blocked} onClick={go}>
                {tmv.space.confirm}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// What the dry run says, in words.
function Plan({ plan, owner, from }: { plan: SpaceMovePlan; owner: User | null; from?: string }) {
  const t = tmv.space
  const more = plan.removedCount - plan.removed.length
  // The plan has the id of a role of the organization; its name is in the organization's list of roles.
  const custom = [...plan.removed, ...plan.groups].some((x) => !isBuiltInRole(x.role))
  const list = useRoleList(plan.from.id, custom && !plan.from.personal)
  const names = new Map(list.data?.roles.map((r) => [r.id, r.name]))
  const roleName = (role: string) => t.roles[role] ?? spaceRoleName(role, [], names)
  return (
    <PlanBox label={t.plan} slot="move-plan">
      <section className="grid gap-1" data-slot="move-removed">
        <p className="font-medium">{plan.removedCount > 0 ? t.removedTitle(plan.removedCount) : t.removedNone}</p>
        {plan.removed.length > 0 && (
          <ScrollDown as="ul" className="grid max-h-40 gap-0.5 text-xs">
            {plan.removed.map((p) => (
              <li key={p.id} className="min-w-0">
                <span className="font-medium">{p.name}</span>{' '}
                <span className="text-muted-foreground">
                  {p.username} · {roleName(p.role)}
                </span>
              </li>
            ))}
            {more > 0 && <li className="text-muted-foreground">{t.removedMore(more)}</li>}
          </ScrollDown>
        )}
        <p className="text-xs text-muted-foreground">{t.kept(plan.keptCount)}</p>
      </section>
      <section className="grid gap-1" data-slot="move-groups">
        <p className="font-medium">{plan.groupCount > 0 ? t.groupsTitle(plan.groupCount) : t.groupsNone}</p>
        {plan.groups.length > 0 && (
          <ul className="list-disc pl-5 text-xs">
            {plan.groups.map((g) => (
              <li key={g.id}>
                {g.name} <span className="text-muted-foreground">{roleName(g.role)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {plan.ownerRequired && !owner && (
        <p role="alert" className="font-medium text-destructive" data-slot="move-owner-required">
          {t.ownerRequired}
        </p>
      )}
      {plan.storage.blocked ? (
        <p role="alert" className="font-medium text-destructive" data-slot="move-storage">
          {t.storageBlocked(place(plan.storage.from), place(plan.storage.to))}
        </p>
      ) : plan.storage.move ? (
        <p data-slot="move-storage">
          {t.storageMove(place(plan.storage.from), place(plan.storage.to), formatBytes(plan.storage.bytes))}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground" data-slot="move-storage">
          {t.storageStay}
        </p>
      )}
      {plan.attachments?.blocked ? (
        <p role="alert" className="font-medium text-destructive" data-slot="move-attachments">
          {t.attachmentsBlocked}
        </p>
      ) : (
        // Those in the space's own files are part of it, and those that move with its storage are told of there.
        !!plan.attachments?.files &&
        plan.attachments.place !== 'space' &&
        !plan.storage.move && (
          <p className="text-xs text-muted-foreground" data-slot="move-attachments">
            {t.attachments(plan.attachments.files, formatBytes(plan.attachments.bytes ?? 0))}
          </p>
        )
      )}
      <QuotaLine quota={plan.quota} slot="move-quota" />
      {plan.general && plan.general.who !== 'members' && from && (
        <p className="text-xs" data-slot="move-access">
          {tsh.moveEnds(from)}
        </p>
      )}
      {plan.publishing.off && (
        <p className="text-xs" data-slot="move-publishing">
          {t.publishingOff}
        </p>
      )}
    </PlanBox>
  )
}
