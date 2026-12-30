import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import type { Dashboard, DashboardSeries, MeterState } from '@/api/types'
import { useSession } from '@/api/hooks'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { tc } from '@/i18n/console'
import { can } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { useAdminPaths } from '../TenantScope'
import { absoluteDay, monthOf } from './format'
import { meterName, plain } from './marks'
import { MeterBar, MeterStateBadge, stateBar, usedPercent } from './Meter'
import { columns, HOME_GAP } from './tileColumns'

const tn = tc.dashboard.numbers

type TileSlot = 'people' | 'spaces' | 'storage' | 'active' | 'edits' | 'calls'
interface Tile {
  slot: TileSlot
  label: string
  value: string
  // The muted lines under the value: the period and the change, then the limit.
  notes: string[]
  // A longer explanation, behind a "?".
  help?: string
  // A total against a limit: the bar and, when it is near or over, the words.
  meter?: { pct: number; state: MeterState }
}

const signed = (delta: number, fmt: (n: number) => string) => `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))}`

// How far a total moved over the period, from its first day with a value; '' with fewer than two.
function moved(days: string[], s: DashboardSeries, fmt: (n: number) => string): string {
  const from = s.findIndex((v) => v !== null)
  const to = s.findLastIndex((v) => v !== null)
  if (from < 0 || to === from) return ''
  const delta = (s[to] as number) - (s[from] as number)
  if (from === 0) return delta === 0 ? tn.monthSame : tn.month(signed(delta, fmt))
  const day = absoluteDay(days[from])
  return delta === 0 ? tn.sinceSame(day) : tn.since(day, signed(delta, fmt))
}

// A total: where it stands (among the limits, else the last day of its history), its change, and its limit if it has one.
function total(d: Dashboard, slot: TileSlot, key: 'people' | 'spaces' | 'bytes'): Tile | null {
  const c = d.capacity
  const fmt = key === 'bytes' ? formatBytes : plain
  const l = c?.limits.find((x) => x.key === key)
  const series = c?.series
  const used = l?.used ?? series?.[key].findLast((v) => v !== null)
  if (used === undefined || used === null) return null
  const pages = key === 'spaces' ? c?.limits.find((x) => x.key === 'pages') : undefined
  const pct = l ? usedPercent(l.used, l.limit) : null
  return {
    slot,
    label: meterName(key),
    value: fmt(used),
    notes: [
      [pages ? tn.pages(plain(pages.used)) : '', series ? moved(series.days, series[key], fmt) : '']
        .filter(Boolean)
        .join(' · '),
      [
        l && l.limit !== null ? tn.ofLimit(fmt(l.limit)) : '',
        c?.projection?.key === key ? tn.full(monthOf(c.projection.reachOn)) : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ].filter(Boolean),
    meter: l && pct !== null ? { pct, state: l.state } : undefined,
  }
}

// The tiles the dashboard has the data for: a section the caller may not see gives none.
export function tiles(d: Dashboard): Tile[] {
  const out = [total(d, 'people', 'people'), total(d, 'spaces', 'spaces'), total(d, 'storage', 'bytes')]
  const a = d.activity
  if (a) {
    // The last full day is yesterday: the series ends with today, which is not over.
    const yesterday = a.activePeople.at(-2) ?? null
    const lastWeek = a.activePeople.at(-9) ?? null
    out.push({
      slot: 'active',
      label: tn.active,
      value: yesterday === null ? '—' : plain(yesterday),
      notes: [
        yesterday === null || lastWeek === null
          ? tn.yesterday
          : `${tn.yesterday} · ${yesterday === lastWeek ? tn.sameDaySame : tn.sameDay(signed(yesterday - lastWeek, plain))}`,
      ],
    })
    const week = a.edits.slice(-7)
    const before = a.edits.slice(-14, -7)
    const sum = (s: DashboardSeries) => s.reduce<number>((n, v) => n + (v ?? 0), 0)
    const delta = sum(week) - sum(before)
    const comparable = before.length === 7 && !before.includes(null)
    out.push({
      slot: 'edits',
      label: tn.edits,
      value: a.edits.some((v) => v !== null) ? plain(sum(week)) : '—',
      notes: [comparable ? `${tn.week} · ${delta === 0 ? tn.weekSame : tn.weekBefore(signed(delta, plain))}` : tn.week],
      help: tn.editsHelp,
    })
    out.push({
      slot: 'calls',
      label: tn.calls,
      value: plain(a.apiRequests7d + a.mcpRequests7d),
      notes: [`${tn.week} · ${tn.callsSplit(plain(a.apiRequests7d), plain(a.mcpRequests7d))}`],
    })
  }
  return out.filter((t): t is Tile => t !== null)
}

// The page that has the details of a tile, for whom may open it. The saved changes have none.
function usePages(site: boolean): Partial<Record<TileSlot, string>> {
  const { path } = useAdminPaths()
  const me = useSession().data?.user
  return {
    people: can(me, 'tenant.users.read') ? path('users', 'all') : undefined,
    spaces: can(me, 'tenant.spaces.read') ? path('spaces', 'all') : undefined,
    storage: can(me, 'tenant.storage.read')
      ? path('storage', 'manage')
      : can(me, 'tenant.usage.read')
        ? path('storage', 'usage')
        : undefined,
    active: site && can(me, 'site.status.read') ? path('statistics', 'usage') : undefined,
    calls: site && can(me, 'tenant.tokens.read') ? path('security', 'access') : undefined,
  }
}

// The label, the number and the lines under it are rows of the grid around the tiles, so in a row of tiles the numbers
// stand level whatever the length of a label. The whole tile is the target of its link.
function TileView({ t, to }: { t: Tile; to?: string }) {
  return (
    <div
      data-slot="key-number"
      data-tile={t.slot}
      data-state={t.meter && t.meter.state !== 'ok' ? t.meter.state : undefined}
      className={`relative row-span-3 grid min-w-0 grid-rows-subgrid gap-y-1 rounded-lg border bg-card p-3 ${t.meter ? stateBar(t.meter.state) : ''} ${to ? 'hover:bg-accent/50' : ''}`}
    >
      <dt className="flex min-w-0 items-start justify-between gap-1 text-xs text-muted-foreground">
        {to ? (
          <Link
            to={to}
            // Its tap box is the tile.
            data-touch-free=""
            className="min-w-0 break-words outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
          >
            {t.label}
          </Link>
        ) : (
          <span className="min-w-0 break-words">{t.label}</span>
        )}
        {to && <ChevronRight className="size-4 shrink-0" aria-hidden="true" />}
        {t.help && (
          // The room of the arrow the other tiles have: the button is 32 px, 36 for a finger, around the same 16.
          <span className="-my-2 -mr-2 pointer-coarse:-my-2.5 pointer-coarse:-mr-2.5">
            <HelpPopover>
              <p>{t.help}</p>
            </HelpPopover>
          </span>
        )}
      </dt>
      <dd className="m-0 row-span-2 grid min-w-0 grid-rows-subgrid gap-y-1">
        <span
          className="min-w-0 text-lg leading-tight font-semibold @min-[20rem]:text-xl break-words tabular-nums"
          data-slot="tile-value"
        >
          {t.value}
        </span>
        <span className="flex min-w-0 flex-col items-start gap-1 text-xs break-words text-muted-foreground tabular-nums">
          {t.notes.map((n) => (
            <span key={n} className="max-w-full" data-slot="tile-note">
              {n}
            </span>
          ))}
          {t.meter && (
            <>
              <MeterBar label={`${tn.title}: ${t.label}`} pct={t.meter.pct} state={t.meter.state} />
              <MeterStateBadge state={t.meter.state} />
            </>
          )}
        </span>
      </dd>
    </div>
  )
}

// The numbers to read at a glance, in one row of equal tiles: how many people and spaces and how much storage, how the
// server was used, each with its change. Only those of a section the caller may see are here.
export function KeyNumbers({ data }: { data: Dashboard }) {
  const pages = usePages(data.scope === 'site')
  const list = tiles(data)
  if (list.length === 0) return null
  return (
    <section aria-label={tn.title} data-slot="home-numbers" className="min-w-0">
      <dl className={`m-0 grid min-w-0 ${HOME_GAP} ${columns(list.length)}`}>
        {list.map((t) => (
          <TileView key={t.slot} t={t} to={pages[t.slot]} />
        ))}
      </dl>
    </section>
  )
}
