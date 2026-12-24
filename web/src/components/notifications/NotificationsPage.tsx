import { useMemo, useRef } from 'react'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { scrollFadeClass, useScrollFade } from '@/components/ui/scroll-fade'
import { topBarButton, topBarTextButton } from '@/components/layout/topBarStyles'
import { useSearchParams } from 'react-router'
import { CheckCheck } from 'lucide-react'
import { useMarkAllNotificationsRead, useNotificationList, useSession } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { BarGroup } from '@/components/layout/BarStrip'
import { HiddenTitle, useNamedBelow } from '@/components/layout/PhoneTitle'
import { TopBar } from '@/components/layout/TopBar'
import { hideFrom } from '@/components/layout/topBarFold'
import { Button } from '@/components/ui/button'
import { ROW_LIST, ROW_LIST_OUT } from '@/lib/listRow'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { NOTIFY_KINDS } from '@/api/types'
import { tn } from '@/i18n/notify'
import { NotificationRow } from './NotificationRow'
import { Rows } from '@/components/ui/motion'

// The filters: everything, only what is unread, and one per kind of the registry. The ones with nothing made yet (mentions) are there
// all the same, so the place is known before the first one comes.
const FILTERS = ['all', 'unread', ...NOTIFY_KINDS] as const
type Filter = (typeof FILTERS)[number]

const isFilter = (v: string | null): v is Filter => FILTERS.includes(v as Filter)

// The full page of notifications: filters by kind, and the history, a cursor page at a time. On a phone it is where the
// bell goes; on a desktop it is behind "see all" in the popover.
export default function NotificationsPage() {
  // A server with one user has no announcements, and no filter for them.
  const alone = useSession().data?.mode !== 'accounts'
  const fadeRef = useRef<HTMLDivElement>(null)
  useScrollFade(fadeRef)
  useDocumentTitle(tn.title)
  const [params, setParams] = useSearchParams()
  const raw = params.get('show')
  const filter: Filter = isFilter(raw) ? raw : 'all'
  const kind = filter === 'all' || filter === 'unread' ? '' : filter
  const list = useNotificationList(kind, filter === 'unread', 20)
  const markAll = useMarkAllNotificationsRead()
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data])
  const unread = list.data?.pages[0]?.unread ?? 0
  const moreProblems = list.data?.pages[0]?.moreProblems ?? 0
  const markNone = unread === 0 || markAll.isPending
  const markRead = () => markAll.mutate(kind || undefined)
  const named = useNamedBelow()
  const pick = (f: Filter) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (f === 'all') next.delete('show')
        else next.set('show', f)
        return next
      },
      { replace: true },
    )
  return (
    <div className="flex min-h-svh flex-col" data-slot="notifications-page">
      {named ? (
        <HiddenTitle>{tn.title}</HiddenTitle>
      ) : (
        <TopBar
          actions={
            <BarGroup>
              <Button
                variant="ghost"
                className={`${topBarTextButton} fold-4:w-9 fold-4:px-0`}
                aria-label={tn.markAll}
                title={tn.markAll}
                disabled={markNone}
                onClick={markRead}
              >
                <CheckCheck aria-hidden="true" />
                <span className={hideFrom[4]}>{tn.markAll}</span>
              </Button>
            </BarGroup>
          }
        >
          <BarTitle icon={PAGE_ICONS.notifications}>{tn.title}</BarTitle>
        </TopBar>
      )}
      <main className={NARROW_COLUMN}>
        <div className="-mx-4 mb-4 flex items-start">
          <div
            ref={fadeRef}
            role="group"
            aria-label={tn.filterLabel}
            className={`${scrollFadeClass} flex min-w-0 flex-1 gap-2 px-4 pb-1`}
          >
            {FILTERS.filter((f) => !alone || f !== 'announcement').map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                data-filter={f}
                onClick={() => pick(f)}
                className={`h-8 pointer-coarse:h-9 touch-hit-y shrink-0 rounded-full border px-4 text-sm whitespace-nowrap outline-none transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring/50 ${filter === f ? 'border-brand bg-brand/10 font-medium text-brand' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
              >
                {tn.filters[f]}
              </button>
            ))}
          </div>
          {named && (
            <Button
              variant="ghost"
              className={`${topBarButton} mr-4 ml-2 max-sm:border-input`}
              aria-label={tn.markAll}
              title={tn.markAll}
              disabled={markNone}
              onClick={markRead}
            >
              <CheckCheck aria-hidden="true" />
            </Button>
          )}
        </div>
        {/* The rows of the filter before stay until the answer comes; then those that go, go, and the others move up. */}
        <div aria-busy={list.isPlaceholderData}>
          {list.isPending && <ListSkeleton toolbar={false} />}
          {list.isError && !list.data && (
            <ErrorState place="list" error={list.error} message={tn.loadFailed} onRetry={() => void list.refetch()} />
          )}
          {list.isSuccess && items.length === 0 && (
            <div className="pb-fade px-4 py-16 text-center text-sm">
              <p className="font-medium">
                {filter === 'unread' ? tn.emptyUnread : filter === 'all' ? tn.empty : tn.emptyKind}
              </p>
              <p className="mt-1 text-muted-foreground">{tn.emptyHelp}</p>
            </div>
          )}
          <Rows as="div" className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`} role="list" aria-label={tn.title}>
            {items.map((n) => (
              <div role="listitem" key={n.id}>
                <NotificationRow item={n} />
              </div>
            ))}
          </Rows>
          {moreProblems > 0 && (
            <p className="pb-fade mt-2 px-1 text-sm text-muted-foreground" data-slot="more-problems">
              {tn.moreProblems(moreProblems)}
            </p>
          )}
          {list.hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                disabled={list.isFetchingNextPage || list.isPlaceholderData}
                onClick={() => void list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? tn.loading : tn.more}
              </Button>
            </div>
          )}
        </div>
        {!(list.isError && !list.data) && <p className="mt-6 text-xs text-muted-foreground">{tn.historyHelp}</p>}
      </main>
    </div>
  )
}
