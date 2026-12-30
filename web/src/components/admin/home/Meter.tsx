import { CircleAlert, TriangleAlert } from 'lucide-react'
import type { MeterState } from '@/api/types'
import { tc } from '@/i18n/console'
import { StatusBadge } from '../StatusBadge'

const td = tc.dashboard.capacity

// The share of a limit that is used, in percent; a limit of 0 is a limit (nothing is allowed), full once anything is used.
// null for a total with no limit.
export function usedPercent(used: number, limit: number | null): number | null {
  if (limit === null) return null
  return limit > 0 ? Math.round((used / limit) * 100) : used > 0 ? 100 : 0
}

// "8.1 GB of 10 GB (81 %)" as words.
export function reading(used: string, limit: string, pct: number, none: boolean): string {
  return none ? td.readingOfNone(used, limit) : td.reading(used, limit, pct)
}

// "near limit" / "over limit" in words with its own icon, in the status color.
export function MeterStateBadge({ state }: { state: MeterState }) {
  if (state === 'ok') return null
  return (
    <span data-slot="meter-state" className="shrink-0">
      <StatusBadge tone={state === 'over' ? 'danger' : 'warning'} icon={state === 'over' ? CircleAlert : TriangleAlert}>
        {state === 'over' ? td.over : td.near}
      </StatusBadge>
    </span>
  )
}

// The 4 px bar at the left of something near or over its limit: in the status color, and in the system's text color in
// forced-colors mode, where colors are replaced but a border keeps its width.
export const stateBar = (state: MeterState): string =>
  state === 'ok'
    ? ''
    : `border-l-4 pl-3 forced-colors:border-l-[CanvasText] ${state === 'near' ? 'border-l-warning' : 'border-l-danger'}`

// The picture of a total against its limit: neutral while it is fine, the warning color near the limit and the critical
// one over it. Only the picture: the words are beside it.
export function MeterBar({ label, pct, state }: { label: string; pct: number; state: MeterState }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(pct, 100)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className={`h-full rounded-full ${state === 'ok' ? 'bg-muted-foreground/70' : state === 'near' ? 'bg-warning' : 'bg-danger'}`}
        style={{ width: `${Math.min(pct, 100)}%` }}
      />
    </div>
  )
}
