import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { adminApi, reportCopyUrl, reportFileUrl, useReport, useReportChange } from '@/api/admin'
import { CARD_EDGE } from '@/lib/density'
import { keys } from '@/api/hooks'
import { REPORT_NOTE_MAX, type ReportCopy, type ReportDetail } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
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
import { Textarea } from '@/components/ui/textarea'
import { formatBytes } from '@/lib/bytes'
import { isIconName } from '@/lib/icons/useIcons'
import { dropKept, useKept } from '@/lib/kept'
import { absoluteTime } from '@/lib/time'
import { tfl } from '@/i18n/filter'
import { tmo } from '@/i18n/moderation'
import { tra } from '@/i18n/reportsAdmin'
import { useScope } from '../TenantScope'
import { CloseDialog } from './CloseDialog'
import { PageIcon } from '@/components/icons/PageIcon'
import { ReportBadges, siteAddress, useNow, type ReportsOnly } from './shared'

// One report: what was reported, who said what, the copies that were kept, what was decided, and the buttons to close,
// hold or withdraw. Reading a copy is audited by the server; handling a report opens no space.
export function ReportDetailView({ id, onOnly }: { id: string; onOnly: (only: ReportsOnly) => void }) {
  const q = useReport(id)
  if (q.isPending)
    return (
      <>
        <DialogTitle className="sr-only">{tra.title}</DialogTitle>
        <PanelSkeleton />
      </>
    )
  if (q.isError)
    return (
      <>
        <DialogTitle className="sr-only">{tra.title}</DialogTitle>
        <ErrorState error={q.error} message={tra.detail.loadFailed} onRetry={() => void q.refetch()} />
      </>
    )
  return <Body r={q.data} onOnly={onOnly} />
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}

const time = (iso: string) => <time dateTime={iso}>{absoluteTime(iso)}</time>

function Body({ r, onOnly }: { r: ReportDetail; onOnly: (only: ReportsOnly) => void }) {
  const d = tra.detail
  const now = useNow()
  const change = useReportChange()
  const [closing, setClosing] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const canWithdraw = !!r.outcome && r.outcome.actions.length > 0 && !r.outcome.overturned

  const hold = () =>
    change.mutate(
      { id: r.id, change: { held: !r.held } },
      {
        onSuccess: () => toast.success(r.held ? d.released : d.held),
        onError: () => toast.error(d.changeFailed),
      },
    )

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="break-words">{r.title}</DialogTitle>
        <DialogDescription render={<div />}>
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">{tmo.kinds[r.kind]}</Badge>
            <span>{tmo.categories[r.category]}</span>
            <ReportBadges report={r} now={now} />
          </span>
        </DialogDescription>
      </DialogHeader>
      <DialogBody data-report-state={r.state}>
        <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
          {r.url && (
            <Field label={d.address}>
              <a
                href={r.url}
                target="_blank"
                rel="noreferrer"
                className="break-all underline underline-offset-4 touch-hit-y"
              >
                {r.url}
              </a>
            </Field>
          )}
          {r.space?.name && <Field label={d.space}>{r.space.name}</Field>}
          {r.person && (
            <Field label={d.person}>
              {r.person.name} <span className="text-muted-foreground">({r.person.username})</span>
            </Field>
          )}
          {r.organization && <Field label={d.organization}>{r.organization.name}</Field>}
          <Field label={d.count}>{r.count}</Field>
          <Field label={d.created}>{time(r.created)}</Field>
          <Field label={d.last}>{time(r.last)}</Field>
          {r.state === 'open' && <Field label={d.due}>{time(r.due)}</Field>}
        </dl>
        {r.earlier && r.earlier.action + r.earlier.none > 0 && (
          <p className="text-sm text-muted-foreground" data-slot="report-earlier">
            {(r.earlier.about === 'person' ? d.earlierPerson : d.earlierSpace)(r.earlier.action, r.earlier.none)}
          </p>
        )}
        {(r.person || r.space?.id) && (
          <div className="flex min-w-0 flex-wrap gap-2">
            {r.person && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOnly({ person: r.person!.id, name: r.person!.name || r.person!.username })}
              >
                {d.allOfPerson}
              </Button>
            )}
            {r.space?.id && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOnly({ space: r.space!.id, name: r.space!.name || siteAddress(r.url) || r.title })}
              >
                {d.allOfSpace}
              </Button>
            )}
          </div>
        )}
        <section className="grid min-w-0 gap-2">
          <h3 className="text-sm font-semibold">{d.entries}</h3>
          <ul className="divide-y rounded-lg border" data-slot="report-entries">
            {r.entries.map((e, i) => (
              <li key={i} className={`grid min-w-0 gap-1 px-3 py-2 ${CARD_EDGE}`}>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
                  <span className="min-w-0 break-words">
                    <span className="font-medium text-foreground">
                      {e.filter ? tfl.words.reporter : (e.user?.name ?? d.deletedUser)}
                    </span>{' '}
                    · {tmo.categories[e.category]}
                  </span>
                  {time(e.created)}
                </div>
                <p
                  className={`text-sm break-words whitespace-pre-wrap select-text ${e.text ? '' : 'text-muted-foreground'}`}
                >
                  {e.text || d.noText}
                </p>
              </li>
            ))}
          </ul>
          {r.count > r.entries.length && (
            <p className="text-xs text-muted-foreground">{d.moreEntries(r.count - r.entries.length)}</p>
          )}
        </section>
        <Copies r={r} />
        {r.outcome && <Outcome r={r} />}
      </DialogBody>
      <DialogFooter>
        {canWithdraw && (
          <Button type="button" variant="outline" onClick={() => setWithdrawing(true)}>
            {d.withdraw}
          </Button>
        )}
        <Button type="button" variant="outline" busy={change.isPending && (r.held ? d.release : d.hold)} onClick={hold}>
          {r.held ? d.release : d.hold}
        </Button>
        {r.state === 'open' && (
          <Button type="button" onClick={() => setClosing(true)}>
            {d.close}
          </Button>
        )}
      </DialogFooter>
      {closing && <CloseDialog ids={[r.id]} onClose={() => setClosing(false)} />}
      {withdrawing && <Withdraw id={r.id} onClose={() => setWithdrawing(false)} />}
    </>
  )
}

function Outcome({ r }: { r: ReportDetail }) {
  const d = tra.detail
  const o = r.outcome!
  return (
    <section className={`grid min-w-0 gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="report-outcome">
      <h3 className="text-sm font-semibold">{d.decision}</h3>
      <p className="text-sm break-words">
        {o.actions.length ? o.actions.map((a) => tra.actions[a]).join(tmo.notice.acted.join) : tra.badge.noAction}
      </p>
      {o.note && (
        <p className="text-sm break-words whitespace-pre-wrap select-text" data-slot="report-note">
          {o.note}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {o.by ? d.decidedBy(o.by.name, absoluteTime(o.at)) : d.decidedAt(absoluteTime(o.at))}
      </p>
      {o.overturned && (
        <div className="grid gap-1 border-t pt-2">
          <p className="text-sm">{d.overturnedAt(absoluteTime(o.overturned.at))}</p>
          {o.overturned.note && (
            <p className="text-sm break-words whitespace-pre-wrap select-text">{o.overturned.note}</p>
          )}
        </div>
      )}
    </section>
  )
}

function Copies({ r }: { r: ReportDetail }) {
  const d = tra.detail
  const [picked, setPicked] = useState<number | null>(null)
  // The newest first shown: it is the version reported last.
  const copy = r.copies.find((c) => c.n === picked) ?? r.copies.at(-1)
  if (!copy) return null
  return (
    <section className="grid min-w-0 gap-2" data-slot="report-copies">
      <h3 className="text-sm font-semibold">{d.copies}</h3>
      {r.copies.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {r.copies.map((c) => (
            <Button
              key={c.n}
              type="button"
              size="sm"
              variant={c.n === copy.n ? 'secondary' : 'outline'}
              aria-pressed={c.n === copy.n}
              onClick={() => setPicked(c.n)}
            >
              {d.copy(c.n, absoluteTime(c.created))}
            </Button>
          ))}
        </div>
      )}
      <OneCopy key={copy.n} id={r.id} copy={copy} />
    </section>
  )
}

function OneCopy({ id, copy }: { id: string; copy: ReportCopy }) {
  const d = tra.detail
  const scope = useScope()
  const [images, setImages] = useState(false)
  const kept = copy.files.map((f, m) => ({ ...f, m })).filter((f) => f.kept && f.type.startsWith('image/'))
  return (
    <div className="grid min-w-0 gap-2">
      {copy.editor && <p className="text-xs text-muted-foreground">{d.editor(copy.editor)}</p>}
      {copy.format === 'html' ? (
        // The page as it was served, in a frame that runs and loads nothing (the server's policy says so too).
        // The frame's color scheme keeps a copy with dark colors readable: without it, its light text is on white.
        <iframe
          sandbox=""
          src={reportCopyUrl(id, copy.n, scope)}
          title={d.frame(copy.n)}
          className="h-80 w-full rounded-lg border bg-white [color-scheme:light]"
          data-slot="report-frame"
        />
      ) : (
        <CopyData id={id} n={copy.n} format={copy.format} />
      )}
      {copy.files.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <h4 className="text-xs font-medium text-muted-foreground">{d.files}</h4>
          <ul className="grid min-w-0 gap-1 text-sm" data-slot="report-files">
            {copy.files.map((f, m) => (
              <li key={m} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className="min-w-0 break-all">{f.name}</span>
                <span className="text-xs text-muted-foreground">
                  {formatBytes(f.bytes)}
                  {f.kept ? '' : ` · ${d.notKept}`}
                </span>
              </li>
            ))}
          </ul>
          {kept.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              aria-expanded={images}
              onClick={() => setImages((x) => !x)}
            >
              {images ? d.hideImages : d.showImages}
            </Button>
          )}
          {images && (
            <div className="grid items-start gap-2 sm:grid-cols-2" data-slot="report-images">
              {kept.map((f) => (
                <img
                  key={f.m}
                  src={reportFileUrl(id, copy.n, f.m, scope)}
                  alt={d.image(f.name)}
                  className="h-auto max-w-full rounded-lg border"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// A page's text, or the facts of a space, a person or a site, as plain text.
function CopyData({ id, n, format }: { id: string; n: number; format: 'markdown' | 'facts' }) {
  const d = tra.detail
  const q = useQuery({
    queryKey: [...keys.reports, 'copy', id, n],
    queryFn: async ({ signal }) =>
      format === 'markdown'
        ? { text: (await adminApi.reportText(id, n, signal)).text }
        : { facts: await adminApi.reportFacts(id, n, signal) },
    staleTime: 60_000,
  })
  if (q.isPending) return <Spinner />
  if (q.isError) return <ErrorState error={q.error} message={d.copyFailed} onRetry={() => void q.refetch()} />
  if ('text' in q.data)
    return (
      <pre
        className={`max-h-80 min-w-0 overflow-auto rounded-lg border p-3 font-sans text-sm break-words whitespace-pre-wrap ${CARD_EDGE}`}
        data-slot="report-text"
        tabIndex={0}
      >
        {q.data.text}
      </pre>
    )
  const f = q.data.facts
  return (
    <dl className={`grid min-w-0 gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="report-facts">
      <Field label={d.name}>{f.name}</Field>
      {f.icon && (
        <Field label={d.icon}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <PageIcon icon={f.icon} />
            {isIconName(f.icon) && <span className="min-w-0 break-all">{f.icon}</span>}
          </span>
        </Field>
      )}
      {f.username && <Field label={d.username}>{f.username}</Field>}
      {f.url && <Field label={d.url}>{f.url}</Field>}
      {f.owners && f.owners.length > 0 && (
        <Field label={d.owners}>{f.owners.map((o) => `${o.name} (${o.username})`).join(', ')}</Field>
      )}
    </dl>
  )
}

function Withdraw({ id, onClose }: { id: string; onClose: () => void }) {
  const d = tra.detail
  const change = useReportChange()
  const form = `report-withdraw:${id}:`
  const [note, setNote] = useKept(`${form}note`, '')
  const [error, setError] = useState('')
  const field = useId()
  const n = [...note].length
  const submit = () => {
    setError('')
    change
      .mutateAsync(
        { id, change: { overturned: true, ...(note.trim() ? { note: note.trim() } : {}) } },
        {
          onSuccess: () => {
            toast.success(d.withdrawn)
            onClose()
          },
          onError: () => setError(d.changeFailed),
        },
      )
      // Outside the callbacks, which are not run for a dialog that went away with its page while it was sending.
      .then(
        () => dropKept(form),
        () => {},
      )
  }
  const cancel = () => {
    dropKept(form)
    onClose()
  }
  // Not while it is on its way: opened again it would offer the same note to be sent a second time.
  return (
    <Dialog open asks onOpenChange={(o) => !o && !change.isPending && onClose()}>
      <DialogContent sheet className="sm:max-w-md" data-slot="report-withdraw">
        <DialogHeader className="pr-8">
          <DialogTitle>{d.withdrawTitle}</DialogTitle>
          <DialogDescription>{d.withdrawHelp}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={field}>{d.withdrawNote}</Label>
          <Textarea
            id={field}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="max-h-[30dvh] min-h-20 break-words"
          />
          <p className={`text-xs ${n > REPORT_NOTE_MAX ? 'text-danger-text' : 'text-muted-foreground'}`}>
            {tra.close.counter(n, REPORT_NOTE_MAX)}
          </p>
        </div>
        <FormNotice>{error}</FormNotice>
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={change.isPending} onClick={cancel}>
            {tra.close.cancel}
          </Button>
          <Button
            type="button"
            busy={change.isPending && d.withdrawConfirm}
            disabled={n > REPORT_NOTE_MAX}
            onClick={submit}
          >
            {d.withdrawConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
