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

// "81 % of 10 GB used" as words, for the line under a meter.
export function reading(used: string, limit: string | null, pct: number | null, none: boolean): string {
  return limit === null || pct === null
    ? td.noLimit(used)
    : none
      ? td.readingOfNone(used, limit)
      : td.reading(used, limit, pct)
}

// "near limit" / "over limit" in words with its own icon, in the status colour.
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

// The 4 px bar at the left of something near or over its limit: in the status colour, and in the system's text colour in
// forced-colours mode, where colours are replaced but a border keeps its width.
export const stateBar = (state: MeterState): string =>
  state === 'ok'
    ? ''
    : `border-l-4 pl-3 forced-colors:border-l-[CanvasText] ${state === 'near' ? 'border-l-warning' : 'border-l-danger'}`

// The picture of a total against its limit: neutral while it is fine, the warning colour near the limit and the critical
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

// A total against its limit: "8.1 GB of 10 GB (81 %)" always printed, then "near limit" or "over limit" in words with
// its own icon, and a bar that is only the picture of it. A total with no limit has the number alone.
export function Meter({
  label,
  used,
  limit,
  state,
  fmt,
  slot,
}: {
  label: string
  used: number
  limit: number | null
  state: MeterState
  fmt: (n: number) => string
  slot: string
}) {
  const pct = usedPercent(used, limit)
  return (
    <div
      data-slot="meter"
      data-meter={slot}
      data-state={state === 'ok' ? undefined : state}
      className={`flex min-w-0 flex-col gap-1.5 break-words ${stateBar(state)}`}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-medium">{label}</span>
        <MeterStateBadge state={state} />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums" data-slot="meter-reading">
        {reading(fmt(used), limit === null ? null : fmt(limit), pct, limit === 0)}
      </p>
      {pct !== null && <MeterBar label={label} pct={pct} state={state} />}
    </div>
  )
}
