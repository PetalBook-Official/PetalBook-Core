import { ArrowDown, ArrowUp, Minus, type LucideIcon } from 'lucide-react'
import { PANEL } from '@/components/admin/Panel'
import { Skeleton } from '@/components/ui/skeleton'
import { changeOf, changeWords, type ChangeWords } from './change'

export interface Tile {
  metric: string
  label: string
  Icon: LucideIcon
  value: string
  // The number and what it was before, where there is something to compare with.
  compare?: { now: number; before: number; underOne: string; words: ChangeWords }
}

// Both need a container named `stats` around them.
// One beside the other from 14rem: on a phone, unless its text is large.
const GRID = 'grid grid-cols-1 gap-2 @min-[14rem]/stats:grid-cols-2 @2xl/stats:grid-cols-4'

// A period's figures, each with its change from the period before in words with an arrow. No color: more is neither good
// nor bad.
export function StatTiles({ tiles, slot }: { tiles: Tile[]; slot: string }) {
  return (
    <div className={`${GRID} @2xl/stats:gap-3`}>
      {tiles.map(({ metric, label, Icon, value, compare }) => (
        <div key={metric} data-slot={slot} data-metric={metric} className={`${PANEL} p-3 break-words sm:p-4`}>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="min-w-0">{label}</span>
          </p>
          <p data-slot="tile-value" className="mt-1 text-2xl leading-tight font-semibold break-words tabular-nums">
            {value}
          </p>
          {compare && <Compare {...compare} />}
        </div>
      ))}
    </div>
  )
}

function Compare({ now, before, underOne, words }: NonNullable<Tile['compare']>) {
  const change = changeOf(now, before, underOne)
  const Icon = change.direction > 0 ? ArrowUp : change.direction < 0 ? ArrowDown : Minus
  return (
    <p data-slot="tile-compare" className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0">{changeWords(change, words)}</span>
    </p>
  )
}

export function StatTilesSkeleton({ slot }: { slot: string }) {
  return (
    <div data-slot={slot} className={GRID}>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-24 sm:h-28" />
      ))}
    </div>
  )
}
