// The usage overview (docs/api.md, "Usage overview"): for the site's administrators, counts only. The fixtures add the
// rows up roughly: a person on two clients is counted a little less than twice.

import type { UsageClient, UsageOverview, UsagePair, UsagePeriod, UsageTotals, UsageVersion } from '../../types.ts'
import { USAGE_DAYS, type UsageRow } from '../data/usage.ts'
import { Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actsAsSite } from '../places.ts'

const LENGTH: Record<UsagePeriod, number> = { today: 1, days7: 7, days30: 30 }
const REACH: Record<UsagePeriod, number> = { today: 1, days7: 1.25, days30: 1.5 }

const isBrowser = (client: string) => client.startsWith('web.')
const isApp = (client: string) => !isBrowser(client) && client !== 'unknown'

function overview(c: Ctx): UsageOverview {
  if (!actsAsSite(c)) throw new Refusal(403, 'forbidden', 'Only a site administrator may do that.')
  const period = (c.query.get('period') ?? 'today') as UsagePeriod
  if (!(period in LENGTH)) throw new Refusal(400, 'invalid', 'period is today, days7 or days30.')
  if (c.data.admin.settings.find((s) => s.key === 'usage.overview')?.site.value === false) return { enabled: false }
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

export const usageRoutes: Route[] = [['GET', '/api/admin/usage/clients', (c): UsageOverview => overview(c)]]
