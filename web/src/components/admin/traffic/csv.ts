// The CSV of the public sites that match, as the page lists them: numbers in bytes, for a spreadsheet.

import type { TrafficPeriod, TrafficSite } from '@/api/types'
import { csvText } from '@/components/stats/csv'
import { tp } from '@/i18n/publish'
import { takenDownText } from './site'

export function trafficCsv(sites: TrafficSite[], organization: (s: TrafficSite) => string): string {
  const w = tp.traffic
  const c = w.csv
  const head = [c.space, c.name, c.organization, c.slug, c.url, c.state, c.sent, c.pictures, c.downloads, c.views]
  const rows = sites.map((s) => [
    s.space,
    s.name,
    organization(s),
    s.slug,
    s.url,
    takenDownText(s) ?? (s.slug ? w.drawer.publicNow : w.noAddress),
    s.now.sent,
    s.now.pictures,
    s.now.downloads,
    s.now.views,
    s.before?.sent ?? '',
  ])
  return csvText([[...head, c.before], ...rows])
}

export const csvName = (period: TrafficPeriod, day: string) => `public-traffic-${period}-${day}.csv`

export { csvCell } from '@/components/stats/csv'
