import type { UsageDay } from '@/api/types'
import { csvText } from '@/components/stats/csv'
import { tov } from '@/i18n/usageOverview'
import { clientIdName } from '@/lib/clientInfo'
import { isVersion, versionName, type Entry } from './words'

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
