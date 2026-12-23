// The CSV of the public sites that match, as the page lists them: numbers in bytes, for a spreadsheet.

import type { TrafficPeriod, TrafficSite } from '@/api/types'
import { tp } from '@/i18n/publish'
import { takenDownText } from './site'

// A cell. A text a spreadsheet would read as a formula gets an apostrophe before it; one with a comma, a quote or a
// line break is quoted.
export function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v)
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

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
  // The mark at the start has a spreadsheet read the file as UTF-8.
  return `\uFEFF${[[...head, c.before], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`
}

export const csvName = (period: TrafficPeriod, day: string) => `public-traffic-${period}-${day}.csv`

export function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // The browser reads the address after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
