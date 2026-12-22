import { useId, useState, type FormEvent } from 'react'
import { useQueries } from '@tanstack/react-query'
import { toast } from 'sonner'
import { adminApi, useReportsClose } from '@/api/admin'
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
import { FormMessage } from '@/components/auth/Field'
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
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { apiErrorText } from '@/i18n/apiErrors'
import { tra } from '@/i18n/reportsAdmin'

// Closing one report or several with the same actions and note (docs/api.md, "POST /api/admin/reports/close"). What may
// be done is what the server says of each report (its `actions`): only what fits all of them is offered. A refusal is
// per report, and the report stays open.
export function CloseDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  // Read once for the dialog: a report that closes meanwhile does not change what is on screen.
  const [wanted] = useState(ids)
  const queries = useQueries({
    queries: wanted.map((id) => ({
      queryKey: [...keys.reports, 'item', id],
      queryFn: ({ signal }: { signal: AbortSignal }) => adminApi.report(id, signal),
      staleTime: 10_000,
    })),
  })
  const [first, setFirst] = useState<ReportDetail[] | null>(null)
  const loaded = queries.every((q) => q.data) ? queries.map((q) => q.data!) : null
  if (!first && loaded) setFirst(loaded)
  const failed = queries.some((q) => q.isError && !q.data)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className="sm:max-w-lg" data-slot="report-close">
        {first ? (
          <Form reports={first} onClose={onClose} />
        ) : (
          <>
            <DialogTitle>{tra.close.title(wanted.length)}</DialogTitle>
            {failed ? (
              <ErrorState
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

function reason(r: ReportCloseResult): string {
  const own = tra.close.errors as Record<string, string>
  const code = r.error ?? ''
  return own[code] ?? apiErrorText(code, {}) ?? tra.close.errors.unknown
}

function Form({ reports, onClose }: { reports: ReportDetail[]; onClose: () => void }) {
  const t = tra.close
  const actions = commonActions(reports)
  // For public pages the takedown is chosen: an action on an account does not take its pages down.
  const [chosen, setChosen] = useState<Set<ReportAction>>(
    () =>
      new Set(
        reports.every((r) => r.kind === 'public_page') && actions.includes('unpublish_space')
          ? ['unpublish_space']
          : [],
      ),
  )
  const [person, setPerson] = useState('')
  const [note, setNote] = useState('')
  const [problems, setProblems] = useState<{ note?: string; person?: string }>({})
  const [error, setError] = useState('')
  const [results, setResults] = useState<ReportCloseResult[] | null>(null)
  const close = useReportsClose()
  const ids = { note: useId(), noteError: useId(), person: useId(), personError: useId() }
  const picked = REPORT_ACTIONS.filter((a) => chosen.has(a))
  const needsPerson = picked.some((a) => PERSON_ACTIONS.includes(a)) && reports.some((r) => r.kind !== 'person')
  const people = candidates(reports)
  const n = [...note].length

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (close.isPending) return
    const found: typeof problems = {}
    if (picked.length > 0 && !note.trim()) found.note = t.noteRequired
    if (n > REPORT_NOTE_MAX) found.note = t.tooLong(REPORT_NOTE_MAX)
    if (needsPerson && !person) found.person = t.personRequired
    setProblems(found)
    setError('')
    if (Object.keys(found).length) return
    close.mutate(
      {
        ids: reports.map((r) => r.id),
        actions: picked,
        ...(needsPerson ? { person } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: ({ results: got }) => {
          if (got.every((r) => !r.error && !r.username)) {
            toast.success(t.done(got.length))
            onClose()
          } else setResults(got)
        },
        onError: () => setError(t.failed),
      },
    )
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
              <p>{t.stillOpen}</p>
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
    <form onSubmit={submit} className="grid min-w-0 gap-4" noValidate>
      <DialogHeader className="pr-8">
        <DialogTitle>{t.title(reports.length)}</DialogTitle>
        <DialogDescription>{actions.length ? t.help : t.none}</DialogDescription>
      </DialogHeader>
      {actions.length > 0 && (
        <fieldset className="grid min-w-0 gap-0.5">
          <legend className="mb-1 text-sm font-medium">{t.actionsLabel}</legend>
          {actions.map((a) => (
            <label key={a} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 shrink-0"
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
      {needsPerson && (
        <div className="grid gap-1.5">
          <Label htmlFor={ids.person}>{t.person}</Label>
          <NativeSelect
            id={ids.person}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            aria-invalid={problems.person ? true : undefined}
            aria-describedby={problems.person ? ids.personError : undefined}
          >
            <option value="">{t.choosePerson}</option>
            {people.map(({ person: p, owner }) => (
              <option key={p.id} value={p.id}>
                {owner ? t.ownerMark(`${p.name} (${p.username})`) : `${p.name} (${p.username})`}
              </option>
            ))}
          </NativeSelect>
          {problems.person && (
            <p id={ids.personError} className="text-xs text-destructive">
              {problems.person}
            </p>
          )}
        </div>
      )}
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
      <FormMessage>{error}</FormMessage>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" disabled={close.isPending}>
          {close.isPending && <Spinner />}
          {t.confirm(reports.length)}
        </Button>
      </DialogFooter>
    </form>
  )
}
