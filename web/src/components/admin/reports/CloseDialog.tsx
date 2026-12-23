import { useId, useState, type FormEvent, useRef, type RefObject } from 'react'
import { useQueries } from '@tanstack/react-query'
import { toast } from 'sonner'
import { adminApi, findByUsername, useReportsClose } from '@/api/admin'
import { keys } from '@/api/hooks'
import {
  PERSON_ACTIONS,
  REPORT_ACTIONS,
  REPORT_NOTE_MAX,
  type ReportAction,
  type ReportCloseResult,
  type ReportDetail,
  type ReportPerson,
} from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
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
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { keepMadeFor } from '@/lib/currentTenant'
import { dropKept, useKept, useTold } from '@/lib/kept'
import { useInScope } from '@/lib/scopedClient'
import { apiErrorText } from '@/i18n/apiErrors'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal } from '@/components/ui/motion'
import { tra } from '@/i18n/reportsAdmin'

// Closing one report or several with the same actions and note (docs/api.md, "POST /api/admin/reports/close"). What may
// be done is what the server says of each report (its `actions`): only what fits all of them is offered. A refusal is
// per report, and the report stays open. `onClosed` is given the reports that are not open any more.
export function CloseDialog({
  ids,
  onClose,
  onClosed = () => undefined,
}: {
  ids: string[]
  onClose: () => void
  onClosed?: (ids: string[]) => void
}) {
  // Read once for the dialog: a report that closes meanwhile does not change what is on screen.
  const [wanted] = useState(ids)
  const [first, setFirst] = useState<ReportDetail[] | null>(null)
  // Not watched once they are read: closing makes every list of the console stale, and these would be read again.
  const queries = useQueries({
    queries: (first ? [] : wanted).map((id) => ({
      queryKey: [...keys.reports, 'item', id],
      queryFn: ({ signal }: { signal: AbortSignal }) => adminApi.report(id, signal),
      staleTime: 10_000,
    })),
  })
  const loaded = !first && queries.every((q) => q.data) ? queries.map((q) => q.data!) : null
  if (loaded) setFirst(loaded)
  const failed = queries.some((q) => q.isError && !q.data)
  // Closing is refused while it sends: opened again it would offer the same close to be sent a second time.
  const sending = useRef(false)
  return (
    <Dialog open asks onOpenChange={(o) => !o && !sending.current && onClose()}>
      <DialogContent sheet className="sm:max-w-lg" data-slot="report-close">
        {first ? (
          <Form reports={first} sending={sending} onClose={onClose} onClosed={onClosed} />
        ) : (
          <>
            <DialogTitle>{tra.close.title(wanted.length)}</DialogTitle>
            {failed ? (
              <ErrorState
                error={queries.find((q) => q.isError && !q.data)?.error}
                message={tra.close.loadFailed}
                onRetry={() => queries.forEach((q) => q.isError && void q.refetch())}
              />
            ) : (
              <>
                <p className="sr-only" role="status">
                  {tra.close.loading}
                </p>
                <PanelSkeleton />
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// The actions every report allows, in the contract's order.
export const commonActions = (reports: Pick<ReportDetail, 'actions'>[]): ReportAction[] =>
  REPORT_ACTIONS.filter((a) => reports.every((r) => r.actions.includes(a)))

// Who can be chosen for an action about a person: the owners and members of the reports that are not of a person.
function candidates(reports: ReportDetail[]): { person: ReportPerson; owner: boolean }[] {
  const out = new Map<string, { person: ReportPerson; owner: boolean }>()
  const of = reports.filter((r) => r.kind !== 'person')
  for (const r of of) for (const p of r.owners) out.set(p.id, { person: p, owner: true })
  for (const r of of) for (const p of r.members) if (!out.has(p.id)) out.set(p.id, { person: p, owner: false })
  return [...out.values()]
}

// The person an action would be about where some of the reports are of a person: a report of a person stays about them,
// so with others beside it nobody else can be chosen, and with two such people nobody can.
function reportedPeople(reports: ReportDetail[]): ReportPerson[] {
  if (reports.every((r) => r.kind === 'person')) return []
  return [
    ...new Map(reports.flatMap((r) => (r.kind === 'person' && r.person ? [[r.person.id, r.person]] : []))).values(),
  ]
}

// The choice in the list that stands for an account named by its username.
const OTHER = 'other'

function reason(r: ReportCloseResult): string {
  const own = tra.close.errors as Record<string, string>
  const code = r.error ?? ''
  return own[code] ?? apiErrorText(code, {}) ?? tra.close.errors.unknown
}

function Form({
  reports,
  sending,
  onClose,
  onClosed,
}: {
  reports: ReportDetail[]
  sending: RefObject<boolean>
  onClose: () => void
  onClosed: (ids: string[]) => void
}) {
  const t = tra.close
  const inScope = useInScope()
  const reported = reportedPeople(reports)
  const fits = commonActions(reports)
  const mixed = reported.length > 1 && fits.some((a) => PERSON_ACTIONS.includes(a))
  const actions = mixed ? fits.filter((a) => !PERSON_ACTIONS.includes(a)) : fits
  // Kept for this set of reports, in whatever order they were picked.
  const form = `report-close:${reports
    .map((r) => r.id)
    .sort()
    .join(',')}:`
  // For public pages the takedown is chosen: an action on an account does not take its pages down.
  const [chosen, setChosen] = useKept<Set<ReportAction>>(
    `${form}chosen`,
    new Set(
      reports.every((r) => r.kind === 'public_page') && actions.includes('unpublish_space') ? ['unpublish_space'] : [],
    ),
  )
  const people = reported.length ? [{ person: reported[0]!, owner: false }] : candidates(reports)
  // With nobody to choose from (the space is gone, or an organization's people are not told), a username is asked.
  const unchosen = reported[0]?.id ?? (people.length ? '' : OTHER)
  const [keptPerson, setPerson] = useKept(`${form}person`, unchosen)
  // Someone chosen before may not be among those of the reports any more.
  const offered = keptPerson === OTHER ? !reported.length : people.some((p) => p.person.id === keptPerson)
  const person = offered ? keptPerson : unchosen
  const [username, setUsername] = useKept(`${form}username`, '')
  const [finding, setFinding] = useState(false)
  const [note, setNote] = useKept(`${form}note`, '')
  const [problems, setProblems] = useState<{ note?: string; person?: string }>({})
  const [error, setError] = useState('')
  const [results, setResults] = useState<ReportCloseResult[] | null>(null)
  const close = useReportsClose()
  useTold(sending, finding || close.isPending)
  const ids = { note: useId(), noteError: useId(), person: useId(), personError: useId(), username: useId() }
  // Only what is offered now: a kept choice may name an action that no longer fits.
  const picked = actions.filter((a) => chosen.has(a))
  const needsPerson = picked.some((a) => PERSON_ACTIONS.includes(a)) && reports.some((r) => r.kind !== 'person')
  const n = [...note].length

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (close.isPending || finding) return
    const found: typeof problems = {}
    if (picked.length > 0 && !note.trim()) found.note = t.noteRequired
    if (n > REPORT_NOTE_MAX) found.note = t.tooLong(REPORT_NOTE_MAX)
    if (needsPerson && !person) found.person = t.personRequired
    if (needsPerson && person === OTHER && !username.trim()) found.person = t.usernameRequired
    setProblems(found)
    setError('')
    if (Object.keys(found).length) return
    // Sent for the organization it was confirmed in, however the tab moves while the name is looked up.
    const madeFor = keepMadeFor()
    let who = person
    if (needsPerson && person === OTHER) {
      // The organization whose administrators handle these: a member of it. The site names any account.
      const org = reports[0]!.to === 'organisation' ? (reports[0]!.organization?.id ?? null) : null
      setFinding(true)
      try {
        who = (await inScope(() => findByUsername(username, org)))?.id ?? ''
      } catch {
        return setProblems({ person: t.lookupFailed })
      } finally {
        setFinding(false)
      }
      if (!who) return setProblems({ person: org ? t.memberUnknown : t.usernameUnknown })
    }
    close
      .mutateAsync(
        {
          ids: reports.map((r) => r.id),
          actions: picked,
          ...(needsPerson ? { person: who } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          madeFor,
        },
        {
          onSuccess: ({ results: got }) => {
            onClosed(got.filter((r) => !r.error || r.error === 'conflict' || r.error === 'not_found').map((r) => r.id))
            if (got.every((r) => !r.error && !r.username)) {
              toast.success(t.done(got.length))
              onClose()
            } else setResults(got)
          },
          onError: () => setError(t.failed),
        },
      )
      // Outside the callbacks, which are not run for a dialog that went away with its page while it was sending.
      .then(
        ({ results: got }) => got.every((r) => !r.error) && dropKept(form),
        () => {},
      )
  }

  const cancel = () => {
    dropKept(form)
    onClose()
  }

  if (results) {
    const title = (id: string) => reports.find((r) => r.id === id)?.title ?? id
    const done = results.filter((r) => !r.error)
    const open = results.filter((r) => r.error)
    return (
      <>
        <DialogHeader className="pr-8">
          <DialogTitle>{t.resultsTitle}</DialogTitle>
          <DialogDescription>{t.closedCount(done.length)}</DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-2 text-sm" data-slot="report-results">
          {done
            .filter((r) => r.username)
            .map((r) => (
              <p key={r.id} className="break-words">
                {t.newUsername(title(r.id), r.username!)}
              </p>
            ))}
          {open.length > 0 && (
            <>
              <p>{t.refused}</p>
              <ul className="grid gap-1.5">
                {open.map((r) => (
                  <li key={r.id} className="rounded-lg border border-destructive/40 p-2" data-failed={r.id}>
                    <p className="font-medium break-words">{title(r.id)}</p>
                    <p className="break-words text-danger-text">
                      {r.action ? t.failedAction(tra.actions[r.action], reason(r)) : reason(r)}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t.dismiss}
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid min-w-0 gap-4" noValidate>
      <DialogHeader className="pr-8">
        <DialogTitle>{t.title(reports.length)}</DialogTitle>
        <DialogDescription>{actions.length ? t.help : t.none}</DialogDescription>
      </DialogHeader>
      {actions.length > 0 && (
        <fieldset className="grid min-w-0 gap-0.5">
          <legend className="mb-1 text-sm font-medium">{t.actionsLabel}</legend>
          {actions.map((a) => (
            <label key={a} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-3 text-sm">
              <Checkbox
                checked={chosen.has(a)}
                data-action={a}
                onChange={(e) => {
                  const next = new Set(chosen)
                  if (e.target.checked) next.add(a)
                  else next.delete(a)
                  setChosen(next)
                }}
              />
              <span className="min-w-0 break-words">{tra.actions[a]}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Reveal open={!!mixed}>{mixed && <p className="text-sm text-muted-foreground">{t.mixedPeople}</p>}</Reveal>
      <Reveal open={!!(needsPerson && people.length > 0)}>
        {needsPerson && people.length > 0 && (
          <div className="grid gap-1.5">
            <Label htmlFor={ids.person}>{t.person}</Label>
            <NativeSelect
              id={ids.person}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              aria-invalid={problems.person && person !== OTHER ? true : undefined}
              aria-describedby={problems.person ? ids.personError : undefined}
            >
              {reported.length === 0 && <option value="">{t.choosePerson}</option>}
              {people.map(({ person: p, owner }) => (
                <option key={p.id} value={p.id}>
                  {owner ? t.ownerMark(`${p.name} (${p.username})`) : `${p.name} (${p.username})`}
                </option>
              ))}
              {reported.length === 0 && <option value={OTHER}>{t.otherPerson}</option>}
            </NativeSelect>
            {problems.person && person !== OTHER && (
              <p id={ids.personError} className="text-xs text-destructive">
                {problems.person}
              </p>
            )}
          </div>
        )}
      </Reveal>
      <Reveal open={!!(needsPerson && person === OTHER)}>
        {needsPerson && person === OTHER && (
          <div className="grid gap-1.5">
            <Label htmlFor={ids.username}>{t.username}</Label>
            <Input
              id={ids.username}
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={problems.person ? true : undefined}
              aria-describedby={ids.personError}
            />
            <p
              id={ids.personError}
              className={`text-xs ${problems.person ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {problems.person ?? t.usernameHelp}
            </p>
          </div>
        )}
      </Reveal>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor={ids.note}>{t.note}</Label>
        <Textarea
          id={ids.note}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          aria-invalid={problems.note || n > REPORT_NOTE_MAX ? true : undefined}
          aria-describedby={problems.note ? ids.noteError : undefined}
          className="max-h-[30dvh] min-h-20 break-words"
        />
        {problems.note && (
          <p id={ids.noteError} className="text-xs text-destructive">
            {problems.note}
          </p>
        )}
        <p className="flex justify-between gap-3 text-xs text-muted-foreground">
          <span>{t.noteHelp}</span>
          <span className="shrink-0 tabular-nums">{t.counter(n, REPORT_NOTE_MAX)}</span>
        </p>
      </div>
      <FormNotice>{error}</FormNotice>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={close.isPending || finding} onClick={cancel}>
          {t.cancel}
        </Button>
        <Button type="submit" disabled={close.isPending || finding}>
          {(close.isPending || finding) && <Spinner />}
          {t.confirm(reports.length)}
        </Button>
      </DialogFooter>
    </form>
  )
}
