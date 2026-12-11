import type { AuditFilters, AuditItem } from '@/api/types'
import { lang } from '@/i18n'
import { tsec } from '@/i18n/security'

// What the audit log's table shows, worked out from the rows already fetched: no request is made per row.
const ta = tsec.audit

export type AuditTone = 'danger' | 'warning' | 'neutral'

// The actions that delete, purge, refuse or flag something are marked as sensitive (the danger tone); the rest of the
// security category is marked as a security event (the warning tone). The server holds the authoritative list for the
// "Sensitive actions" filter; a row carries no flag, so this is the console's own reading of the kind.
const DANGER =
  /(^|_)(deleted|purged)$|^(login_failed|lockout|passkey_clone|dropped|rate_limited|view_as_declined|join_denied|scim_user_removed|scim_user_suspended|password_set_by_admin|sessions_ended)$/
export function auditTone(kind: string, category: string): AuditTone {
  if (DANGER.test(kind)) return 'danger'
  return category === 'security' ? 'warning' : 'neutral'
}

export const kindLabel = (kind: string): string => ta.kinds[kind] ?? kind
export const categoryLabel = (category: string): string => ta.categories[category] ?? category

// A day as the viewer's calendar writes it, YYYY-MM-DD (what the date filters take).
export function dayOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const longDay = new Intl.DateTimeFormat(lang, { weekday: 'short', year: 'numeric', month: 'long', day: 'numeric' })

// "Today", "Yesterday", or the date in the viewer's language.
export function dayLabel(key: string, now: Date = new Date()): string {
  if (key === dayOf(now)) return ta.today
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (key === dayOf(yesterday)) return ta.yesterday
  const [y, m, d] = key.split('-').map(Number)
  return longDay.format(new Date(y, m - 1, d))
}

export interface AuditDay {
  key: string
  label: string
  rows: AuditItem[]
}

// The rows (newest first, as the server sends them) under one heading for each day they fall on, in the viewer's time.
export function groupByDay(rows: readonly AuditItem[], now: Date = new Date()): AuditDay[] {
  const days: AuditDay[] = []
  for (const r of rows) {
    const d = new Date(r.at)
    const key = Number.isNaN(d.getTime()) ? '' : dayOf(d)
    const last = days.at(-1)
    if (last && last.key === key) last.rows.push(r)
    else days.push({ key, label: key ? dayLabel(key, now) : '', rows: [r] })
  }
  return days
}

export type AuditRange = 'h24' | 'd7' | 'd30'
const BACK: Record<AuditRange, number> = { h24: 1, d7: 7, d30: 30 }

// The first day a preset covers: that many days back from now (the date filters are whole days, both ends included).
export function rangeFrom(range: AuditRange, now: Date = new Date()): string {
  const d = new Date(now)
  d.setDate(d.getDate() - BACK[range])
  return dayOf(d)
}

// Which preset the filters are: one of the three when they are exactly that, `custom` when a day is set otherwise, and
// '' when the log is not narrowed by time.
export function rangeOf(f: Pick<AuditFilters, 'from' | 'to'>, now: Date = new Date()): AuditRange | 'custom' | '' {
  if (!f.from && !f.to) return ''
  if (!f.to) for (const r of Object.keys(BACK) as AuditRange[]) if (f.from === rangeFrom(r, now)) return r
  return 'custom'
}

// A person's name from what the page already holds: the rows' own `username` for their `user`, and the signed-in person.
export function nameIndex(rows: readonly AuditItem[], me?: { id: string; name: string }): Map<string, string> {
  const names = new Map<string, string>()
  if (me) names.set(me.id, me.name)
  for (const r of rows) if (r.user && r.username && !names.has(r.user)) names.set(r.user, r.username)
  return names
}

// Who did it. A row with no actor was done by the person themselves (a sign-in) or by the server; the command line says so.
export function actorOf(r: AuditItem, names: ReadonlyMap<string, string>): string {
  if (r.actor) return names.get(r.actor) ?? ta.otherAdmin
  if (r.detail?.by === 'cli') return ta.cli
  return r.username || ta.system
}

const NAME_KEYS = ['name', 'title', 'username', 'domain', 'slug'] as const

// What it was done to: the person, else a name the row's detail carries; none otherwise.
export function targetOf(r: AuditItem): string {
  if (r.username) return r.username
  for (const k of NAME_KEYS) {
    const v = r.detail?.[k]
    if (typeof v === 'string' && v !== '') return v
  }
  return ''
}
