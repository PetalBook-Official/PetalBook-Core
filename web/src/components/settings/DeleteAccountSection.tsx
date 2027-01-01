import { adminPreload } from '@/lib/preload'
import { isAdminPath } from '@/lib/realm'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Download, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, ensureFresh } from '@/api/client'
import {
  ACCOUNT_DELETION_KEY,
  useAccountDeletionPlan,
  useAskAccountDeletion,
  type AccountDeletionPlan,
  type DeletionBlocker,
  type DeletionMode,
} from '@/api/accountDeletion'
import { applySession } from '@/api/hooks'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { fitScreen } from '@/components/admin/manage/shared'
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
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { adminPath } from '@/lib/urls'
import { useReachable } from '@/components/admin/useConsolePath'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { SettingsLine } from './SettingsParts'
import { ACCOUNT_DATA_PATH, settingsPath } from './sections'
import { useSettingsLink } from './useSettings'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { CARD_EDGE } from '@/lib/density'
import { Radio } from '@/components/ui/radio'
import { Reveal } from '@/components/ui/motion'

// Delete account (docs/api.md, "Deleting your own account"), the last row of the profile. Pressing it shows what deleting does, what
// keeps it from being done now (each with where to fix it), a way to export one's data first, and a dialog that shows
// the plan, asks when (in the server's number of days, or now) and for the username typed. The request asks the person
// to verify again (the client does it by itself), and ends every session: the page goes to the sign-in page, and a
// notice says when the deletion happens and how to cancel it.
export function DeleteAccountSection({ username }: { username: string }) {
  const plan = useAccountDeletionPlan()
  const [open, setOpen] = useState(false)
  const toData = useSettingsLink()
  const p = plan.data
  const blocked = (p?.blockers.length ?? 0) > 0
  return (
    <>
      <SettingsLine
        title={tda.title}
        headingId="delete-account-heading"
        buttonProps={{ 'data-delete-account-row': '' }}
        panel={
          <div className="flex flex-col gap-3" data-slot="delete-account">
            <p>{tda.intro}</p>
            {/* The line has its room while the number of days is read. */}
            <p
              key={p ? 'grace' : 'wait'}
              className={`text-muted-foreground ${p ? 'pb-fade' : 'invisible'}`}
              aria-hidden={!p}
            >
              {tda.grace(p?.graceDays ?? 30)}
            </p>
            {/* Mostly nothing keeps the deletion from being done: what does opens its room. */}
            <Reveal open={(plan.isError && !p) || blocked}>
              {plan.isError && !p ? (
                <ErrorState
                  error={plan.error}
                  message={t.fmt.labeled(tda.loadFailed, plan.error.message)}
                  onRetry={() => void plan.refetch()}
                />
              ) : (
                blocked && <Blockers blockers={p!.blockers} />
              )}
            </Reveal>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                render={<Link to={ACCOUNT_DATA_PATH} {...toData} />}
                data-delete-account-export
              >
                <Download aria-hidden="true" />
                {tda.exportFirst}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!p || blocked}
                onClick={() => setOpen(true)}
                data-delete-account-open
              >
                <Trash2 aria-hidden="true" />
                {tda.open}
              </Button>
            </div>
          </div>
        }
      />
      {open && p && <DeleteAccountDialog plan={p} username={username} onClose={() => setOpen(false)} />}
    </>
  )
}

// What keeps the deletion from being done now, each with the place where the person fixes it.
function Blockers({ blockers }: { blockers: DeletionBlocker[] }) {
  const reach = useReachable()
  return (
    <div
      role="alert"
      className={`grid gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 ${CARD_EDGE}`}
      data-slot="delete-account-blockers"
    >
      <p className="font-medium text-destructive">{tda.blockedTitle}</p>
      <ul className="grid gap-3">
        {blockers.map((b) => (
          <li key={b.reason} className="grid gap-1" data-blocker={b.reason}>
            <p>{tda.blockers[b.reason] ?? b.message}</p>
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {b.reason === 'last_admin' && reach(adminPath('users')) && (
                <li>
                  <BlockerLink to={adminPath('users')}>{tda.toUsers}</BlockerLink>
                </li>
              )}
              {(b.tenants ?? []).map((o) => (
                <li key={o.id}>
                  {reach(adminPath('users', undefined, o.id)) ? (
                    <BlockerLink to={adminPath('users', undefined, o.id)}>{tda.orgMembers(o.name)}</BlockerLink>
                  ) : (
                    o.name
                  )}
                </li>
              ))}
              {(b.spaces ?? []).map((s) => (
                <li key={s.id}>
                  <BlockerLink to={settingsPath('members', s.id)}>{tda.spaceMembers(s.name)}</BlockerLink>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

// A link a finger can press: 44px tall on a touch screen, the height of a line otherwise.
function BlockerLink({ to, children }: { to: string; children: string }) {
  // To another section: a move inside the open settings.
  const link = useSettingsLink()
  return (
    <Link
      to={to}
      {...(isAdminPath(to) ? adminPreload : null)}
      {...(to.startsWith('/settings/') ? link : null)}
      className="inline-flex min-h-6 items-center text-primary underline underline-offset-4 touch-hit"
    >
      {children}
    </Link>
  )
}

function DeleteAccountDialog({
  plan,
  username,
  onClose,
}: {
  plan: AccountDeletionPlan
  username: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const ask = useAskAccountDeletion()
  const [mode, setMode] = useState<DeletionMode>('scheduled')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const ok = typed.trim() === username

  const confirm = async () => {
    if (!ok || ask.isPending) return
    setError('')
    // Asked before the request, so a passkey prompt comes from the person's own press.
    if (!(await ensureFresh())) return
    ask.mutate(
      { mode, confirm: typed.trim() },
      {
        onSuccess: (r) => {
          toast.success(r.deletion.mode === 'now' ? tda.doneNow : tda.doneScheduled(absoluteTime(r.deletion.due)), {
            duration: Infinity,
            closeButton: true,
          })
          // Every session of the account ended, this one too.
          applySession(qc, null)
          navigate('/login', { replace: true })
        },
        onError: (e) => {
          setError(t.fmt.labeled(tda.failed, e instanceof Error ? e.message : ''))
          // A blocker that appeared meanwhile: the section lists it.
          if (e instanceof ApiError && e.code === 'deletion_blocked')
            void qc.invalidateQueries({ queryKey: ACCOUNT_DELETION_KEY })
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className={`${fitScreen} sm:max-w-xl`} data-slot="delete-account-dialog">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void confirm()
          }}
        >
          <DialogHeader>
            <DialogTitle>{tda.dialogTitle(username)}</DialogTitle>
            <DialogDescription>{tda.intro}</DialogDescription>
          </DialogHeader>
          <Plan plan={plan} />
          <fieldset className="grid gap-2" data-slot="delete-account-mode">
            <legend className="mb-1 text-sm font-medium">{tda.modeLabel}</legend>
            <div role="radiogroup" aria-label={tda.modeLabel} className="grid gap-2">
              {(['scheduled', 'now'] as const).map((m) => (
                <label
                  key={m}
                  className={`${CHECK_LABEL} cursor-pointer touch-hit-y gap-x-3 rounded-lg border px-3 py-2 text-sm transition-colors duration-fast keys:has-[:focus-visible]:ring-3 keys:has-[:focus-visible]:ring-ring/50 ${mode === m ? (m === 'now' ? 'border-destructive bg-destructive/5' : 'border-brand bg-brand/5') : ''} ${CARD_EDGE}`}
                >
                  <Radio
                    name="delete-account-mode"
                    value={m}
                    className={CHECK_LINE}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                  />
                  <span className="grid gap-0.5">
                    <span className="font-medium">{m === 'now' ? tda.now : tda.scheduled(plan.graceDays)}</span>
                    <span className="text-xs text-muted-foreground">
                      {m === 'now' ? tda.nowHelp : tda.scheduledHelp(plan.graceDays)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor="delete-account-confirm">{tda.typeLabel}</Label>
            <code className="rounded-md bg-muted px-2 py-1 text-sm break-all select-all">{username}</code>
            <Input
              id="delete-account-confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <p className="text-xs text-muted-foreground">{tda.verifyNote}</p>
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tda.cancel}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              busy={ask.isPending && tda.confirm}
              disabled={!ok}
              data-delete-account-confirm
            >
              {tda.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// What ends with the account, the counts that are not zero.
const revoked = (p: AccountDeletionPlan): string[] =>
  (['tokens', 'grants', 'passkeys', 'identities', 'sessions'] as const)
    .filter((k) => p.revoke[k] > 0)
    .map((k) => tda.revoke[k](p.revoke[k]))

// The plan, from the server's records: the spaces deleted, handed over and left, and what stops working.
function Plan({ plan: p }: { plan: AccountDeletionPlan }) {
  return (
    <div className="grid gap-3 text-sm" data-slot="delete-account-plan">
      <section className="grid gap-1" data-slot="plan-delete">
        <h4 className="font-medium">{tda.deleteHeading}</h4>
        <ul className="grid gap-0.5">
          {p.delete.map((d) => (
            <li key={d.space.id}>
              {d.space.personal ? tda.personal : d.space.name}
              <span className="text-muted-foreground"> · {formatBytes(d.bytes)}</span>
            </li>
          ))}
        </ul>
      </section>
      {p.transfer.length > 0 && (
        <section className="grid gap-1" data-slot="plan-transfer">
          <h4 className="font-medium">{tda.transferHeading}</h4>
          <ul className="grid gap-0.5">
            {p.transfer.map((x) => (
              <li key={x.space.id}>
                {x.space.name} <span className="text-muted-foreground">· {tda.transferTo(x.to.username)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {p.leave.length > 0 && (
        <section className="grid gap-1" data-slot="plan-leave">
          <h4 className="font-medium">{tda.leaveHeading}</h4>
          <ul className="grid gap-0.5">
            {p.leave.map((l) => (
              <li key={l.space.id}>{l.space.name}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="grid gap-0.5" data-slot="plan-revoke">
        <h4 className="font-medium">{tda.revokeHeading}</h4>
        <p>{revoked(p).length > 0 ? t.fmt.list(revoked(p)) : tda.revokeNone}</p>
        {p.revoke.connections.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {tda.connections(t.fmt.list(p.revoke.connections.map((c) => c.name)))}
          </p>
        )}
        {p.groups > 0 && <p className="text-xs text-muted-foreground">{tda.groups(p.groups)}</p>}
      </section>
      <p className="text-xs text-muted-foreground">{tda.kept}</p>
    </div>
  )
}
