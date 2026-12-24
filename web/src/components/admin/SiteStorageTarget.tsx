import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { CircleAlert, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  useCheckSiteStorageTarget,
  useDeleteSiteStorageTarget,
  usePutSiteStorageTarget,
  useSiteStorageTarget,
} from '@/api/siteStorage'
import type { SiteStorageTarget as Target } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tst } from '@/i18n/storageTarget'
import { tss } from '@/i18n/siteStorage'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { useAcrossSite } from './TenantScope'
import { SiteReposToDelete } from './SiteReposToDelete'
import { SiteStorageRebuild } from './SiteStorageRebuild'
import { TargetLeftovers } from './TargetLeftovers'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'

const reasonOf = (e: ApiError): string => {
  const reason = (e.body as { reason?: unknown } | undefined)?.reason
  return typeof reason === 'string' && reason !== '' ? reason : e.code
}

// The refusal in words: the reason a `400 invalid` carries (`not_site`, `not_organization`) or else its code.
const errorText = (e: unknown) =>
  e instanceof ApiError
    ? (tss.errors[reasonOf(e)] ?? tst.errors[reasonOf(e)] ?? e.message)
    : e instanceof Error
      ? e.message
      : t.auth.failed

// The site's storage organization (docs/api.md, "The site's storage organization"), in the site console under Storage:
// the GitHub organization that is the storage the site provides to every tenant, whether it works, the earlier ones that
// spaces are still on, and the rebuild of spaces from its repositories. Site administrators only.
export function SiteStorageTarget() {
  const site = useAcrossSite()
  return site ? <Part /> : null
}

// The check of the target, which looks at the repositories to delete too. What it was refused is told where it was asked.
type Asked = 'target' | 'toDelete'
function useCheck(whenNoneLeft: () => void) {
  const check = useCheckSiteStorageTarget()
  const [noneLeft, setNoneLeft] = useState(0)
  // Once the page shows the answer: the button that is given the focus takes none while the check runs.
  useEffect(() => {
    if (noneLeft > 0) whenNoneLeft()
    // Once for each such answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noneLeft])
  const [error, setError] = useState<{ at: Asked; text: string } | null>(null)
  return (at: Asked) => ({
    pending: check.isPending,
    error: error?.at === at ? error.text : '',
    run: () => {
      setError(null)
      check.mutate(undefined, {
        onSuccess: (r) => {
          if (at !== 'toDelete') return
          toast.success(tss.toDelete.checked(r.toDelete.length))
          if (r.toDelete.length === 0) setNoneLeft((n) => n + 1)
        },
        onError: (e) =>
          setError({
            at,
            text: e instanceof ApiError && e.status === 429 ? tst.tooSoon : `${tss.checkFailed}: ${errorText(e)}`,
          }),
      })
    },
  })
}
type Check = ReturnType<ReturnType<typeof useCheck>>

function Part() {
  const targets = useSiteStorageTarget()
  // The button in the list goes with its last entry: the keyboard goes on at the same check of the target.
  const checkButton = useRef<HTMLButtonElement>(null)
  const check = useCheck(() => checkButton.current?.focus())
  if (targets.isPending) return <SectionSkeleton />
  if (targets.isError)
    return (
      <ErrorState
        error={targets.error}
        message={t.fmt.labeled(tss.loadFailed, errorText(targets.error))}
        onRetry={() => void targets.refetch()}
      />
    )
  const { target, old, toDelete } = targets.data
  return (
    <div className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK}`} data-slot="site-storage-target">
      <SettingsSection title={tss.title} description={tss.intro}>
        {target ? (
          <Current target={target} check={check('target')} checkRef={checkButton} />
        ) : (
          <p className="text-sm text-muted-foreground">{tss.none}</p>
        )}
        <Choose target={target} />
      </SettingsSection>
      <SiteReposToDelete items={toDelete} check={target ? check('toDelete') : undefined} />
      <TargetLeftovers targets={[target, ...old]} />
      {target && target.state !== 'broken' && <SiteStorageRebuild target={target} />}
      {old.length > 0 && (
        <SettingsSection title={tst.old} description={tss.oldHelp}>
          <ul className="grid grid-cols-1 gap-2" data-slot="old-targets">
            {old.map((o) => (
              <li key={o.id} className={`min-w-0 rounded-md border p-3 ${CARD_EDGE}`} data-target={o.id}>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 font-medium break-all">{o.owner}</span>
                  <StateBadge target={o} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{tst.spaces(o.spaces)}</p>
              </li>
            ))}
          </ul>
        </SettingsSection>
      )}
    </div>
  )
}

function StateBadge({ target }: { target: Target }) {
  return (
    <Badge
      variant={target.state === 'broken' ? 'destructive' : target.state === 'ok' ? 'secondary' : 'outline'}
      data-state={target.state}
    >
      {tst.states[target.state]}
    </Badge>
  )
}

function reasonText(reason: string): string {
  if (reason === 'not_installed') return tss.notInstalled
  return tst.reasons[reason] ?? tst.reasons.other
}

// The target in use: its organization, state with the reason, the spaces stored there, and the checks.
function Current({
  target,
  check,
  checkRef,
}: {
  target: Target
  check: Check
  checkRef: RefObject<HTMLButtonElement | null>
}) {
  const [removing, setRemoving] = useState(false)
  return (
    <div className={`min-w-0 rounded-md border p-3 ${CARD_EDGE}`} data-slot="current-target" data-state={target.state}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{tst.owner}</span>
        <span className="min-w-0 font-medium break-all">{target.owner}</span>
        <StateBadge target={target} />
      </div>
      {target.state === 'broken' && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-destructive" role="alert">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{reasonText(target.reason)}</span>
        </p>
      )}
      {(target.warnings ?? []).map((w) => (
        <p key={w} className="mt-2 text-sm text-muted-foreground" data-slot="target-warning">
          {tst.warnings[w] ?? w}
        </p>
      ))}
      <p className="mt-1 text-xs text-muted-foreground">
        {tst.spaces(target.spaces)} ·{' '}
        {target.checkedAt ? tst.checked(absoluteTime(target.checkedAt)) : tst.neverChecked}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" ref={checkRef} disabled={check.pending} onClick={check.run}>
          {check.pending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          {check.pending ? tst.checking : tst.check}
        </Button>
        <Button type="button" variant="ghost" className="text-destructive" onClick={() => setRemoving(true)}>
          <Trash2 aria-hidden="true" />
          {tst.remove}
        </Button>
      </div>
      <FormNotice>{check.error}</FormNotice>
      {removing && <Remove spaces={target.spaces} onClose={() => setRemoving(false)} />}
    </div>
  )
}

function Remove({ spaces, onClose }: { spaces: number; onClose: () => void }) {
  const del = useDeleteSiteStorageTarget()
  const [error, setError] = useState('')
  // What the server says is on it, when it refuses (409 conflict): the page may have been older.
  const [held, setHeld] = useState(spaces)
  const go = () => {
    setError('')
    del.mutate(undefined, {
      onSuccess: () => {
        onClose()
        toast.success(tst.removed)
      },
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'conflict') {
          const n = (e.body as { spaces?: number } | undefined)?.spaces
          if (typeof n === 'number') setHeld(n)
        }
        setError(`${tss.removeFailed}: ${errorText(e)}`)
      },
    })
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tst.removeTitle}</AlertDialogTitle>
          <AlertDialogDescription>{tss.removeBody}</AlertDialogDescription>
        </AlertDialogHeader>
        {held > 0 && (
          <p className="text-sm" data-slot="remove-in-use">
            {tss.removeInUse(held)}
          </p>
        )}
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11">{tst.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            className="min-h-11"
            disabled={del.isPending}
            onClick={(e) => {
              e.preventDefault()
              go()
            }}
          >
            {del.isPending && <Spinner />}
            {tst.removeConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Setting it: the server lists no installations to claim (an installation nobody holds is not known to it), so the
// administrator gives the installation's id. Another installation than the one in use makes a new target; the old one
// stays while spaces are on it. The note on GitHub's terms is shown with the choice.
function Choose({ target }: { target: Target | null }) {
  const put = usePutSiteStorageTarget()
  const id = useId()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const parsed = /^[0-9]+$/.test(value.trim()) ? Number(value.trim()) : 0
  const bad = value.trim() !== '' && parsed <= 0
  const same = target !== null && parsed === target.installation
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    setError('')
    if (parsed <= 0) return
    put.mutate(
      { kind: 'github', installation: parsed },
      {
        onSuccess: () => {
          setValue('')
          toast.success(tss.saved)
        },
        onError: (err) => setError(`${tss.saveFailed}: ${errorText(err)}`),
      },
    )
  }
  const tosNote = (
    <p
      className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-sm ${CARD_EDGE}`}
      data-slot="site-tos"
    >
      {tss.tos}
    </p>
  )
  const idField = (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-inst`}>{tss.installation}</Label>
      <Input
        id={`${id}-inst`}
        className="min-h-11 sm:min-h-9"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={value}
        aria-invalid={bad || undefined}
        onChange={(e) => setValue(e.target.value)}
      />
      <p className="text-xs text-muted-foreground">{bad ? tss.installationInvalid : tss.installationHelp}</p>
    </div>
  )
  const plain = (
    <form onSubmit={submit} className="grid min-w-0 gap-3" aria-label={tss.title}>
      {tosNote}
      {idField}
      <FormNotice>{error}</FormNotice>
      <div>
        <Button type="submit" disabled={put.isPending || parsed <= 0 || (same && target?.state === 'ok')}>
          {put.isPending && <Spinner />}
          {put.isPending ? tss.saving : target && !same ? tss.change : tss.save}
        </Button>
      </div>
    </form>
  )
  if (target) return plain
  const g = tsg.siteStorage
  const steps: GuideStepDef[] = [
    {
      id: 'org',
      title: g.org.title,
      outside: true,
      body: <p>{g.org.body}</p>,
      links: [{ label: g.org.open, href: 'https://github.com/organizations/plan' }],
    },
    { id: 'install', title: g.install.title, outside: true, body: <p>{g.install.body}</p> },
    {
      id: 'id',
      title: g.id.title,
      outside: false,
      body: <p>{g.id.body}</p>,
      children: (
        <>
          {tosNote}
          {idField}
          <FormNotice>{error}</FormNotice>
        </>
      ),
      ready: parsed > 0,
      hint: g.id.needed,
    },
  ]
  return (
    <GuideSwitch
      initial="guide"
      guide={
        <Guide
          title={g.title}
          intro={g.intro}
          steps={steps}
          finish={{ label: g.id.action, onClick: () => submit(), pending: put.isPending }}
        />
      }
      form={plain}
    />
  )
}
