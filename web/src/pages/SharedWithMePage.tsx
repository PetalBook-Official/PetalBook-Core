// "Shared with me" (`/shared`): the pages people shared with the person by name and those opened by a link, as far as they
// can be read now, with removal from the list, and above them the invitations that wait for an answer (docs/api.md,
// "Sharing one page, and links").

import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { FileText, MailOpen, X } from 'lucide-react'
import { useAnswerInvitation, useLeaveSharedPage, useSharedPages } from '@/api/pageSharing'
import type { SharedItem, SharedList } from '@/api/types'
import { ErrorState } from '@/components/common'
import { BarTitle } from '@/components/layout/BarTitle'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { PageHeading } from '@/components/layout/PageHeading'
import { TopBar } from '@/components/layout/TopBar'
import { ListSkeleton } from '@/components/skeletons'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Reveal, Rows } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { ROW, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_SECOND, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { fold } from '@/lib/spaceList'
import { shortDate } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'

// From how many on there is a search.
const MANY = 10

export default function SharedWithMePage() {
  const words = tps.shared
  useDocumentTitle(`${words.title} · ${t.appName}`)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useSharedPages()
  const leave = useLeaveSharedPage()
  const [q, setQ] = useState('')
  const [asking, setAsking] = useState<SharedItem | null>(null)
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const invited = list.data?.pages[0]?.invited ?? []
  const titleOf = (x: SharedItem) => x.title || tps.reader.untitled
  // A search looks through all of them, and a part of the list can be empty while there is more: both read on.
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list
  const readOn = hasNextPage && !isFetchingNextPage && !isFetchNextPageError && (q !== '' || items.length === 0)
  useEffect(() => {
    if (readOn) void fetchNextPage()
  }, [readOn, fetchNextPage])
  const found = q.trim() === '' ? items : items.filter((x) => fold(titleOf(x)).includes(fold(q.trim())))
  const remove = async (x: SharedItem) => {
    try {
      await leave.mutateAsync({ space: x.space, page: x.page })
      toast.success(words.removed(titleOf(x)))
    } catch (e) {
      toast.error(t.fmt.labeled(words.removeFailed, failureText(e)))
    }
  }
  return (
    <>
      <TopBar ownBack>
        <BarTitle icon={PAGE_ICONS.shared} of={heading}>
          {words.title}
        </BarTitle>
      </TopBar>
      <div className={`${NARROW_COLUMN} @container`} data-slot="shared-with-me">
        <PageHeading ref={heading}>{words.title}</PageHeading>
        <p className="mb-3 text-sm text-muted-foreground">{words.about}</p>
        <Reveal open={invited.length > 0}>{invited.length > 0 && <Invitations invited={invited} />}</Reveal>
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError && !list.data ? (
          <ErrorState error={list.error} message={words.failed} onRetry={() => void list.refetch()} />
        ) : items.length === 0 && !hasNextPage && invited.length > 0 ? null : items.length === 0 && !hasNextPage ? (
          <p className="pb-fade py-12 text-center text-sm text-muted-foreground">{words.empty}</p>
        ) : (
          <>
            {invited.length > 0 && <h2 className="mb-2 text-sm font-medium">{words.pages}</h2>}
            {(items.length >= MANY || q !== '') && (
              <Input
                type="search"
                data-ghost-text=""
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={words.search}
                aria-label={words.search}
                className="mb-3"
              />
            )}
            <Rows as="ul" className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
              {found.map((x) => (
                <li key={`${x.space}/${x.page}`} className={`${ROW} ${ROW_TWO}`}>
                  <Link to={spaceUrls(x.space).page(x.page)} className={ROW_LINK}>
                    <span className={ROW_ICON}>
                      <FileText aria-hidden="true" />
                    </span>
                    <span className="grid min-w-0 flex-1">
                      <span className={ROW_TITLE}>{titleOf(x)}</span>
                      <span className={ROW_SECOND}>
                        {x.access === 'edit' ? words.canEdit : words.canRead} ·{' '}
                        {(x.by ? words.by.bind(null, x.by) : words.opened)(shortDate(new Date(x.at)))}
                      </span>
                    </span>
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 touch-hit text-muted-foreground"
                    title={words.remove}
                    aria-label={words.removeNamed(titleOf(x))}
                    onClick={() => setAsking(x)}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </Rows>
            {q !== '' && found.length === 0 && !hasNextPage && (
              <p className="py-6 text-center text-sm text-muted-foreground">{words.noMatch}</p>
            )}
            {isFetchNextPageError ? (
              <ErrorState error={list.error} message={words.moreFailed} onRetry={() => void fetchNextPage()} />
            ) : (
              hasNextPage && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mt-2"
                  busy={isFetchingNextPage}
                  onClick={() => void fetchNextPage()}
                >
                  {tps.showMore}
                </Button>
              )
            )}
          </>
        )}
      </div>
      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{words.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {asking ? (asking.by ? words.leaveText : words.removeText)(titleOf(asking)) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tsh.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (asking) void remove(asking)
                setAsking(null)
              }}
            >
              {words.removeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// How many are shown before "show all".
const FEW = 5

function Invitations({ invited }: { invited: NonNullable<SharedList['invited']> }) {
  const words = tps.shared
  const answer = useAnswerInvitation()
  const [all, setAll] = useState(false)
  const heading = useId()
  const say = async (x: (typeof invited)[number], yes: boolean) => {
    try {
      await answer.mutateAsync({ space: x.space, page: x.page, yes })
      toast.success(yes ? words.accepted : tps.reader.declined)
    } catch (e) {
      toast.error(t.fmt.labeled(tps.reader.answerFailed, failureText(e)))
    }
  }
  return (
    <section aria-labelledby={heading} className="pb-6" data-slot="page-invitations">
      <h2 id={heading} className="mb-1 text-sm font-medium">
        {words.invitations}
      </h2>
      <Rows as="ul" className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
        {(all ? invited : invited.slice(0, FEW)).map((x) => {
          const busy = answer.isPending && answer.variables.space === x.space && answer.variables.page === x.page
          return (
            <li key={`${x.space}/${x.page}`} className={`${ROW} ${ROW_TWO} flex-wrap`}>
              <span className={ROW_ICON}>
                <MailOpen aria-hidden="true" />
              </span>
              <span className="grid min-w-0 flex-1 basis-40 py-1.5">
                <span className="text-sm [overflow-wrap:anywhere]">{words.invitedBy(x.by)}</span>
                <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
                  {x.access === 'edit' ? words.canEdit : words.canRead} · {words.sentTo(x.email)}
                </span>
              </span>
              <span className="ml-auto flex shrink-0 gap-2 py-1.5 pr-2">
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void say(x, false)}>
                  {words.decline}
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => void say(x, true)}>
                  {words.accept}
                </Button>
              </span>
            </li>
          )
        })}
      </Rows>
      {invited.length > FEW && !all && (
        <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setAll(true)}>
          {words.showAll(invited.length)}
        </Button>
      )}
    </section>
  )
}
