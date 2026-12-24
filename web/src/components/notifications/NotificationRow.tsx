import { adminPreload } from '@/lib/preload'
import { isAdminPath } from '@/lib/realm'
import { Link } from 'react-router'
import { toast } from 'sonner'
import type { NotificationItem } from '@/api/types'
import { useMarkNotificationsRead } from '@/api/hooks'
import { ApiError } from '@/api/client'
import { useAnswerViewRequest, useViewRequests } from '@/api/safeguards'
import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'
import { LevelBadge, LevelIcon } from '@/components/announcements/levels'
import { openAnnouncement } from '@/components/announcements/open'
import { Button } from '@/components/ui/button'
import { ROW_FACE } from '@/lib/listRow'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tan } from '@/i18n/announcements'
import { tn } from '@/i18n/notify'
import { tsg } from '@/i18n/safeguards'
import { describeNotification } from './notifyText'

// One notification: a red dot on the title's line while unread, the title, two lines of body at most and when. Clicking goes to its target and marks it
// read (a derived one is marked as it says now); a link, so it also opens in another tab.
export function NotificationRow({
  item,
  onOpen,
  now,
}: {
  item: NotificationItem
  // Called after a click, for the popover that holds the row to close. There the row stands in from the edges, so its
  // text is under the popover's title.
  onOpen?: () => void
  now?: number
}) {
  const mark = useMarkNotificationsRead()
  const d = describeNotification(item)
  // An announcement opens its text where the person is; reading the text marks it read (docs/api.md, "Announcements").
  const announced = item.kind === 'announcement'
  const level = item.payload.level as AnnouncementKind
  const color = item.payload.color as AnnouncementColor
  const click = () => {
    if (announced) openAnnouncement({ id: item.ref, title: d.title, level, color, at: item.at ?? undefined })
    else if (!item.read) mark.mutate([item.id])
    onOpen?.()
  }
  const inner = (
    <>
      <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
        <span
          data-slot="notification-dot"
          className={`size-2 rounded-full transition-colors duration-base motion-reduce:transition-none ${item.read ? 'bg-transparent' : 'bg-destructive'}`}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={`text-sm/5 break-words pointer-coarse:text-[0.9375rem]/5 ${item.read ? 'text-muted-foreground' : 'font-medium'}`}
        >
          {announced && (
            <>
              <LevelIcon kind={level} color={color} className="mr-1.5 inline size-3.5 -translate-y-px" />
              {level !== 'urgent' && <span className="sr-only">{tan.kinds[level]} </span>}
            </>
          )}
          {d.title}
          {!item.read && <span className="sr-only"> ({tn.unreadMark})</span>}
        </span>
        {announced && level === 'urgent' && (
          <span data-slot="notification-level" className="self-start">
            <LevelBadge kind={level} color={color} />
          </span>
        )}
        {d.body && <span className="line-clamp-2 text-xs/4 break-words text-muted-foreground">{d.body}</span>}
        <span className="text-xs/4 text-muted-foreground tabular-nums">
          {item.at ? relativeTime(item.at, now) : tn.ongoing}
        </span>
      </span>
    </>
  )
  // An administrator's request to view the app as the person: while it waits, the two answers are on the notice.
  const asking = item.kind === 'viewed_as' && item.payload.pending === true
  const request = useViewRequests(asking).data?.requests.find((r) => r.id === item.ref)
  const inset = onOpen ? 'mx-2' : ''
  const cls = `${inset} flex min-w-0 items-start gap-2.5 px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${ROW_FACE}`
  if (asking && request)
    return (
      <div
        data-slot="notification"
        data-unread={!item.read}
        className={`flex min-w-0 flex-col gap-2 rounded-lg px-2 py-2.5 ${inset}`}
      >
        <div className="flex min-w-0 items-start gap-2.5">{inner}</div>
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
    <Link
      to={d.to}
      {...(isAdminPath(d.to) ? adminPreload : {})}
      onClick={click}
      data-slot="notification"
      data-unread={!item.read}
      className={cls}
    >
      {inner}
    </Link>
  ) : (
    <button
      type="button"
      onClick={click}
      data-slot="notification"
      data-unread={!item.read}
      className={`${cls} ${onOpen ? 'w-[calc(100%-1rem)]' : 'w-full'}`}
    >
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
    <div className="grid min-w-0 gap-2 pl-[1.125rem]" data-slot="view-request-answers">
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
