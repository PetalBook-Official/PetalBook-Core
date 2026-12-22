import { Link } from 'react-router'
import { toast } from 'sonner'
import type { NotificationItem } from '@/api/types'
import { rememberSpace, useMarkNotificationsRead } from '@/api/hooks'
import { ApiError } from '@/api/client'
import { useAnswerViewRequest, useViewRequests } from '@/api/safeguards'
import { Button } from '@/components/ui/button'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tn } from '@/i18n/notify'
import { tsg } from '@/i18n/safeguards'
import { describeNotification } from './notifyText'

// One notification: a red dot while unread, the title, a line of body and when. Clicking goes to its target and marks it
// read (a derived one is marked as it says now); a link, so it also opens in another tab.
export function NotificationRow({
  item,
  onOpen,
  now,
}: {
  item: NotificationItem
  // Called after a click, for the popover that holds the row to close.
  onOpen?: () => void
  now?: number
}) {
  const mark = useMarkNotificationsRead()
  const d = describeNotification(item)
  const click = () => {
    if (!item.read) mark.mutate([item.id])
    // The settings of a space are the ones of the space used last.
    if (d.space) rememberSpace(d.space)
    onOpen?.()
  }
  const inner = (
    <>
      <span
        aria-hidden="true"
        data-slot="notification-dot"
        className={`mt-2 size-2 shrink-0 pointer-coarse:mt-1.5 rounded-full transition-colors duration-200 ${item.read ? 'bg-border' : 'bg-destructive'}`}
      />
      {/* A touch screen: when it was, at the end of the title's line. */}
      <span className="flex min-w-0 flex-col gap-0.5 pointer-coarse:grid pointer-coarse:flex-1 pointer-coarse:grid-cols-[minmax(0,1fr)_auto] pointer-coarse:gap-x-2">
        <span className="text-sm font-semibold break-words">
          {d.title}
          {!item.read && <span className="sr-only"> ({tn.unreadMark})</span>}
        </span>
        {d.body && (
          <span className="text-[0.8125rem] break-words text-muted-foreground pointer-coarse:col-span-2">{d.body}</span>
        )}
        <span className="text-xs text-muted-foreground pointer-coarse:col-start-2 pointer-coarse:row-start-1 pointer-coarse:leading-5">
          {item.at ? relativeTime(item.at, now) : tn.ongoing}
        </span>
      </span>
    </>
  )
  // An administrator's request to view the app as the person: while it waits, the two answers are on the notice.
  const asking = item.kind === 'viewed_as' && item.payload.pending === true
  const request = useViewRequests(asking).data?.requests.find((r) => r.id === item.ref)
  const cls = `flex min-h-10 gap-3 border-b px-4 py-3 pointer-coarse:py-2 text-left outline-none transition-colors duration-150 last:border-b-0 hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset ${item.read ? '' : 'bg-brand/5'}`
  if (asking && request)
    return (
      <div
        data-slot="notification"
        data-unread={!item.read}
        className={`flex min-w-0 flex-col gap-2 border-b px-4 py-3 pointer-coarse:py-2 last:border-b-0 ${item.read ? '' : 'bg-brand/5'}`}
      >
        <div className="flex min-w-0 gap-3">{inner}</div>
        <ViewRequestAnswers
          id={request.id}
          by={request.by.name}
          startsAt={request.startsAt}
          onAnswered={() => {
            if (!item.read) mark.mutate([item.id])
          }}
        />
      </div>
    )
  return d.to ? (
    <Link to={d.to} onClick={click} data-slot="notification" data-unread={!item.read} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={click} data-slot="notification" data-unread={!item.read} className={`${cls} w-full`}>
      {inner}
    </button>
  )
}

// Agree and Decline for a view that waits for the person; the notice stays as the record when one is chosen.
function ViewRequestAnswers({
  id,
  by,
  startsAt,
  onAnswered,
}: {
  id: string
  by: string
  startsAt: string
  onAnswered: () => void
}) {
  const answer = useAnswerViewRequest()
  const reply = (agree: boolean) =>
    answer.mutate(
      { id, agree },
      {
        onSuccess: () => {
          onAnswered()
          toast.success(agree ? tsg.consent.agreed : tsg.consent.declined)
        },
        onError: (e) =>
          toast.error(
            e instanceof ApiError && (e.status === 404 || e.status === 409) ? tsg.consent.gone : tsg.consent.failed,
          ),
      },
    )
  return (
    <div className="grid min-w-0 gap-2 pl-5" data-slot="view-request-answers">
      <p className="text-xs text-muted-foreground">{tsg.notice.startsAt(absoluteTime(startsAt))}</p>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          size="sm"
          disabled={answer.isPending}
          aria-label={tsg.notice.agreeLabel(by)}
          onClick={() => reply(true)}
        >
          {tsg.notice.agree}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={answer.isPending}
          aria-label={tsg.notice.declineLabel(by)}
          onClick={() => reply(false)}
        >
          {tsg.notice.decline}
        </Button>
      </div>
    </div>
  )
}
