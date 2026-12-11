import { useId, useState, type FormEvent } from 'react'
import { ImageIcon, Reply } from 'lucide-react'
import { toast } from 'sonner'
import { feedbackScreenshotUrl, useCloseFeedback, useFeedbackItem, useFeedbackList } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { FeedbackDetail, FeedbackItem, FeedbackState, FeedbackTo } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, PageFallback, Spinner } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tfba } from '@/i18n/feedbackAdmin'
import { useScope } from './TenantScope'

// What people sent from the app's "Send feedback" (docs/api.md, "Feedback"), in the console that reads it: the site's
// console reads what was sent to the site (`to=site`), an organisation's console what was sent to the organisation. A
// list, newest first, the open or the closed; an item opens in a sheet to read it whole, and to close it with an optional
// reply. Everything the sender wrote is shown as plain text.

const MAX_REPLY = 2000
const STATES: FeedbackState[] = ['open', 'closed']

// The two consoles' pages (the nav loads a page without props).
export const SiteFeedback = () => <FeedbackPanel to="site" />
export const OrgFeedback = () => <FeedbackPanel to="organisation" />

function FeedbackPanel({ to }: { to: FeedbackTo }) {
  const [state, setState] = useState<FeedbackState>('open')
  const [opened, setOpened] = useState<string | null>(null)
  const q = useFeedbackList(to, state)
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <div className="grid min-w-0 max-w-3xl gap-4" data-slot="feedback-panel">
      <div role="group" aria-label={tfba.filter.label} className="flex min-w-0 flex-wrap gap-2">
        {STATES.map((s) => (
          <Button
            key={s}
            type="button"
            size="sm"
            variant={state === s ? 'default' : 'outline'}
            aria-pressed={state === s}
            data-state-filter={s}
            onClick={() => setState(s)}
          >
            {tfba.filter[s]}
          </Button>
        ))}
      </div>
      {q.isPending ? (
        <PageFallback />
      ) : q.isError ? (
        <ErrorState message={tfba.loadFailed} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-slot="feedback-empty">
          {tfba.empty[state]}
        </p>
      ) : (
        <ul className="grid min-w-0 gap-2" data-slot="feedback-list">
          {items.map((f) => (
            <Row key={f.id} f={f} onOpen={() => setOpened(f.id)} />
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          {q.isFetchingNextPage ? <Spinner /> : null}
          {tfba.more}
        </Button>
      )}
      <Dialog open={opened !== null} onOpenChange={(o) => !o && setOpened(null)}>
        <DialogContent sheet className="sm:max-w-2xl" data-slot="feedback-detail">
          {opened !== null && <Detail id={opened} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Row({ f, onOpen }: { f: FeedbackItem; onOpen: () => void }) {
  const kind = tfba.kinds[f.kind]
  return (
    <li data-slot="feedback-row" data-feedback={f.id} data-state={f.state}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={tfba.row.open(kind, f.from.name)}
        className="grid min-h-11 w-full min-w-0 gap-1.5 rounded-lg border p-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="secondary" data-kind={f.kind}>
            {kind}
          </Badge>
          {f.hasScreenshot && (
            <span
              className="inline-flex items-center text-muted-foreground"
              data-slot="feedback-shot"
              title={tfba.row.screenshot}
            >
              <ImageIcon className="size-4" aria-hidden="true" />
              <span className="sr-only">{tfba.row.screenshot}</span>
            </span>
          )}
          {f.replied && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" data-slot="feedback-replied">
              <Reply className="size-3.5" aria-hidden="true" />
              {tfba.row.replied}
            </span>
          )}
        </span>
        <span className="min-w-0 text-sm break-words whitespace-pre-line line-clamp-3">{f.excerpt}</span>
        <span className="flex min-w-0 flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">{tfba.row.from(f.from.name)}</span>
          <time dateTime={f.created} title={absoluteTime(f.created)}>
            {relativeTime(f.created)}
          </time>
        </span>
      </button>
    </li>
  )
}

function Detail({ id }: { id: string }) {
  const q = useFeedbackItem(id)
  if (q.isPending)
    return (
      <>
        <DialogTitle className="sr-only">{tfba.title}</DialogTitle>
        <PageFallback />
      </>
    )
  if (q.isError) return <ErrorState message={tfba.detail.loadFailed} onRetry={() => void q.refetch()} />
  return <Body f={q.data} />
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}

function Body({ f }: { f: FeedbackDetail }) {
  const scope = useScope()
  const d = tfba.detail
  return (
    <div className="grid min-w-0 gap-4" data-slot="feedback-body" data-state={f.state}>
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{tfba.kinds[f.kind]}</Badge>
          <Badge variant={f.state === 'open' ? 'default' : 'outline'}>{d.state[f.state]}</Badge>
        </DialogTitle>
        <DialogDescription>{tfba.row.from(f.from.name)}</DialogDescription>
      </DialogHeader>
      <dl className="grid min-w-0 gap-3">
        <Field label={d.sender}>
          {f.from.name} <span className="text-muted-foreground">({f.from.username})</span>
        </Field>
        <Field label={d.sent}>
          <time dateTime={f.created}>{absoluteTime(f.created)}</time>
        </Field>
        {f.page && (
          <Field label={d.page}>
            <code className="text-xs break-all" data-slot="feedback-page">
              {f.page}
            </code>
          </Field>
        )}
        <Field label={d.text}>
          {/* The sender's words, as text: line breaks kept by CSS, nothing read as markup. */}
          <p className="whitespace-pre-wrap break-words" data-slot="feedback-text">
            {f.text}
          </p>
        </Field>
        <Field label={d.diagnostics}>
          {f.diagnostics ? (
            <dl
              className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs"
              data-slot="feedback-diagnostics"
            >
              <dt className="text-muted-foreground">{d.diag.version}</dt>
              <dd className="break-words">{f.diagnostics.version}</dd>
              <dt className="text-muted-foreground">{d.diag.userAgent}</dt>
              <dd className="break-words">{f.diagnostics.userAgent}</dd>
              {f.diagnostics.screen && (
                <>
                  <dt className="text-muted-foreground">{d.diag.screen}</dt>
                  <dd className="break-words">{f.diagnostics.screen}</dd>
                </>
              )}
              {f.diagnostics.language && (
                <>
                  <dt className="text-muted-foreground">{d.diag.language}</dt>
                  <dd className="break-words">{f.diagnostics.language}</dd>
                </>
              )}
            </dl>
          ) : (
            <span className="text-muted-foreground">{d.noDiagnostics}</span>
          )}
        </Field>
        {f.screenshot && (
          <Field label={d.screenshot}>
            <img
              src={feedbackScreenshotUrl(f.screenshot, scope)}
              alt={d.screenshotAlt}
              className="h-auto max-w-full rounded-lg border"
              data-slot="feedback-image"
            />
          </Field>
        )}
      </dl>
      {f.state === 'closed' ? <Closed f={f} /> : <Close f={f} />}
    </div>
  )
}

// A closed item: the reply it got, and who closed it and when.
function Closed({ f }: { f: FeedbackDetail }) {
  const d = tfba.detail
  return (
    <div className="grid min-w-0 gap-2 rounded-lg border p-3" data-slot="feedback-closed">
      {f.closed && (
        <p className="text-xs text-muted-foreground">{d.closedBy(f.closed.by.name, absoluteTime(f.closed.at))}</p>
      )}
      <p className="text-xs font-medium text-muted-foreground">{d.reply}</p>
      {f.reply ? (
        <p className="text-sm break-words whitespace-pre-wrap" data-slot="feedback-reply">
          {f.reply}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{d.noReply}</p>
      )}
    </div>
  )
}

// Closing: with a reply the sender is told of, or without one.
function Close({ f }: { f: FeedbackDetail }) {
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const close = useCloseFeedback()
  const id = useId()
  const n = [...reply].length
  const tooLong = n > MAX_REPLY
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (tooLong) return
    setError('')
    close.mutate(
      { id: f.id, reply: reply.trim() },
      {
        onSuccess: () => toast.success(tfba.close.done),
        onError: (err) =>
          setError(err instanceof ApiError && err.status === 409 ? tfba.close.already : tfba.close.failed),
      },
    )
  }
  return (
    <form onSubmit={submit} className="grid min-w-0 gap-2 border-t pt-4" data-slot="feedback-close">
      <Label htmlFor={id}>{tfba.close.replyLabel}</Label>
      <Textarea
        id={id}
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        rows={3}
        aria-invalid={tooLong || undefined}
        className="max-h-[30dvh] min-h-20 break-words"
      />
      <p className={`text-xs ${tooLong ? 'text-destructive' : 'text-muted-foreground'}`}>
        {tooLong ? `${tfba.close.tooLong(MAX_REPLY)} ` : ''}
        {tfba.close.counter(n, MAX_REPLY)}
      </p>
      <p className="text-xs text-muted-foreground">{tfba.close.help}</p>
      <FormMessage>{error}</FormMessage>
      <Button type="submit" className="justify-self-start" disabled={close.isPending || tooLong}>
        {close.isPending ? <Spinner /> : null}
        {tfba.close.button}
      </Button>
    </form>
  )
}
