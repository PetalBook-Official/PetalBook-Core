import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { clientName } from '@/lib/clientInfo'
import { ImageIcon, Reply } from 'lucide-react'
import { toast } from 'sonner'
import { feedbackScreenshotUrl, useCloseFeedback, useFeedbackItem, useFeedbackList } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { FeedbackDetail, FeedbackItem, FeedbackState, FeedbackTo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { dropKept, useKept, useTold } from '@/lib/kept'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tfba } from '@/i18n/feedbackAdmin'
import { tc } from '@/i18n/console'
import { useTablePrefs } from '@/lib/tablePrefs'
import { StatusBadge } from './StatusBadge'
import { StatusDot } from './StatusDot'
import { useScope } from './TenantScope'
import { CARD_EDGE } from '@/lib/density'

// What people sent from the app's "Send feedback" (docs/api.md, "Feedback"), in the console that reads it: the site's
// console reads what was sent to the site (`to=site`), an organization's console what was sent to the organization. A
// list, newest first, the open or the closed; an item opens in a sheet to read it whole, and to close it with an optional
// reply. Everything the sender wrote is shown as plain text.

const MAX_REPLY = 2000
const STATES: FeedbackState[] = ['open', 'closed']

// The two consoles' pages (the nav loads a page without props).
export const SiteFeedback = () => <FeedbackPanel to="site" />
export const OrgFeedback = () => <FeedbackPanel to="organisation" />

const tl = tc.lists.feedback

function FeedbackPanel({ to }: { to: FeedbackTo }) {
  const prefs = useTablePrefs(`feedback-${to}`)
  const [state, setState] = useState<FeedbackState>('open')
  const [opened, setOpened] = useState<string | null>(null)
  const q = useFeedbackList(to, state)
  // Closing is refused while a reply is on its way: opened again it would offer the reply to be sent a second time.
  const sending = useRef(false)
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const dot = (f: FeedbackItem) => (
    <StatusDot tone={f.state === 'open' ? 'warning' : 'neutral'}>{tfba.detail.state[f.state]}</StatusDot>
  )
  // The marks of a row: a screenshot was sent, a reply was given.
  const marks = (f: FeedbackItem) => (
    <>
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
    </>
  )
  const columns: Column<FeedbackItem>[] = [
    {
      id: 'message',
      header: tl.cols.message,
      required: true,
      min: 260,
      cell: (f) => (
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="secondary" data-kind={f.kind}>
            {tfba.kinds[f.kind]}
          </Badge>
          <button
            type="button"
            onClick={() => setOpened(f.id)}
            aria-label={tfba.row.open(tfba.kinds[f.kind], f.from.name)}
            className="-my-2.5 min-w-0 truncate py-2.5 text-left outline-none hover:underline focus-visible:underline"
          >
            {f.excerpt}
          </button>
          {marks(f)}
        </div>
      ),
    },
    { id: 'from', header: tl.cols.from, min: 140, priority: 1, cell: (f) => f.from.name },
    {
      id: 'sent',
      header: tl.cols.sent,
      min: 120,
      priority: 2,
      cell: (f) => (
        <time dateTime={f.created} title={absoluteTime(f.created)}>
          {relativeTime(f.created)}
        </time>
      ),
    },
    { id: 'status', header: tl.cols.status, min: 100, priority: 3, cell: dot },
  ]
  return (
    <div className="min-w-0" data-slot="feedback-panel">
      <div data-slot="feedback-list" className="min-w-0">
        <DataTable
          toolbar={
            <ListToolbar>
              <FilterChip
                required
                name="state"
                label={tfba.filter.label}
                allLabel={tfba.filter.open}
                value={state}
                onChange={(v) => setState(v as FeedbackState)}
                options={STATES.map((s) => ({ value: s, label: tfba.filter[s] }))}
              />
            </ListToolbar>
          }
          card={{
            onOpen: (f) => setOpened(f.id),
            render: (f) => (
              <>
                <div className="flex min-w-0 items-center gap-2">
                  <Badge variant="secondary" data-kind={f.kind}>
                    {tfba.kinds[f.kind]}
                  </Badge>
                  {marks(f)}
                </div>
                <div className="mt-1 text-sm break-words whitespace-pre-line line-clamp-2">{f.excerpt}</div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {dot(f)}
                  <span aria-hidden="true">·</span>
                  <span className="min-w-0 break-words">{tfba.row.from(f.from.name)}</span>
                  <span aria-hidden="true">·</span>
                  <time dateTime={f.created}>{relativeTime(f.created)}</time>
                </div>
              </>
            ),
          }}
          prefs={prefs}
          columns={columns}
          rows={items}
          rowId={(f) => f.id}
          rowLabel={(f) => `${tfba.kinds[f.kind]} · ${f.from.name}`}
          rowAttrs={(f) => ({ 'data-slot': 'feedback-row', 'data-feedback': f.id, 'data-state': f.state })}
          loading={q.isPending}
          error={q.isError ? tfba.loadFailed : undefined}
          onRetry={() => void q.refetch()}
          empty={<span data-slot="feedback-empty">{tfba.empty[state]}</span>}
          footer={
            q.hasNextPage ? (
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
            ) : undefined
          }
        />
      </div>
      <Dialog open={opened !== null} asks onOpenChange={(o) => !o && !sending.current && setOpened(null)}>
        <DialogContent scroll className="sm:max-w-2xl" data-slot="feedback-detail">
          {opened !== null && <Detail id={opened} sending={sending} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Detail({ id, sending }: { id: string; sending: RefObject<boolean> }) {
  const q = useFeedbackItem(id)
  if (q.isPending)
    return (
      <>
        <DialogTitle className="sr-only">{tfba.title}</DialogTitle>
        <PanelSkeleton />
      </>
    )
  if (q.isError) return <ErrorState error={q.error} message={tfba.detail.loadFailed} onRetry={() => void q.refetch()} />
  return <Body key={q.data.id} f={q.data} sending={sending} />
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}

function Body({ f, sending }: { f: FeedbackDetail; sending: RefObject<boolean> }) {
  const scope = useScope()
  const closing = useClosing(f, sending)
  const d = tfba.detail
  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{tfba.kinds[f.kind]}</Badge>
          <StatusBadge tone={f.state === 'open' ? 'warning' : 'neutral'}>{d.state[f.state]}</StatusBadge>
        </DialogTitle>
        <DialogDescription>{tfba.row.from(f.from.name)}</DialogDescription>
      </DialogHeader>
      <DialogBody data-feedback-state={f.state}>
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
            <p className="whitespace-pre-wrap break-words select-text" data-slot="feedback-text">
              {f.text}
            </p>
          </Field>
          <Field label={d.diagnostics}>
            {f.diagnostics ? (
              <dl
                className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs"
                data-slot="feedback-diagnostics"
              >
                {f.diagnostics.version && (
                  <>
                    <dt className="text-muted-foreground">{d.diag.version}</dt>
                    <dd className="break-words">{f.diagnostics.version}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">{d.diag.userAgent}</dt>
                <dd className="break-words">
                  {clientName(f.diagnostics.client)}
                  <span
                    className={`block break-all ${clientName(f.diagnostics.client) ? 'text-muted-foreground' : ''}`}
                  >
                    {f.diagnostics.userAgent}
                  </span>
                </dd>
                {f.diagnostics.client?.build && (
                  <>
                    <dt className="text-muted-foreground">{d.diag.build}</dt>
                    <dd className="break-words">{f.diagnostics.client.build}</dd>
                  </>
                )}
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
        {f.state === 'closed' ? <Closed f={f} /> : <CloseFields {...closing} f={f} />}
      </DialogBody>
      {f.state === 'open' && (
        <DialogFooter>
          <Button type="submit" form={CLOSE_FORM} disabled={closing.pending || closing.tooLong}>
            {closing.pending ? <Spinner /> : null}
            {tfba.close.button}
          </Button>
        </DialogFooter>
      )}
    </>
  )
}

// A closed item: the reply it got, and who closed it and when.
function Closed({ f }: { f: FeedbackDetail }) {
  const d = tfba.detail
  return (
    <div className={`grid min-w-0 gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="feedback-closed">
      {f.closed && (
        <p className="text-xs text-muted-foreground">{d.closedBy(f.closed.by.name, absoluteTime(f.closed.at))}</p>
      )}
      <p className="text-xs font-medium text-muted-foreground">{d.reply}</p>
      {f.reply ? (
        <p className="text-sm break-words whitespace-pre-wrap select-text" data-slot="feedback-reply">
          {f.reply}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{d.noReply}</p>
      )}
    </div>
  )
}

// Closing: with a reply the sender is told of, or without one. The reply is typed in the body; the button that closes
// the item is in the dialog's footer, and submits that form.
const CLOSE_FORM = 'feedback-close-form'

function useClosing(f: FeedbackDetail, sending: RefObject<boolean>) {
  const form = `feedback-reply:${f.id}:`
  const [reply, setReply] = useKept(`${form}reply`, '')
  const [error, setError] = useState('')
  const close = useCloseFeedback()
  useTold(sending, close.isPending)
  const tooLong = [...reply].length > MAX_REPLY
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (tooLong || close.isPending) return
    setError('')
    close
      .mutateAsync(
        { id: f.id, reply: reply.trim() },
        {
          onSuccess: () => toast.success(tfba.close.done),
          onError: (err) =>
            setError(err instanceof ApiError && err.status === 409 ? tfba.close.already : tfba.close.failed),
        },
      )
      // Outside the callbacks, which are not run for a dialog that went away with its page while it was sending.
      .then(
        () => dropKept(form),
        () => {},
      )
  }
  return { reply, setReply, error, tooLong, pending: close.isPending, submit }
}

function CloseFields({
  reply,
  setReply,
  error,
  tooLong,
  submit,
}: ReturnType<typeof useClosing> & { f: FeedbackDetail }) {
  const id = useId()
  const n = [...reply].length
  return (
    <form id={CLOSE_FORM} onSubmit={submit} className="grid min-w-0 gap-2 border-t pt-4" data-slot="feedback-close">
      <Label htmlFor={id}>{tfba.close.replyLabel}</Label>
      <Textarea
        id={id}
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        rows={3}
        aria-invalid={tooLong || undefined}
        className="max-h-[30dvh] min-h-20 break-words"
      />
      <p className={`text-xs ${tooLong ? 'text-danger-text' : 'text-muted-foreground'}`}>
        {tooLong ? `${tfba.close.tooLong(MAX_REPLY)} ` : ''}
        {tfba.close.counter(n, MAX_REPLY)}
      </p>
      <p className="text-xs text-muted-foreground">{tfba.close.help}</p>
      <FormNotice>{error}</FormNotice>
    </form>
  )
}
