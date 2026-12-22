import { useState } from 'react'
import type { ReportItem } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { tra } from '@/i18n/reportsAdmin'
import { StatusBadge } from '../StatusBadge'

// The moment the list or the report was drawn first: what "overdue" is measured against.
export function useNow(): number {
  return useState(() => Date.now())[0]
}

export const isOverdue = (r: ReportItem, now: number) => r.state === 'open' && Date.parse(r.due) <= now

// The reports about one space or one person, by the name they have on screen.
export type ReportsOnly = { name: string } & (
  { space: string; person?: undefined } | { person: string; space?: undefined }
)

// The address of the public site a page is in: `/p/{space}/`.
export const siteAddress = (url: string): string => /^\/p\/[^/]+\//.exec(url)?.[0] ?? ''

// What tells two reports with one title apart: the public address, the space, or the username. '' when the title says it.
export function whereOf(r: ReportItem): string {
  const where = r.url || r.space?.name || r.person?.username || ''
  return where === r.title ? '' : where
}

// Where a report stands: open or overdue, or what was done; and whether it is held.
export function ReportBadges({ report: r, now }: { report: ReportItem; now: number }) {
  const o = r.outcome
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {r.state === 'open' ? (
        isOverdue(r, now) ? (
          <StatusBadge tone="danger">{tra.badge.overdue}</StatusBadge>
        ) : (
          <StatusBadge tone="warning">{tra.state.open}</StatusBadge>
        )
      ) : o?.overturned ? (
        <StatusBadge tone="info">{tra.badge.overturned}</StatusBadge>
      ) : (
        <StatusBadge tone="neutral">{o && o.actions.length === 0 ? tra.badge.noAction : tra.state.closed}</StatusBadge>
      )}
      {r.held && <Badge variant="outline">{tra.badge.held}</Badge>}
    </span>
  )
}
