import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { DashboardItem, DashboardKind } from '@/api/types'
import type { StatusTone } from '../StatusBadge'

// How urgent each kind of thing is. The server answers kinds, never severities: this is the one place that grades them.
// It is a Record over every kind, so a kind added to the API does not compile until it has a grade.
export type Severity = 'critical' | 'warning' | 'info'

export const SEVERITIES: readonly Severity[] = ['critical', 'warning', 'info']

export const SEVERITY: Record<DashboardKind, Severity> = {
  // Something is broken now.
  syncFailed: 'critical',
  remoteOffline: 'critical',
  mailNotSent: 'critical',
  repoProviderFailing: 'critical',
  // Over a limit: what goes past it is refused now.
  tenantsOver: 'critical',
  orgOver: 'critical',
  // It will break soon, or needs a decision.
  certificateExpiring: 'warning',
  tokenExpiring: 'warning',
  domainTrouble: 'warning',
  jobsFailed: 'warning',
  // Waiting for a person.
  contentSetAside: 'info',
  pastDeadline: 'info',
  joinRequests: 'info',
}

// What a severity looks like: the status color (never the brand's), an icon and, beside them in the markup, its word.
export const SEVERITY_UI: Record<Severity, { tone: StatusTone; icon: LucideIcon; bar: string }> = {
  critical: { tone: 'danger', icon: CircleAlert, bar: 'border-l-danger' },
  warning: { tone: 'warning', icon: TriangleAlert, bar: 'border-l-warning' },
  info: { tone: 'info', icon: Info, bar: 'border-l-info' },
}

// A later server may answer a kind that this app does not know.
export const knownAttention = (kind: DashboardKind): boolean => Object.hasOwn(SEVERITY, kind)
export const severityOf = (kind: DashboardKind): Severity => (knownAttention(kind) ? SEVERITY[kind] : 'info')

// Critical first, then warning, then info; inside a severity the server's order (the sort is stable).
export function bySeverity(items: DashboardItem[]): DashboardItem[] {
  const rank = (it: DashboardItem) => SEVERITIES.indexOf(severityOf(it.kind))
  return [...items].sort((a, b) => rank(a) - rank(b))
}
