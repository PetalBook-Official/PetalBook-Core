// The site's announcements in the site's console (docs/api.md, "Announcements"): those shown now first, each with who it
// is for, how many read it and how long it stays. A new one by a menu, and each on a page of its own (AnnouncementPage).
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Search } from 'lucide-react'
import { useInfiniteAnnouncements, type AnnouncementItem } from '@/api/announcements'
import { LevelIcon } from '@/components/announcements/levels'
import { ErrorState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Rows, useOpening } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { tan } from '@/i18n/announcements'
import { ROW, ROW_LINK, ROW_LIST, ROW_LIST_OUT } from '@/lib/listRow'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useDebounced } from '@/lib/useDebounced'
import { AdminPageActions } from '../AdminPageHeader'
import { RowActionsMenu } from '../RowActionsMenu'
import { useAdminPaths } from '../TenantScope'
import { useAnnouncementActions } from './actions'
import { conditionsShort } from './conditions'
import { useUnsavedDrafts } from './draftSaver'
import { NewAnnouncement } from './NewAnnouncement'
import { RowsSkeleton } from './RowsSkeleton'

const tl = tan.list
const STATES = ['showing', 'draft', 'ended'] as const
type State = (typeof STATES)[number]
const DAY = 86_400_000

const readsWords = (a: AnnouncementItem) =>
  a.reach && a.reads <= a.reach.people ? tl.reads(a.reads, a.reach.people) : tl.readsAlone(a.reads)

// What its row says of time: how long it stays, or when it changed or ended.
function timeOf(a: AnnouncementItem, state: State, now: number): { words: string; at: string } {
  if (a.state === 'draft') return { words: tl.changed(relativeTime(a.updated)), at: a.updated }
  if (a.withdrawn) return { words: tl.withdrawnAt(relativeTime(a.withdrawn)), at: a.withdrawn }
  const until = a.showsUntil ?? a.updated
  if (state === 'showing') {
    const days = Math.ceil((Date.parse(until) - now) / DAY)
    return { words: days > 1 ? tl.daysLeft(days) : tl.lastDay, at: until }
  }
  return { words: tl.endedAt(relativeTime(until)), at: until }
}

export function AnnouncementsPanel() {
  const { path } = useAdminPaths()
  const [params, setParams] = useSearchParams()
  const asked = params.get('state')
  const state: State = STATES.find((s) => s === asked) ?? 'showing'
  const [typed, setTyped] = useState('')
  const q = useDebounced(typed.trim(), 300)
  const list = useInfiniteAnnouncements({ state, q, limit: 50 })
  const actions = useAnnouncementActions()
  const unsaved = useUnsavedDrafts()
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  // The counts of the last answer stay while another state is read.
  const [counts, setCounts] = useState<Record<State, number>>()
  const now = list.data?.pages[0]?.counts
  if (now && now !== counts) setCounts(now)
  const body = useOpening<HTMLDivElement>(state)
  return (
    <div className="grid min-w-0 gap-4" data-slot="announcements-panel">
      <AdminPageActions>
        <NewAnnouncement />
      </AdminPageActions>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <Segmented
          label={tl.states}
          value={state}
          onChange={(s) =>
            setParams(
              (was) => {
                const next = new URLSearchParams(was)
                if (s === 'showing') next.delete('state')
                else next.set('state', s)
                return next
              },
              { replace: true },
            )
          }
          className="w-full tabular-nums sm:w-auto sm:min-w-84"
          options={STATES.map((s) => ({
            value: s, // How many have ended says nothing one would act on.
            label: counts && s !== 'ended' ? `${tl[s]} ${counts[s]}` : tl[s],
          }))}
        />
        <div className="relative w-full min-w-0 sm:ml-auto sm:w-60">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            data-ghost-text=""
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={tl.search}
            aria-label={tl.search}
            className="pl-8"
            autoComplete="off"
          />
        </div>
      </div>
      <div ref={body} className="@container grid min-w-0 gap-4">
        {list.isPending ? (
          <RowsSkeleton />
        ) : list.isError && !list.data ? (
          <ErrorState error={list.error} message={tl.loadFailed} onRetry={() => void list.refetch()} />
        ) : items.length === 0 ? (
          <p className="pb-fade py-12 text-center text-sm text-muted-foreground" data-slot="announcements-empty">
            {q ? tl.none : tl.empty[state]}
          </p>
        ) : (
          <Rows className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
            {items.map((a) => {
              const title = a.title || tl.untitled
              const who = conditionsShort(a.conditions)
              const time = timeOf(a, state, list.dataUpdatedAt)
              return (
                <li
                  key={a.id}
                  data-slot="announcement-row"
                  data-announcement={a.id}
                  data-state={a.state}
                  className={`${ROW} min-h-13`}
                >
                  <Link to={path('announcements', a.id)} className={`${ROW_LINK} py-2`}>
                    <LevelIcon kind={a.kind} color={a.color} />
                    <span className="sr-only">{tan.kinds[a.kind]}</span>
                    <span className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,15rem)_9.5rem_7.5rem] @2xl:items-center">
                      <span
                        lang={a.lang}
                        title={title}
                        className={`min-w-0 truncate text-sm/5 font-medium pointer-coarse:text-[0.9375rem]/5 ${a.title ? '' : 'text-muted-foreground'}`}
                      >
                        {title}
                      </span>
                      {/* One line under the title where there is no room for columns. */}
                      <span className="flex min-w-0 gap-x-3 text-xs/5 @max-xs:gap-x-2 text-muted-foreground tabular-nums @2xl:contents @2xl:text-sm/5">
                        <span title={who} className="min-w-0 truncate @2xl:text-sm/5">
                          {who}
                        </span>
                        {a.state === 'draft' ? (
                          <span className="@max-2xl:hidden" />
                        ) : (
                          // On the narrowest screens the reads alone, so that there is room for who sees it.
                          <span className={`shrink-0 @2xl:text-sm/5 ${state === 'ended' ? '@max-xs:hidden' : ''}`}>
                            <span className="@max-xs:hidden">{readsWords(a)}</span>
                            <span className="@xs:hidden">{tl.readsAlone(a.reads)}</span>
                          </span>
                        )}
                        {unsaved.includes(a.id) ? (
                          <span className="pb-fade shrink-0 text-danger-text @2xl:text-sm/5">{tan.editor.unsaved}</span>
                        ) : (
                          <time dateTime={time.at} title={absoluteTime(time.at)} className="shrink-0 @2xl:text-sm/5">
                            {time.words}
                          </time>
                        )}
                      </span>
                    </span>
                  </Link>
                  <RowActionsMenu label={tl.actions(title)} actions={actions.of(a)} />
                </li>
              )
            })}
          </Rows>
        )}
        {list.hasNextPage && (
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              data-slot="announcements-more"
              busy={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {tl.more}
            </Button>
          </div>
        )}
      </div>
      {actions.asked}
    </div>
  )
}
