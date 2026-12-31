import { adminPreload } from '@/lib/preload'
import { useReachable } from '@/components/admin/useConsolePath'
import { isAdminPath } from '@/lib/realm'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import type { NotificationItem } from '@/api/types'
import { useMarkNotificationsRead, useSpaces } from '@/api/hooks'
import { useSpaceInvites } from '@/api/spaceInvites'
import { ACCEPT } from '@/components/people/InvitationList'
import { RowMenu } from '@/components/people/RowMenu'
import { usePersonActions } from '@/components/people/usePersonActions'
import { useAnswerInvite } from '@/components/spaces/SpaceInvitations'
import { tbl } from '@/i18n/blocking'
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
  const when = (
    <span className="text-xs/4 text-muted-foreground tabular-nums">
      {item.at ? relativeTime(item.at, now) : tn.ongoing}
    </span>
  )
  // `answers`: when it came stands on their line.
  const inner = (answers = false) => (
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
        {!answers && when}
      </span>
    </>
  )
  // An administrator's request to view the app as the person: while it waits, the two answers are on the notice.
  const asking = item.kind === 'viewed_as' && item.payload.pending === true
  const request = useViewRequests(asking).data?.requests.find((r) => r.id === item.ref)
  // An invitation to a space: the answers while it waits, and no way in before it is accepted.
  const invited = item.kind === 'invite' && item.payload.invited === true
  const invites = useSpaceInvites(invited).data?.invites
  const open = invited ? invites?.find((i) => i.space.id === item.ref) : undefined
  const waiting = !!open
  const spaces = useSpaces().data?.spaces
  const reach = useReachable()
  const to = invited && (waiting || !spaces?.some((s) => s.id === item.ref)) ? '' : reach(d.to)
  const answer = useAnswerInvite()
  const person = usePersonActions()
  // Who reached the person with it, to block or report from here.
  const actions =
    invited || item.kind === 'page_shared'
      ? person.actions({
          id: typeof item.payload.byId === 'string' ? item.payload.byId : '',
          name: typeof item.payload.by === 'string' ? item.payload.by : '',
        })
      : []
  const menu = actions.length > 0 && (
    <RowMenu label={tbl.invites.more(String(item.payload.by ?? ''))} actions={actions} />
  )
  const markOne = () => {
    if (!item.read) mark.mutate([item.id])
  }
  const inset = onOpen ? 'mx-2' : ''
  const cls = `${inset} flex min-w-0 items-start gap-2.5 px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${ROW_FACE}`
  if (asking && request)
    return (
      <div
        data-slot="notification"
        data-unread={!item.read}
        className={`flex min-w-0 flex-col gap-1 rounded-lg px-2 py-2.5 ${inset}`}
      >
        <div className="flex min-w-0 items-start gap-2.5">{inner(true)}</div>
        <ViewRequestAnswers
          when={when}
          id={request.id}
          by={request.by.name}
          startsAt={request.startsAt}
          onAnswered={() => {
            if (!item.read) mark.mutate([item.id])
          }}
        />
      </div>
    )
  // One place for what the menu opens, whatever the row turns into while it is open.
  const withDialogs = (body: ReactNode) => (
    <>
      {body}
      {person.dialogs}
    </>
  )
  if (open)
    return withDialogs(
      <div
        data-slot="notification"
        data-unread={!item.read}
        className={`flex min-w-0 flex-col gap-1 rounded-lg px-2 py-2.5 ${inset}`}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          {inner(true)}
          {menu && <span className="-my-1.5 shrink-0">{menu}</span>}
        </div>
        {open.email && (
          <p className="pl-10 text-xs break-words text-muted-foreground">
            {tbl.members.acceptNote(open.by.name, open.email)}
          </p>
        )}
        <NoticeAnswers
          when={when}
          accept={tbl.invites.accept}
          decline={tbl.invites.decline}
          pending={answer.pending(item.ref)}
          onAnswer={(yes) => answer.say({ id: item.ref, name: String(item.payload.space ?? '') }, yes, markOne)}
        />
      </div>,
    )
  const row = to ? (
    <Link
      to={to}
      {...(isAdminPath(to) ? adminPreload : {})}
      onClick={click}
      data-slot="notification"
      data-unread={!item.read}
      className={cls}
    >
      {inner()}
    </Link>
  ) : (
    <button
      type="button"
      onClick={click}
      data-slot="notification"
      data-unread={!item.read}
      className={`${cls} ${onOpen ? 'w-[calc(100%-1rem)]' : 'w-full'}`}
    >
      {inner()}
    </button>
  )
  if (!invited && item.kind !== 'page_shared') return row
  // The menu is beside the row, not in it: a press on it opens nothing else.
  return withDialogs(
    <div className="flex min-w-0 items-start gap-1">
      <div className="min-w-0 flex-1">{row}</div>
      {menu && <span className="shrink-0 py-1 pr-2">{menu}</span>}
    </div>,
  )
}

// Two answers on a notice that asks for one.
function NoticeAnswers({
  accept,
  decline,
  acceptLabel,
  declineLabel,
  about,
  when,
  pending,
  onAnswer,
  slot,
}: {
  accept: string
  decline: string
  acceptLabel?: string
  declineLabel?: string
  // A line above the buttons.
  about?: string
  when: ReactNode
  pending: boolean
  onAnswer: (yes: boolean) => void
  slot?: string
}) {
  const [said, setSaid] = useState<boolean | null>(null)
  return (
    <div className="grid min-w-0 gap-2 pl-[1.125rem]" data-slot={slot ?? 'notice-answers'}>
      {about && <p className="text-xs text-muted-foreground">{about}</p>}
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <span className="mr-auto">{when}</span>
        <Button
          type="button"
          size="sm"
          className={ACCEPT}
          busy={pending && said === true && accept}
          disabled={pending}
          aria-label={acceptLabel}
          onClick={() => {
            setSaid(true)
            onAnswer(true)
          }}
        >
          {accept}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={pending && said === false && decline}
          disabled={pending}
          aria-label={declineLabel}
          onClick={() => {
            setSaid(false)
            onAnswer(false)
          }}
        >
          {decline}
        </Button>
      </div>
    </div>
  )
}

// Agree and Decline for a view that waits for the person; the notice stays as the record when one is chosen.
function ViewRequestAnswers({
  id,
  by,
  startsAt,
  when,
  onAnswered,
}: {
  id: string
  by: string
  startsAt: string
  when: ReactNode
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
    <NoticeAnswers
      slot="view-request-answers"
      when={when}
      about={tsg.notice.startsAt(absoluteTime(startsAt))}
      accept={tsg.notice.agree}
      decline={tsg.notice.decline}
      acceptLabel={tsg.notice.agreeLabel(by)}
      declineLabel={tsg.notice.declineLabel(by)}
      pending={answer.isPending}
      onAnswer={reply}
    />
  )
}
