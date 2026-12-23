// The parts of one app platform's versions (docs/api.md, "Usage overview"), for the ring, its list and the chart by day.
// The order of versions is the server's `rank`; nothing here compares them.

import type { UsageVersionDay, UsageVersions } from '@/api/types'
import { NAMED_MARKS, QUIET_MARKS, type PartMark } from '@/components/stats/marks'

export type Spread = Extract<UsageVersions, { enabled: true }>
export type Count = 'people' | 'devices'
// Versions from `since` on (itself included) and older than `before` (itself not); either may be open ("").
export interface VersionRange {
  since: string
  before: string
}

export const REST = '~rest'
export const OUTSIDE = '~outside'
export const UNKNOWN = '~unknown'
// How many versions are told apart by name.
const NAMED = NAMED_MARKS.length

export interface Part {
  id: string
  mark: PartMark
}
export interface SpreadDay {
  day: string
  counted: boolean
  total: number
  // By part id.
  values: Record<string, number>
}
export interface VersionRow {
  version: string
  value: number
  part: Part
  // Where the version stands: in the chosen range (every one without a range), outside it, or not to be compared.
  where: 'inside' | 'outside' | 'unknown'
}

export const rankOf = (data: Spread, version: string) => data.versions.find((v) => v.version === version)?.rank ?? null

// What of a range can be chosen: a version that has a rank. A choice that leaves nothing between the two is not one.
export function rangeOf(data: Spread, asked: VersionRange): VersionRange {
  const since = rankOf(data, asked.since) === null ? '' : asked.since
  let before = rankOf(data, asked.before) === null ? '' : asked.before
  if (since && before && rankOf(data, before)! >= rankOf(data, since)!) before = ''
  return { since, before }
}

// The mark of each named version. `all` are those named without a range: a version keeps its place among them as long
// as the order of the versions stays the order of the strengths; else the places are given anew.
function placesOf(named: number[], all: number[]): number[] {
  let last = -1
  const kept = named.map((i) => {
    const at = all.indexOf(i)
    last = at < 0 ? last + 1 : at
    return last
  })
  return kept.every((at, k) => at < NAMED && (k === 0 || at > kept[k - 1])) ? kept : named.map((_, k) => k)
}

export function spreadOf(data: Spread, days: UsageVersionDay[], range: VersionRange, count: Count) {
  const state = days.findLast((d) => d.counted)
  const ranged = range.since !== '' || range.before !== ''
  // Rank 1 is the newest: "since" keeps the ranks up to its own, "before" those past its own.
  const last = range.since ? rankOf(data, range.since)! : Infinity
  const past = range.before ? rankOf(data, range.before)! : 0
  const where = data.versions.map(({ version, rank }): VersionRow['where'] => {
    if (version === 'unknown') return 'unknown'
    if (!ranged) return 'inside'
    if (rank === null) return 'unknown'
    return rank <= last && rank > past ? 'inside' : 'outside'
  })
  const now = data.versions.map((_, i) => state?.[count][i] ?? 0)

  // The most used of those kept, then in the order of the versions (newest first).
  const top = (kept: (i: number) => boolean) =>
    data.versions
      .map((_, i) => i)
      .filter((i) => now[i] > 0 && kept(i) && !['unknown', 'other'].includes(data.versions[i].version))
      .sort((a, b) => now[b] - now[a] || a - b)
      .slice(0, NAMED)
      .sort((a, b) => a - b)
  const all = top(() => true)
  const named = ranged ? top((i) => where[i] === 'inside') : all
  const places = placesOf(named, all)
  const parts: Part[] = named.map((i, k) => ({ id: data.versions[i].version, mark: NAMED_MARKS[places[k]] }))
  const quiet: Part[] = [
    { id: REST, mark: QUIET_MARKS.rest },
    { id: OUTSIDE, mark: QUIET_MARKS.outside },
    { id: UNKNOWN, mark: QUIET_MARKS.unknown },
  ]
  const partIds = data.versions.map(({ version }, i) =>
    where[i] === 'unknown' ? UNKNOWN : where[i] === 'outside' ? OUTSIDE : named.includes(i) ? version : REST,
  )

  let within = 0
  const byDay: SpreadDay[] = days.map((d) => {
    const values: Record<string, number> = {}
    let total = 0
    d[count].forEach((n, i) => {
      values[partIds[i]] = (values[partIds[i]] ?? 0) + n
      total += n
    })
    return { day: d.day, counted: d.counted, total, values }
  })
  const shown = [...parts, ...quiet.filter((p) => byDay.some((d) => (d.values[p.id] ?? 0) > 0))]
  const at = state ? byDay[days.indexOf(state)] : undefined

  const rows: VersionRow[] = data.versions.flatMap(({ version }, i) => {
    if (now[i] <= 0) return []
    if (where[i] === 'inside') within += now[i]
    return [{ version, value: now[i], part: shown.find((p) => p.id === partIds[i])!, where: where[i] }]
  })
  // Inside first, then outside, then what cannot be compared, "unknown" last; each in the order of the versions.
  const order = (r: VersionRow) => (r.version === 'unknown' ? 3 : ['inside', 'outside', 'unknown'].indexOf(r.where))
  rows.sort((a, b) => order(a) - order(b))

  const unknown = at?.values[UNKNOWN] ?? 0
  const figures =
    ranged && at ? { within, outside: at.total - within - unknown, unknown, everybody: at.total } : undefined

  return { parts: shown, days: byDay, state: at, figures, rows, ranged }
}
