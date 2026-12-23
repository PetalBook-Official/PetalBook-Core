// The usage overview (docs/api.md, "Usage overview"): for the site's administrators, counts only. The fixtures add the
// rows up roughly: a person on two clients is counted a little less than twice.

import type {
  UsageClient,
  UsageOverview,
  UsagePair,
  UsagePeriod,
  UsageTotals,
  UsageVersion,
  UsageVersions,
} from '../../types.ts'
import { USAGE_DAYS, type UsageRow, type UsageStateRow } from '../data/usage.ts'
import { Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actsAsSite } from '../places.ts'

const LENGTH: Record<UsagePeriod, number> = { today: 1, days7: 7, days30: 30 }
const REACH: Record<UsagePeriod, number> = { today: 1, days7: 1.25, days30: 1.5 }

const isBrowser = (client: string) => client.startsWith('web.')
const isApp = (client: string) => !isBrowser(client) && client !== 'unknown'

// A version number: 1 to 4 numbers, with what follows "-" or "+". Good enough for made-up data; the order is the
// server's to decide.
const VERSION = /^(\d+(?:\.\d+){0,3})(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/

// The newer of two version numbers comes first.
function newerFirst(a: RegExpExecArray, b: RegExpExecArray): number {
  const part = (m: RegExpExecArray, i: number) => BigInt(m[1].split('.')[i] ?? 0)
  for (let i = 0; i < 4; i++) if (part(a, i) !== part(b, i)) return part(a, i) < part(b, i) ? 1 : -1
  // A release is newer than its pre-releases.
  if (!a[2] || !b[2]) return (a[2] ? 1 : 0) - (b[2] ? 1 : 0)
  return b[2].localeCompare(a[2], 'en', { numeric: true })
}

// The app platforms the answer can be asked about.
const PLATFORMS = /^(desktop\.(windows|macos|linux|other)|ios|android)$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
// A day that exists, as the server reads it: not 30 February.
const isDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)

function ranked(names: string[]): { version: string; rank: number | null }[] {
  const all = names
    .map((version) => ({ version, number: VERSION.exec(version) }))
    .sort((a, b) =>
      a.number && b.number
        ? newerFirst(a.number, b.number)
        : a.number
          ? -1
          : b.number
            ? 1
            : a.version.localeCompare(b.version),
    )
  let rank = 0
  return all.map(({ version, number }, i) => {
    const before = all[i - 1]?.number
    if (number && !(before && newerFirst(before, number) === 0)) rank++
    return { version, rank: number ? rank : null }
  })
}

// A device for each person, and a second one for every fourth.
const devicesOf = (people: number) => people + Math.floor(people / 4)

function versions(c: Ctx): UsageVersions {
  guard(c)
  if (off(c)) return { enabled: false }
  const { since, versions: rows, missed } = c.data.admin.usage
  const day = (ago: number) => rfc3339(c.now() - ago * 86_400_000).slice(0, 10)
  const today = day(0)
  const asked = { client: c.query.get('client'), from: c.query.get('from'), to: c.query.get('to') }
  if (asked.client && !PLATFORMS.test(asked.client)) throw new Refusal(400, 'invalid', 'client is an app platform.')
  if (asked.from !== null || asked.to !== null) {
    const { from, to } = asked
    if (!from || !to || !isDay(from) || !isDay(to) || from > to || to > today)
      throw new Refusal(400, 'invalid', 'from and to are two days, not in the future, in that order.')
  }
  const now = (of: UsageStateRow[]) => of.reduce((n, r) => n + r.people[USAGE_DAYS - 1], 0)
  const clients = [...new Set(rows.map((r) => r.client))]
    .map((client) => {
      const of = rows.filter((r) => r.client === client)
      return { client, people: now(of), devices: of.reduce((n, r) => n + devicesOf(r.people[USAGE_DAYS - 1]), 0) }
    })
    .sort((a, b) => b.people - a.people || a.client.localeCompare(b.client))
  const client = asked.client || (clients[0]?.client ?? '')
  const of = rows.filter((r) => r.client === client)
  const list = ranked(of.map((r) => r.version))
  const kept = since === null ? null : day(since)
  const to = asked.to ?? today
  let from = asked.from ?? day(29)
  // Days asked for from before the first that is kept start there.
  const first = kept ?? today
  if (asked.from !== null && from < first) from = first < to ? first : to
  const ago = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000)
  const days = Array.from({ length: ago(from) - ago(to) + 1 }, (_, i) => {
    const back = ago(from) - i
    const counted = back === 0 || (since !== null && back <= since && !missed.includes(back))
    const people = counted
      ? list.map(({ version }) => of.find((r) => r.version === version)!.people[USAGE_DAYS - 1 - back] ?? 0)
      : []
    return { day: day(back), counted, people, devices: people.map(devicesOf) }
  })
  return { enabled: true, client, today, from, to, since: kept, clients, versions: list, days }
}

function guard(c: Ctx) {
  if (!actsAsSite(c)) throw new Refusal(403, 'forbidden', 'Only a site administrator may do that.')
}
const off = (c: Ctx) => c.data.admin.settings.find((s) => s.key === 'usage.overview')?.site.value === false

function overview(c: Ctx): UsageOverview {
  guard(c)
  const period = (c.query.get('period') ?? 'today') as UsagePeriod
  if (!(period in LENGTH)) throw new Refusal(400, 'invalid', 'period is today, days7 or days30.')
  if (off(c)) return { enabled: false }
  const { since, rows } = c.data.admin.usage
  const length = LENGTH[period]
  const day = (ago: number) => rfc3339(c.now() - ago * 86_400_000).slice(0, 10)
  // The people and devices of some rows in the `length` days that ended `ago` days ago.
  const over = (of: UsageRow[], ago: number): UsagePair => {
    const days = Array.from({ length }, (_, i) => of.reduce((n, r) => n + (r.people[USAGE_DAYS - 1 - ago - i] ?? 0), 0))
    const people = Math.round(Math.max(0, ...days) * REACH[period])
    return { people, devices: Math.round(people * 1.3) }
  }
  // As the server: nothing to compare with where nothing was counted then.
  const counted = since !== null && since >= length && over(rows, length).devices > 0
  const totals = (ago: number): UsageTotals => {
    const all = over(rows, ago)
    const apps = over(
      rows.filter((r) => isApp(r.client)),
      ago,
    ).people
    const browsers = over(
      rows.filter((r) => isBrowser(r.client)),
      ago,
    ).people
    return { people: Math.round(all.people * 0.85), devices: all.devices, appPeople: apps, browserPeople: browsers }
  }
  const entry = (client: string, of: UsageRow[]): UsageClient => ({
    client,
    now: over(of, 0),
    before: counted ? over(of, length) : null,
    days: Array.from({ length: 30 }, (_, i) => of.reduce((n, r) => n + r.people[USAGE_DAYS - 30 + i], 0)),
    firstSeen: day(Math.max(...of.map((r) => r.first))),
  })
  const used = (e: UsageClient) => e.days.some((n) => n > 0)
  const byPeople = (a: UsageClient, b: UsageClient) => b.now.people - a.now.people
  const clients = [...new Set(rows.map((r) => r.client))]
    .map((id) =>
      entry(
        id,
        rows.filter((r) => r.client === id),
      ),
    )
    .filter(used)
    .sort(byPeople)
  const versions = rows
    .filter((r) => r.version !== '')
    .map((r): UsageVersion => {
      const e = entry(r.client, [r])
      const gone = e.days.slice(-7).every((n) => n === 0)
      const state = r.first < 7 && since !== null && since > r.first ? 'new' : gone ? 'leaving' : ''
      return { ...e, version: r.version, state }
    })
    .filter(used)
    .sort(byPeople)
  return {
    enabled: true,
    since: since === null ? null : day(since),
    day: day(0),
    period,
    total: { now: totals(0), before: counted ? totals(length) : null },
    series: Array.from({ length: 30 }, (_, i) => {
      const at = USAGE_DAYS - 30 + i
      const sum = (of: UsageRow[]) => of.reduce((n, r) => n + r.people[at], 0)
      const appDevices = Math.round(sum(rows.filter((r) => isApp(r.client))) * 1.2)
      const browserDevices = Math.round(sum(rows.filter((r) => isBrowser(r.client))) * 1.3)
      const unknownDevices = Math.round(sum(rows.filter((r) => r.client === 'unknown')) * 1.2)
      return {
        day: day(29 - i),
        people: Math.round(sum(rows) * 0.85),
        devices: appDevices + browserDevices + unknownDevices,
        appDevices,
        browserDevices,
      }
    }),
    clients,
    versions,
  }
}

export const usageRoutes: Route[] = [
  ['GET', '/api/admin/usage/clients', (c): UsageOverview => overview(c)],
  ['GET', '/api/admin/usage/versions', (c): UsageVersions => versions(c)],
]
