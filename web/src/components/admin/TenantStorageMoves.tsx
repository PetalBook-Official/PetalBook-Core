import { useEffect, useRef, useState } from 'react'
import { ArrowRightLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { useTenantStorageMoves } from '@/api/admin'
import { useSession, useMoveStorage } from '@/api/hooks'
import { jobActive, useActiveJobs, useJob, useJobs, useSpaceMove, useStorageChanged } from '@/api/manage'
import type { Job, StorageMode, StorageMoveItem } from '@/api/types'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { PlaceTile } from '@/components/settings/ChangePlace'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { QuestionFrame } from '@/components/ui/question'
import { attachmentsStay, type StayingFiles } from '@/lib/attachmentPlace'
import { formatBytes } from '@/lib/bytes'
import type { AttachmentsChoice } from '@/api/types'
import { useJobView, usePassed, whyMoveEnded } from '@/components/settings/jobView'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal, Rows } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import { ownTenantOf } from '@/lib/access'
import { CARD_EDGE } from '@/lib/density'
import { moveError } from '@/lib/moveError'
import { PLACE_ICON } from '@/lib/placeIcons'
import { momentText } from '@/lib/time'
import { BulkDialog } from './manage/BulkDialog'
import { Notice } from './storageParts'
import { useScope } from './TenantScope'

// A tenant's "To move" (docs/api.md, "When the mode changes"), on the page "存储与同步": the spaces that are not where the
// organization's new spaces go. One card says where they go and how far all of them are; under it a few of the spaces,
// those that failed first, and the rest in a dialog with a search. A tenant's administrator reads their own tenant; a
// site administrator reads the tenant whose scope the console is in.

// How many spaces are drawn on the page, and how many more at a time in the dialog.
const FEW = 5
const STEP = 50
// The list of spaces is read by itself up to this many pages, so that its failures can come first.
const SPACE_PAGES = 10

type Hosted = Exclude<StorageMode, 'own'>

export function TenantStorageMoves() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? null
  const moves = useTenantStorageMoves(scope ?? own)
  const items = moves.data?.pages.flatMap((p) => p.items) ?? []
  const jobs = useMoveJobs(
    scope ?? own,
    items.map((i) => i.space.id),
  )
  const [bulk, setBulk] = useState<{ ids: string[]; mode: Hosted } | null>(null)
  const [all, setAll] = useState(false)
  const viewAll = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  // The bulk job, followed here once its dialog is closed: it may still be queuing the moves.
  const [queuing, setQueuing] = useState<string | null>(null)
  const queued = useJob(bulk ? null : queuing)
  const over = !!queued.data && !jobActive(queued.data)
  useEffect(() => {
    if (!queued.dataUpdatedAt) return
    if (over) jobs.look()
    else jobs.glance()
    // Each time it was asked about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued.dataUpdatedAt, over])

  // The moves started here until the list of jobs has them, and why one was refused: a space is drawn on the page and in
  // the dialog.
  const [started, setStarted] = useState<Record<string, Job>>({})
  const [refused, setRefused] = useState<Record<string, string>>({})
  const jobOf = (space: string) => {
    const mine = started[space]
    const listed = jobs.of(space)
    return mine && (!listed || listed.created < mine.created) ? mine : listed
  }

  const pages = moves.data?.pages.length ?? 0
  const { hasNextPage, isFetching, isError, fetchNextPage } = moves
  const readOn = hasNextPage && !isFetching && !isError && pages < SPACE_PAGES
  useEffect(() => {
    if (readOn) void fetchNextPage()
  }, [readOn, pages, fetchNextPage])

  if (moves.isPending) return <SectionSkeleton />
  if (moves.isError && !moves.data)
    return (
      <ErrorState
        error={moves.error}
        message={t.fmt.labeled(tm.loadFailed, moves.error.message)}
        onRetry={() => void moves.refetch()}
      />
    )
  const eff = moves.data.pages[0].effective
  // Without those that are on their way already.
  const movable = items.filter((i) => !i.disabled && i.to !== 'own' && !jobActive(jobOf(i.space.id)))
  const { round } = jobs
  const queuingNow = queued.data && jobActive(queued.data) ? queued.data.total : 0
  const total = Math.max(round.length, queuingNow)
  const done = round.filter((j) => j.state === 'done').length
  const under = total > 0
  // What needs somebody first, then what is moving, what waits, and what nobody asked for yet.
  const rank = (i: StorageMoveItem) => {
    const job = jobOf(i.space.id)
    if (jobActive(job)) return job!.state === 'running' ? 1 : 2
    if (refused[i.space.id] || (job && job.state !== 'done')) return 0
    return i.disabled ? 4 : 3
  }
  const sorted = items
    .map((i) => [rank(i), i] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, i]) => i)
  const line = under
    ? tm.list.done(done, total)
    : hasNextPage
      ? tm.list.leftSome(items.length)
      : tm.list.left(items.length)
  const Icon = PLACE_ICON[eff.mode]
  const rowOf = (i: StorageMoveItem) => (
    <MoveRow
      key={i.space.id}
      item={i}
      job={jobOf(i.space.id)}
      error={refused[i.space.id] ?? ''}
      alone={jobs.unread && !!started[i.space.id]}
      onAsk={() => setRefused((r) => ({ ...r, [i.space.id]: '' }))}
      onStarted={(job) => {
        setStarted((s) => ({ ...s, [i.space.id]: job }))
        jobs.look()
      }}
      onRefused={(why) => {
        setRefused((r) => ({ ...r, [i.space.id]: why }))
        // It may be moving already, from elsewhere.
        jobs.look()
      }}
    />
  )
  return (
    <div className="grid min-w-0 gap-6" data-slot="tenant-storage-moves">
      <SettingsSection title={tm.title} help={tm.intro}>
        <Reveal open={!eff.usable}>{!eff.usable && <Notice slot="moves-unusable">{tm.unusable}</Notice>}</Reveal>
        {eff.usable && items.length === 0 && !under && (
          <p className="pb-fade text-sm text-muted-foreground" data-slot="moves-empty">
            {tm.empty}
          </p>
        )}
        {eff.usable && (items.length > 0 || under) && (
          <div
            ref={card}
            tabIndex={-1}
            role="group"
            aria-labelledby="moves-to"
            className={`pb-fade flex min-w-0 flex-col gap-3 rounded-xl border p-4 outline-none ${CARD_EDGE}`}
            data-slot="moves-card"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <PlaceTile>
                <Icon />
              </PlaceTile>
              <div className="min-w-32 flex-1">
                <p id="moves-to" className="text-sm font-medium break-words" data-slot="moves-effective">
                  {tm.list.moveTo(tm.to[eff.mode])}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums" role="status" data-slot="moves-total">
                  {line}
                </p>
              </div>
              {movable.length > 0 && (
                <Button
                  type="button"
                  variant={under ? 'outline' : 'default'}
                  data-slot="moves-all"
                  onClick={() => setBulk({ ids: movable.map((i) => i.space.id), mode: movable[0].to as Hosted })}
                >
                  <ArrowRightLeft aria-hidden="true" />
                  {hasNextPage ? tm.moveShown(movable.length) : tm.moveAll}
                </Button>
              )}
            </div>
            {eff.mode === 'own' && <p className="text-xs text-muted-foreground">{tm.ownByOwner}</p>}
            <Reveal open={under}>
              {under && <ProgressBar done={done} total={total} label={tm.list.progressLabel} />}
            </Reveal>
          </div>
        )}
        {eff.usable && (
          <div className="grid min-w-0 gap-1">
            <Rows className="flex min-w-0 flex-col gap-1 empty:hidden" data-slot="moves-list">
              {sorted.slice(0, FEW).map(rowOf)}
            </Rows>
            <Reveal open={items.length > FEW}>
              {items.length > FEW && (
                <button
                  ref={viewAll}
                  type="button"
                  aria-haspopup="dialog"
                  data-slot="moves-view-all"
                  className="pb-press flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-2 text-left text-sm text-muted-foreground outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
                  onClick={() => setAll(true)}
                >
                  {tm.list.viewAll(items.length)}
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                </button>
              )}
            </Reveal>
          </div>
        )}
      </SettingsSection>
      <ResponsiveDialog
        open={all}
        onOpenChange={setAll}
        title={tm.list.allTitle}
        finalFocus={() => viewAll.current ?? card.current ?? true}
      >
        <AllMoves
          items={sorted}
          rowOf={rowOf}
          more={hasNextPage && pages >= SPACE_PAGES}
          reading={moves.isFetchingNextPage}
          onMore={() => void fetchNextPage()}
        />
      </ResponsiveDialog>
      {bulk && (
        <BulkDialog
          action="move_storage"
          request={{ spaces: bulk.ids, mode: bulk.mode }}
          label={tm.bulkLabel}
          onStarted={setQueuing}
          onClose={() => {
            setBulk(null)
            void moves.refetch()
            // The bulk job only queued them: each space has a move of its own from here.
            jobs.look()
          }}
        />
      )}
    </div>
  )
}

function AllMoves({
  items,
  rowOf,
  more,
  reading,
  onMore,
}: {
  items: StorageMoveItem[]
  rowOf: (item: StorageMoveItem) => React.ReactNode
  // There are spaces beyond those that were read by themselves.
  more: boolean
  reading: boolean
  onMore: () => void
}) {
  const list = useLongList(items, (i) => i.space.name, { first: STEP })
  return (
    <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="moves-dialog">
      {list.search && (
        <ListSearch value={list.query} onChange={list.setQuery} label={tm.list.search} className="sm:max-w-none" />
      )}
      <Rows className="-mx-4 flex min-w-0 flex-col gap-1">{list.shown.map(rowOf)}</Rows>
      <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
      {more && list.next === 0 && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" busy={reading} onClick={onMore}>
            {tm.loadMore}
          </Button>
        </div>
      )}
    </div>
  )
}

// How far back the list of moves is read for the latest one of each space.
const PAGES = 5
// While moves are under way it is read back to the first of that round, for how many of it are done: further, but not
// without an end. The moves of one round are asked for within ROUND_MS of each other.
const ROUND_PAGES = 10
const ROUND_MS = 10 * 60_000

// The latest move of each of these spaces of the tenant, from two questions for all of them: the moves that are queued or
// running, asked again only while there is one, and the list, newest first, for how the others ended. The spaces and the
// list are read again when a move ends.
function useMoveJobs(tenant: string | null, spaces: string[]) {
  const params = { kind: 'storage.move' as const, ...(tenant ? { tenant } : {}) }
  const live = useActiveJobs(params)
  // The two disagree about one that ended between them: the list is asked until it says how.
  const list = useJobs(
    params,
    (items) => !!live.data && items.some((j) => jobActive(j) && !live.data.some((x) => x.id === j.id)),
  )
  const changed = useStorageChanged()
  const all = list.data?.pages.flatMap((p) => p.items) ?? []
  const of = (space: string) => live.data?.find((j) => j.subject === space) ?? all.find((j) => j.subject === space)
  const { hasNextPage, isFetching, fetchNextPage, isError } = list
  // The round under way: from the first of the moves that were seen active, for as long as any is.
  const first = (live.data ?? []).reduce((min, j) => Math.min(min, Date.parse(j.created) || Infinity), Infinity)
  const [since, setSince] = useState(Infinity)
  const from = first === Infinity ? Infinity : Math.min(since, first)
  if (from !== since) setSince(from)
  const inRound = (j: Job) => (Date.parse(j.created) || 0) >= from - ROUND_MS
  const last = all.at(-1)
  const read = list.data?.pages.length ?? 0
  const wanted =
    (read < PAGES && spaces.some((id) => !of(id))) ||
    (read < ROUND_PAGES && from !== Infinity && !!last && inRound(last))
  const more = hasNextPage && !isFetching && !isError && live.isFetched && wanted
  useEffect(() => {
    if (more) void fetchNextPage()
    // Once for each page: one that comes at once is never seen on its way.
  }, [more, read, fetchNextPage])
  const active = (live.data ?? []).map((j) => j.id).join(' ')
  const [was, setWas] = useState(active)
  const [ended, setEnded] = useState(0)
  if (was !== active) {
    setWas(active)
    const now = new Set(active.split(' '))
    if (was.split(' ').some((id) => id && !now.has(id))) setEnded((n) => n + 1)
  }
  const look = () => {
    void live.refetch()
    void list.refetch()
  }
  useEffect(() => {
    if (ended === 0) return
    void changed()
    look()
    // Only when one ended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended])
  // The latest one of each space, also of those that have arrived and left the list.
  const latest = new Map<string, Job>()
  for (const j of [...(live.data ?? []), ...all]) if (!latest.has(j.subject)) latest.set(j.subject, j)
  return {
    of,
    round: [...latest.values()].filter(inRound),
    look,
    // Only what is under way, and not over a question that is on its way.
    glance: () => void live.refetch({ cancelRefetch: false }),
    // Following jobs has a permission of its own; without it a move started here is followed through its space.
    unread: live.isError,
  }
}

function MoveRow({
  item,
  job: listed,
  error,
  alone,
  onAsk,
  onStarted,
  onRefused,
}: {
  item: StorageMoveItem
  job: Job | undefined
  // Why the last request to move it was refused.
  error: string
  // The jobs cannot be read: its move is followed through the space.
  alone: boolean
  onAsk: () => void
  onStarted: (job: Job) => void
  onRefused: (why: string) => void
}) {
  const move = useMoveStorage(item.space.id)
  const followed = useSpaceMove(item.space.id, alone).data?.job
  const job = alone ? (followed ?? listed) : listed
  const active = jobActive(job)
  const view = useJobView(active ? job : null)
  const soon = usePassed(active ? job?.notBefore : undefined)
  const row = useRef<HTMLLIElement>(null)
  // The server asks whether the attachments may stay with it: a question of its own, as a row has no step for it.
  const [stay, setStay] = useState<StayingFiles | null>(null)
  const [asking, setAsking] = useState(false)
  const why = active ? '' : error || (job && job.state !== 'done' ? whyMoveEnded(job) : '')
  const go = async (attachments?: AttachmentsChoice) => {
    onAsk()
    // The button goes once the move is under way.
    row.current?.focus()
    try {
      const r = await move.mutateAsync({ mode: item.to, attachments })
      if ('job' in r) onStarted(r.job)
    } catch (e) {
      const asked = attachmentsStay(e)
      if (!asked) return onRefused(moveError(e))
      setStay(asked)
      setAsking(true)
    }
  }
  const state = !active
    ? item.disabled
      ? tm.disabledSpace
      : ''
    : !view.waits
      ? view.amount
      : job!.notBefore
        ? !soon
          ? tm.list.until(momentText(job!.notBefore))
          : tm.list.soon
        : tm.job.inQueue
  return (
    <li
      ref={row}
      tabIndex={-1}
      className="@container min-w-0 rounded-lg px-4 py-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      data-slot="move-row"
      data-space={item.space.id}
      data-state={job?.state}
    >
      <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.space.name}</span>
        {state && (
          <span
            className="pb-fade max-w-[60%] text-right text-xs text-muted-foreground tabular-nums"
            data-slot="move-state"
          >
            {state}
          </span>
        )}
        {why && (
          <span
            role={error ? 'alert' : undefined}
            className="pb-fade order-last basis-full text-xs break-words text-destructive @lg:order-none @lg:max-w-[55%] @lg:basis-auto @lg:text-right"
            data-slot={error ? 'move-error' : 'move-ended'}
          >
            {why}
          </span>
        )}
        {item.to !== 'own' && !item.disabled && !active && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            busy={move.isPending}
            aria-label={why ? tm.retryFor(item.space.name) : tm.moveFor(item.space.name)}
            onClick={() => void go()}
          >
            {why && <RefreshCw aria-hidden="true" />}
            {why ? tm.card.retry : tm.move}
          </Button>
        )}
      </div>
      <Reveal open={active && !view.waits && view.share !== null}>
        {active && !view.waits && view.share !== null && (
          <div className="pt-1 pb-2" data-slot="move-progress">
            <ProgressBar
              done={job!.done}
              total={job!.total}
              share={view.share}
              label={tm.card.moveProgress}
              className="h-1"
            />
          </div>
        )}
      </Reveal>
      <QuestionFrame open={asking} onDecline={() => setAsking(false)} onGone={() => undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{tm.stay.moveTitle(item.space.name)}</AlertDialogTitle>
          <AlertDialogDescription data-slot="attachments-stay">
            {stay && tm.stay.move(tm.to[item.to], stay.files, formatBytes(stay.bytes))}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tm.stay.cancel}</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            onClick={() => {
              setAsking(false)
              void go('stay')
            }}
          >
            {tm.stay.moveConfirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </QuestionFrame>
    </li>
  )
}
