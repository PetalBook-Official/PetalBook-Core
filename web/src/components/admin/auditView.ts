import type { AuditFilters, AuditItem } from '@/api/types'
import { lang } from '@/i18n'
import { tsec } from '@/i18n/security'

// What the audit log's table shows, worked out from the rows already fetched: no request is made per row.
const ta = tsec.audit

export type AuditTone = 'danger' | 'warning' | 'neutral'

// Sensitive actions are marked with the danger tone, on the server's flag (`sensitive` on the row, set when it was written);
// the other events of the security category (refused sign-ins, limits, lockouts) get the warning tone, and are not called
// sensitive.
export function auditTone(r: Pick<AuditItem, 'category' | 'sensitive'>): AuditTone {
  if (r.sensitive) return 'danger'
  return r.category === 'security' ? 'warning' : 'neutral'
}

// A kind newer than the bundle is written as a phrase (role_granted -> Role granted), never as the raw id.
export const humaniseKind = (kind: string): string => {
  const words = kind.replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
export const kindLabel = (kind: string): string => ta.kinds[kind] ?? humaniseKind(kind)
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
const BACK_MS: Record<AuditRange, number> = { h24: 86_400_000, d7: 7 * 86_400_000, d30: 30 * 86_400_000 }
// What the address says for a preset (`range=`), next to the `from` it sets.
export const RANGE_PARAM: Record<AuditRange, string> = { h24: '24h', d7: '7d', d30: '30d' }
export const rangeOfParam = (v: string | null): AuditRange | null =>
  (Object.keys(RANGE_PARAM) as AuditRange[]).find((r) => RANGE_PARAM[r] === v) ?? null

// The start of a preset: that long before now, as a time (RFC 3339, which the server takes as it is; a bare day it reads as
// UTC midnight, which is not "the last 24 hours").
export function rangeFrom(range: AuditRange, now: Date = new Date()): string {
  return new Date(now.getTime() - BACK_MS[range]).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

// Which preset is on: the one the address names (`range=`) while it still has its `from` and no `to`; `custom` when any
// other day is set; '' when the log is not narrowed by time. Matching the address, not the clock, keeps a preset a preset
// when the page stays open past midnight.
export function rangeOf(f: Pick<AuditFilters, 'from' | 'to'>, param: string | null = null): AuditRange | 'custom' | '' {
  if (!f.from && !f.to) return ''
  const named = rangeOfParam(param)
  return named && f.from && !f.to ? named : 'custom'
}

// A person's name from what the page already holds: the rows' own `username` for their `user`, and the signed-in person.
export function nameIndex(rows: readonly AuditItem[], me?: { id: string; name: string }): Map<string, string> {
  const names = new Map<string, string>()
  if (me) names.set(me.id, me.name)
  for (const r of rows) if (r.user && r.username && !names.has(r.user)) names.set(r.user, r.username)
  return names
}

export const shortId = (id: string): string => id.slice(0, 8)

// Who did it. Only an actor id makes an actor: `username` on a row is the person acted on (or what someone typed on a
// refused sign-in), so it is never read as the actor. A name is known when the same person is the target of another row
// the page holds (or is the signed-in person); otherwise the actor is their short id, with the whole id as the tooltip. A
// row with no actor says so, except the server's own doings (the system category) and the command line.
export interface ActorView {
  kind: 'name' | 'id' | 'cli' | 'system' | 'none'
  text: string
  title?: string
}
export function actorOf(r: AuditItem, names: ReadonlyMap<string, string>): ActorView {
  if (r.actor) {
    const name = names.get(r.actor)
    return name ? { kind: 'name', text: name, title: r.actor } : { kind: 'id', text: shortId(r.actor), title: r.actor }
  }
  if (r.detail?.by === 'cli') return { kind: 'cli', text: ta.cli }
  if (r.category === 'system') return { kind: 'system', text: ta.system }
  return { kind: 'none', text: '—', title: ta.noActor }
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
