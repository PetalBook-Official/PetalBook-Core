import type { ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { tp } from '@/i18n/pressure'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE } from '@/lib/density'

// The parts the site's budget page and a tenant's usage page share (docs/api.md, "Storage pressure"): a figure, the bar,
// the waits people see, the list of what is reclaimed next, and the amber notice.

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{value}</dd>
    </div>
  )
}

// The bar of what is used against what counts as the budget.
export function Meter({ share, fill, label = tp.meterLabel }: { share: number; fill: string; label?: string }) {
  const pct = Math.min(100, Math.max(0, share * 100))
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="h-3 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

// What a site administrator is told when the band is critical: the real cause the others never see.
export const stepName = (step: string): string =>
  Object.hasOwn(tp.steps, step) ? (tp.steps as Record<string, string>)[step] : step

export function NextList({
  next,
  title = tp.next.title,
}: {
  next: { step: string; space?: { id: string; name: string }; bytes: number; score?: number }[]
  title?: string
}) {
  return (
    <SettingsSection title={title}>
      {next.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tp.next.empty}</p>
      ) : (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border" data-slot="storage-next">
          {next.map((n, i) => (
            <Line
              key={`${n.space?.id ?? ''}${i}`}
              name={n.space?.name ?? stepName(n.step)}
              detail={`${stepName(n.step)}${n.score === undefined ? '' : ` · ${tp.score(n.score.toFixed(1))}`}`}
              bytes={n.bytes}
            />
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

// One row of a list: the space's name and what happened to it, the bytes at the end; they wrap under each other on a
// narrow screen.
export function Line({ name, detail, bytes }: { name: string; detail: string; bytes: number }) {
  return (
    <li className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 ${CARD_EDGE}`}>
      <div className="min-w-0 flex-1 basis-40">
        <div className="text-sm font-medium break-words">{name}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </div>
      <span className="shrink-0 text-sm tabular-nums">{formatBytes(bytes)}</span>
    </li>
  )
}

export function Waits({
  waits: w,
  overTarget = tp.waits.overTarget,
}: {
  waits: { restoreShare: number; restoreP95Seconds: number; opens: number }
  overTarget?: string
}) {
  const over = w.restoreShare > 0.05 || w.restoreP95Seconds > 30
  // No opens yet (a new server, or before any space was opened in 30 days): a share and a percentile of nothing
  // would read as "0%, 0 s", which says something that was not measured.
  if (w.opens === 0) {
    return (
      <SettingsSection title={tp.waits.title}>
        <p className="text-sm text-muted-foreground" data-slot="storage-waits-empty">
          {tp.waits.none}
        </p>
      </SettingsSection>
    )
  }
  return (
    <SettingsSection title={tp.waits.title}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @xl:grid-cols-3" data-slot="storage-waits">
        <Fact label={tp.waits.restoreShare} value={`${(w.restoreShare * 100).toFixed(1)}%`} />
        <Fact label={tp.waits.p95} value={tp.waits.seconds(String(Math.round(w.restoreP95Seconds * 10) / 10))} />
      </dl>
      <p className="text-xs text-muted-foreground">{tp.waits.opens(w.opens.toLocaleString())}</p>
      {over && <p className="text-xs text-muted-foreground">{overTarget}</p>}
    </SettingsSection>
  )
}

// An amber notice, not an error: a thing to know that the person may act on.
export function Notice({ slot, children }: { slot: string; children: ReactNode }) {
  return (
    <p
      role="status"
      data-slot={slot}
      className={`flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200 ${CARD_EDGE}`}
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  )
}
