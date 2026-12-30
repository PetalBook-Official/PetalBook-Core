import type { Dashboard, DashboardPerson, MeterState } from '@/api/types'
import { tc } from '@/i18n/console'
import { formatBytes } from '@/lib/bytes'
import { reading, usedPercent } from './Meter'

const td = tc.dashboard.capacity

export const plain = (n: number) => n.toLocaleString()
export const meterName = (key: string): string => (td.meters as Record<string, string>)[key] ?? key

// The totals that have a tile at the top, with their limit: they are not told again among the limits.
const ON_TILES = new Set(['people', 'spaces', 'bytes'])
const IN_BYTES = new Set(['heldBytes', 'assetCache', 'pinned'])

// Something near or over its limit.
export interface Mark {
  key: string
  name: string
  state: MeterState
  text: string
  // The page that has it: the people's usage, the site's storage budget, or the storage page.
  page: 'usage' | 'budget' | 'manage'
}

const list = (keys: string[]) => keys.map(meterName).join(' · ')

function ofPerson(p: DashboardPerson): Mark {
  const [over, near] = [list(p.over), list(p.near)]
  return {
    key: `${p.user.id}:${p.tenant}`,
    name: p.user.name || p.user.username,
    state: over ? 'over' : 'near',
    // The badge says which it is; only who is both needs it said for each.
    text: over && near ? `${td.overFor(over)} · ${td.nearFor(near)}` : over || near,
    page: 'usage',
  }
}

// What is near or over a limit and is not on a tile: the other totals, then the people. What is within its limit, or has
// none, is not listed.
export function marks(d: Dashboard): Mark[] {
  const c = d.capacity
  if (!c) return []
  const out: Mark[] = []
  const total = (key: string, used: number, limit: number | null, state: MeterState, page: Mark['page']) => {
    const pct = usedPercent(used, limit)
    if (state === 'ok' || limit === null || pct === null) return
    const fmt = IN_BYTES.has(key) ? formatBytes : plain
    const text = reading(fmt(used), fmt(limit), pct, limit === 0)
    out.push({ key, name: key === 'pinned' ? td.pinned : meterName(key), state, text, page })
  }
  for (const l of c.limits)
    if (!ON_TILES.has(l.key)) total(l.key, l.used, l.limit, l.state, l.key === 'pages' ? 'usage' : 'budget')
  if (c.pinned && c.pinned.limit > 0) {
    const { limit } = c.pinned
    const used = c.pinned.used ?? 0
    total('pinned', used, limit, used > limit ? 'over' : used >= limit * 0.9 ? 'near' : 'ok', 'manage')
  }
  return [...out, ...(c.people?.sample ?? []).map(ofPerson)]
}
