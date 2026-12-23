import type { UsageDay } from '@/api/types'
import { csvText } from '@/components/stats/csv'
import { shareOf } from '@/components/stats/share'
import { tov } from '@/i18n/usageOverview'
import { clientIdName } from '@/lib/clientInfo'
import type { Count, VersionRow } from './spread'
import { isVersion, spreadName, versionName, type Entry } from './words'

// The list as it is shown: an entry a row, then the people of each of the last 30 days.
export function usageCsv(entries: Entry[], series: UsageDay[], view: 'clients' | 'versions'): string {
  const versions = view === 'versions'
  return csvText([
    [
      tov.name,
      ...(versions ? [tov.version, tov.state] : []),
      tov.people,
      tov.devices,
      tov.firstSeen,
      ...series.map((d) => d.day),
    ],
    ...entries.map((e) => [
      clientIdName(e.client),
      ...(isVersion(e) ? [versionName(e.version), e.state ? tov.states[e.state] : ''] : []),
      e.now.people,
      e.now.devices,
      e.firstSeen,
      ...e.days,
    ]),
  ])
}

// The version list as it is shown: the platform and the day it stands for, then each version with its number and share;
// with a range, where it falls.
export function spreadCsv(
  rows: VersionRow[],
  of: { client: string; day: string; total: number; count: Count; ranged: boolean },
): string {
  const words = tov.spread
  const where = { inside: words.inside, outside: words.outside, unknown: words.unknown }
  return csvText([
    [words.platform, tov.chart.day, tov.version, words[of.count], words.share, ...(of.ranged ? [words.range] : [])],
    ...rows.map((r) => [
      clientIdName(of.client),
      of.day,
      spreadName(r.version),
      r.value,
      shareOf(r.value, of.total),
      ...(of.ranged ? [where[r.where]] : []),
    ]),
  ])
}
