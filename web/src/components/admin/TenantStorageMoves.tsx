import { useState } from 'react'
import { ArrowRightLeft, RefreshCw } from 'lucide-react'
import { useTenantStorageMoves } from '@/api/admin'
import { useSession, useMoveStorage } from '@/api/hooks'
import { useJob } from '@/api/manage'
import type { Job, StorageMoveItem } from '@/api/types'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { Notice } from './storageParts'
import { BulkDialog } from './manage/BulkDialog'
import { JobBar } from './manage/JobProgress'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { tm } from '@/i18n/moves'
import { ownTenantOf } from '@/lib/access'
import { moveError } from '@/lib/moveError'
import { useScope } from './TenantScope'

// A tenant's "To move" (docs/api.md, "When the mode changes"), on the page "存储与同步": the spaces that are not where the
// organisation's new spaces go, each with its move, and all of them at once through the bulk confirmation (3.5). A
// tenant's administrator reads their own tenant; a site administrator reads the tenant whose scope the console is in.
const place = (mode: string) => (tm.to as Record<string, string>)[mode] ?? mode
const FINGER = 'min-h-11 min-w-11'

export function TenantStorageMoves() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? null
  const moves = useTenantStorageMoves(scope ?? own)
  const [bulk, setBulk] = useState<{ ids: string[]; mode: 'tenant' | 'server' | 'site' } | null>(null)
  if (moves.isPending) return <SectionSkeleton />
  if (moves.isError)
    return <ErrorState message={`${tm.loadFailed}: ${moves.error.message}`} onRetry={() => void moves.refetch()} />
  const pages = moves.data.pages
  const eff = pages[0].effective
  const items = pages.flatMap((p) => p.items)
  const movable = items.filter((i) => !i.disabled && i.to !== 'own')
  const more = moves.hasNextPage
  return (
    <div className="grid min-w-0 gap-6" data-slot="tenant-storage-moves">
      <SettingsSection title={tm.title}>
        <p className="text-sm text-muted-foreground">{tm.intro}</p>
        <p className="text-sm" data-slot="moves-effective">
          {tm.effective((tm.where as Record<string, string>)[eff.mode] ?? eff.mode)}
        </p>
        {!eff.usable && <Notice slot="moves-unusable">{tm.unusable}</Notice>}
        {eff.usable && items.length === 0 && (
          <p className="text-sm text-muted-foreground" data-slot="moves-empty">
            {tm.empty}
          </p>
        )}
        {eff.usable && movable.length > 0 && (
          <div>
            <Button
              type="button"
              className={FINGER}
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
        {eff.usable && items.length > 0 && (
          <ul className="divide-y overflow-hidden rounded-lg border" data-slot="moves-list">
            {items.map((i) => (
              <MoveRow key={i.space.id} item={i} />
            ))}
          </ul>
        )}
        {eff.usable && more && (
          <div>
            <Button
              type="button"
              variant="outline"
              className={FINGER}
              disabled={moves.isFetchingNextPage}
              onClick={() => void moves.fetchNextPage()}
            >
              {moves.isFetchingNextPage ? <Spinner /> : <RefreshCw aria-hidden="true" />}
              {tm.loadMore}
            </Button>
          </div>
        )}
      </SettingsSection>
      {bulk && (
        <BulkDialog
          action="move_storage"
          request={{ spaces: bulk.ids, mode: bulk.mode }}
          label={tm.bulkLabel}
          onClose={() => {
            setBulk(null)
            void moves.refetch()
          }}
        />
      )}
    </div>
  )
}

function MoveRow({ item }: { item: StorageMoveItem }) {
  const move = useMoveStorage(item.space.id)
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState('')
  const polled = useJob(job?.id ?? null)
  const shown = polled.data ?? job
  const go = () => {
    setError('')
    move.mutate(item.to, {
      onSuccess: (r) => {
        if ('job' in r) setJob(r.job)
      },
      onError: (e) => setError(moveError(e)),
    })
  }
  return (
    <li
      className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
      data-slot="move-row"
      data-space={item.space.id}
    >
      <div className="min-w-0">
        <p className="font-medium break-words">{item.space.name}</p>
        <p className="text-xs text-muted-foreground">{tm.row(place(item.mode), place(item.to))}</p>
        {item.to === 'own' && <p className="text-xs text-muted-foreground">{tm.ownByOwner}</p>}
        {item.disabled && <p className="text-xs text-muted-foreground">{tm.disabledSpace}</p>}
        {shown && <JobBar job={shown} />}
        {error && (
          <p role="alert" className="text-xs text-destructive" data-slot="move-error">
            {error}
          </p>
        )}
      </div>
      {item.to !== 'own' && !item.disabled && !shown && (
        <Button
          type="button"
          variant="outline"
          className={FINGER}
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
