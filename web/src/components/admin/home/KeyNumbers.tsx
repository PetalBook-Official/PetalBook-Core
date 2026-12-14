import type { Dashboard, DashboardLimit, DashboardSeries, MeterState } from '@/api/types'
import { tc } from '@/i18n/console'
import { formatBytes } from '@/lib/bytes'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { MeterBar, MeterStateBadge, stateBar, usedPercent } from './Meter'

const tn = tc.dashboard.numbers
const ta = tc.dashboard.activity
const plain = (n: number) => String(n)

interface Tile {
  slot: string
  label: string
  value: string
  // One muted line under the value.
  sub?: string
  // A longer explanation, behind a "?".
  help?: string
  // A total against a limit: the bar and, when it is near or over, the words.
  meter?: { pct: number; state: MeterState }
}

const latest = (s: DashboardSeries | undefined): number | null => s?.findLast((v) => v !== null) ?? null

// A total that has a limit (read from the capacity limits) or only a history (the latest day of it).
function total(
  slot: string,
  limits: DashboardLimit[],
  key: string,
  series: DashboardSeries | undefined,
  fmt: (n: number) => string,
): Tile | null {
  const l = limits.find((x) => x.key === key)
  const label = (tc.dashboard.capacity.meters as Record<string, string>)[key] ?? key
  if (l) {
    const pct = usedPercent(l.used, l.limit)
    return {
      slot,
      label,
      value: fmt(l.used),
      sub: l.limit === null ? undefined : tn.ofLimit(fmt(l.limit)),
      meter: pct === null ? undefined : { pct, state: l.state },
    }
  }
  const v = latest(series)
  return v === null ? null : { slot, label, value: fmt(v) }
}

// Columns by the width of the page, for n tiles, so that no row is left with holes: two on a phone (an odd last tile
// takes the whole row), three (or n, if fewer) on a tablet, all of them in one row where it is wide.
const MID = [0, 1, 2, 3, 2, 3, 3]
const WIDE = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5', 'grid-cols-6']
const MIDC = ['', '@min-[40rem]:grid-cols-1', '@min-[40rem]:grid-cols-2', '@min-[40rem]:grid-cols-3']
export function columns(n: number): string {
  const wide = WIDE[Math.min(n, 6)]
  return [
    'grid-cols-2 [&>:last-child:nth-child(odd)]:col-span-2',
    '@min-[40rem]:[&>:last-child:nth-child(odd)]:col-span-1',
    MIDC[MID[Math.min(n, 6)]],
    `@min-[64rem]:${wide}`,
  ].join(' ')
}

// The tiles the dashboard has the data for: a section the caller may not see gives none.
export function tiles(d: Dashboard): Tile[] {
  const out: (Tile | null)[] = []
  const c = d.capacity
  if (c) {
    out.push(total('people', c.limits, 'people', c.series?.people, plain))
    out.push(total('spaces', c.limits, 'spaces', c.series?.spaces, plain))
    out.push(total('storage', c.limits, 'bytes', c.series?.bytes, formatBytes))
  }
  const a = d.activity
  if (a) {
    const counted = a.activePeople.some((v) => v !== null) || a.edits.some((v) => v !== null)
    // The last full day is yesterday: the series ends with today, which is not over.
    const yesterday = a.activePeople.at(-2) ?? null
    const week = a.edits.slice(-7).reduce<number>((n, v) => n + (v ?? 0), 0)
    out.push({ slot: 'yesterday', label: ta.yesterday, value: yesterday === null ? '—' : String(yesterday) })
    out.push({ slot: 'edits7', label: ta.last7, value: counted ? String(week) : '—', help: ta.editsHelp })
    out.push({
      slot: 'apiMcp',
      label: tn.apiAndMcp,
      value: String(a.apiRequests7d + a.mcpRequests7d),
      sub: tn.apiAndMcpSplit(String(a.apiRequests7d), String(a.mcpRequests7d)),
    })
  }
  return out.filter((t): t is Tile => t !== null)
}

function TileView({ t }: { t: Tile }) {
  return (
    <div
      data-slot="key-number"
      data-tile={t.slot}
      data-state={t.meter && t.meter.state !== 'ok' ? t.meter.state : undefined}
      className={`flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3 ${t.meter ? stateBar(t.meter.state) : ''}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-1">
        <dt className="min-w-0 text-xs break-words text-muted-foreground">{t.label}</dt>
        {t.help && (
          <span className="-mt-3 -mr-3">
            <HelpPopover>
              <p>{t.help}</p>
            </HelpPopover>
          </span>
        )}
      </div>
      <dd className="m-0 flex min-w-0 flex-col gap-1">
        <span className="text-xl leading-tight font-semibold tabular-nums">{t.value}</span>
        {t.sub && <span className="text-xs break-words text-muted-foreground tabular-nums">{t.sub}</span>}
        {t.meter && (
          <>
            <MeterBar label={`${tn.title}: ${t.label}`} pct={t.meter.pct} state={t.meter.state} />
            <MeterStateBadge state={t.meter.state} />
          </>
        )}
      </dd>
    </div>
  )
}

// The numbers to read at a glance, across the top: how many people and spaces and how much storage (against its limit),
// how the server was used. All of them are already on the dashboard, and only
// the ones whose section the caller may see are here.
export function KeyNumbers({ data }: { data: Dashboard }) {
  const list = tiles(data)
  if (list.length === 0) return null
  return (
    <section aria-label={tn.title} data-slot="home-numbers" className="min-w-0">
      <dl className={`m-0 grid min-w-0 gap-3 ${columns(list.length)}`}>
        {list.map((t) => (
          <TileView key={t.slot} t={t} />
        ))}
      </dl>
    </section>
  )
}
