import { useEffect, useState } from 'react'
import { ArrowRightLeft, RefreshCw } from 'lucide-react'
import { useTenantStorageMoves } from '@/api/admin'
import { useSession, useMoveStorage } from '@/api/hooks'
import { jobActive, useActiveJobs, useJob, useJobs, useSpaceMove, useStorageChanged } from '@/api/manage'
import type { Job, StorageMoveItem } from '@/api/types'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { Notice } from './storageParts'
import { BulkDialog } from './manage/BulkDialog'
import { JobSteps, moveFailure } from '@/components/settings/JobSteps'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Reveal, Rows } from '@/components/ui/motion'
import { tm } from '@/i18n/moves'
import { ownTenantOf } from '@/lib/access'
import { moveError } from '@/lib/moveError'
import { useScope } from './TenantScope'
import { CARD_EDGE } from '@/lib/density'

// A tenant's "To move" (docs/api.md, "When the mode changes"), on the page "存储与同步": the spaces that are not where the
// organization's new spaces go, each with its move, and all of them at once through the bulk confirmation (3.5). A
// tenant's administrator reads their own tenant; a site administrator reads the tenant whose scope the console is in.
const place = (mode: string) => (tm.to as Record<string, string>)[mode] ?? mode

export function TenantStorageMoves() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? null
  const moves = useTenantStorageMoves(scope ?? own)
  const jobs = useMoveJobs(scope ?? own, moves.data?.pages.flatMap((p) => p.items.map((i) => i.space.id)) ?? [])
  const [bulk, setBulk] = useState<{ ids: string[]; mode: 'tenant' | 'server' | 'site' } | null>(null)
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
  if (moves.isPending) return <SectionSkeleton />
  if (moves.isError)
    return (
      <ErrorState
        error={moves.error}
        message={`${tm.loadFailed}: ${moves.error.message}`}
        onRetry={() => void moves.refetch()}
      />
    )
  const pages = moves.data.pages
  const eff = pages[0].effective
  const items = pages.flatMap((p) => p.items)
  // Without those that are on their way already.
  const movable = items.filter((i) => !i.disabled && i.to !== 'own' && !jobActive(jobs.of(i.space.id)))
  const more = moves.hasNextPage
  return (
    <div className="grid min-w-0 gap-6" data-slot="tenant-storage-moves">
      <SettingsSection title={tm.title}>
        <p className="text-sm text-muted-foreground">{tm.intro}</p>
        <p className="text-sm" data-slot="moves-effective">
          {tm.effective((tm.where as Record<string, string>)[eff.mode] ?? eff.mode)}
        </p>
        <Reveal open={!eff.usable}>{!eff.usable && <Notice slot="moves-unusable">{tm.unusable}</Notice>}</Reveal>
        {eff.usable && items.length === 0 && (
          <p className="pb-fade text-sm text-muted-foreground" data-slot="moves-empty">
            {tm.empty}
          </p>
        )}
        <Reveal open={!!(eff.usable && movable.length > 0)}>
          {eff.usable && movable.length > 0 && (
            <div>
              <Button
                type="button"
                data-slot="moves-all"
                onClick={() =>
                  setBulk({ ids: movable.map((i) => i.space.id), mode: movable[0].to as 'tenant' | 'server' | 'site' })
                }
              >
                <ArrowRightLeft aria-hidden="true" />
                {more ? tm.moveShown(movable.length) : tm.moveAll}
              </Button>
            </div>
          )}
        </Reveal>
        {eff.usable && (
          <Rows
            className="divide-y divide-border/60 overflow-hidden rounded-lg border empty:hidden"
            data-slot="moves-list"
          >
            {items.map((i) => (
              <MoveRow
                key={i.space.id}
                item={i}
                listed={jobs.of(i.space.id)}
                unread={jobs.unread}
                onStarted={jobs.look}
              />
            ))}
          </Rows>
        )}
        <Reveal open={!!(eff.usable && more)}>
          {eff.usable && more && (
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={moves.isFetchingNextPage}
                onClick={() => void moves.fetchNextPage()}
              >
                {moves.isFetchingNextPage ? <Spinner /> : <RefreshCw aria-hidden="true" />}
                {tm.loadMore}
              </Button>
            </div>
          )}
        </Reveal>
      </SettingsSection>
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

// How far back the list of moves is read for the latest one of each space.
const PAGES = 5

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
  const read = list.data?.pages.length ?? 0
  const more = hasNextPage && !isFetching && !isError && live.isFetched && read < PAGES && spaces.some((id) => !of(id))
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
  return {
    of,
    look,
    // Only what is under way, and not over a question that is on its way.
    glance: () => void live.refetch({ cancelRefetch: false }),
    // Following jobs has a permission of its own; without it a move started here is followed through its space.
    unread: live.isError,
  }
}

function MoveRow({
  item,
  listed,
  unread,
  onStarted,
}: {
  item: StorageMoveItem
  listed: Job | undefined
  unread: boolean
  // A move was asked for: the jobs are to be read again.
  onStarted: () => void
}) {
  const move = useMoveStorage(item.space.id)
  // The move started here, until the list of jobs has it.
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState('')
  const own = useSpaceMove(item.space.id, unread && job !== null)
  const shown = job && (!listed || listed.created < job.created) ? (own.data?.job ?? job) : listed
  const active = jobActive(shown)
  // What was refused is told by the move that is under way, and is no longer true once that has ended.
  if (error && active) setError('')
  const go = () => {
    setError('')
    move.mutate(item.to, {
      onSuccess: (r) => {
        if (!('job' in r)) return
        setJob(r.job)
        onStarted()
      },
      onError: (e) => {
        setError(moveError(e))
        // It may be moving already, from elsewhere.
        onStarted()
      },
    })
  }
  return (
    <li
      className={`grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${CARD_EDGE}`}
      data-slot="move-row"
      data-space={item.space.id}
    >
      <div className="min-w-0">
        <p className="font-medium break-words">{item.space.name}</p>
        <p className="text-xs text-muted-foreground">{tm.row(place(item.mode), place(item.to))}</p>
        {item.to === 'own' && <p className="text-xs text-muted-foreground">{tm.ownByOwner}</p>}
        {item.disabled && <p className="text-xs text-muted-foreground">{tm.disabledSpace}</p>}
        {shown && active && (
          <div className="mt-2">
            <JobSteps job={shown} brief />
          </div>
        )}
        {shown && !active && shown.state !== 'done' && !error && (
          <p className="text-xs text-destructive" data-slot="move-ended" data-state={shown.state}>
            {moveFailure(shown)}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive" data-slot="move-error">
            {error}
          </p>
        )}
      </div>
      {item.to !== 'own' && !item.disabled && !active && (
        <Button
          type="button"
          variant="outline"
          disabled={move.isPending}
          aria-label={tm.moveFor(item.space.name)}
          onClick={go}
        >
          {move.isPending ? <Spinner /> : <ArrowRightLeft aria-hidden="true" />}
          {tm.move}
        </Button>
      )}
    </li>
  )
}
