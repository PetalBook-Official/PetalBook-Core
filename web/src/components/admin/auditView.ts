import type { AuditFilters, AuditItem } from '@/api/types'
import { clientIdName } from '@/lib/clientInfo'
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

// The client a sign-in came from, by name: the detail keeps "desktop.windows" or "web.chrome", and an app's version.
export function clientOfDetail(detail: AuditItem['detail']): string {
  const id = detail?.client
  if (typeof id !== 'string' || !id) return ''
  const version = typeof detail?.clientVersion === 'string' ? ` ${detail.clientVersion}` : ''
  return clientIdName(id) + version
}

export const shortId = (id: string): string => id.slice(0, 8)

// The kinds the server writes for a person's own sign-in: it records the account (`user`) and the name (`username`, as
// typed for a refused one) and no actor, since the person is the one acting. They are read as the actor and have no
// other object.
export const isSigninKind = (kind: string): boolean => kind === 'login' || kind === 'login_failed'

// Who did it. Only an actor id makes an actor, except on a sign-in row (above), whose person is the actor: for a sign-in
// the account's name, for a refused one the name that was typed (which may be nobody's). On any other row `username` is the
// person acted on, so it is never read as the actor. A name is known when the same person is the target of another row the
// page holds (or is the signed-in person); otherwise the actor is their short id, with the whole id as the tooltip. A row
// with no actor says so, except the server's own doings (the system category) and the command line.
export interface ActorView {
  kind: 'name' | 'id' | 'typed' | 'cli' | 'system' | 'none'
  text: string
  title?: string
}
export function actorOf(r: AuditItem, names: ReadonlyMap<string, string>): ActorView {
  if (r.actor) {
    const name = names.get(r.actor)
    return name ? { kind: 'name', text: name, title: r.actor } : { kind: 'id', text: shortId(r.actor), title: r.actor }
  }
  if (isSigninKind(r.kind)) {
    if (r.user) {
      const name = r.username || names.get(r.user)
      return name ? { kind: 'name', text: name, title: r.user } : { kind: 'id', text: shortId(r.user), title: r.user }
    }
    if (r.username) return { kind: 'typed', text: r.username, title: ta.typedName }
  }
  if (r.detail?.by === 'cli') return { kind: 'cli', text: ta.cli }
  if (r.category === 'system') return { kind: 'system', text: ta.system }
  return { kind: 'none', text: '—', title: ta.noActor }
}

const NAME_KEYS = ['name', 'title', 'username', 'domain', 'slug'] as const

// The organization a row is about, as an id: only where the row is about it and says nothing else (a site administrator
// entering its scope, `tenant_console_opened`, whose detail holds the id and no name). '' for any other row.
export function orgOf(r: AuditItem): string {
  const id = r.kind === 'tenant_console_opened' ? r.detail?.tenant : undefined
  return typeof id === 'string' ? id : ''
}

// What it was done to: the person, else a name the row's detail carries, else the organization (by the names the page
// holds, or its short id); none otherwise. A sign-in has no object: its person is the actor.
export function targetOf(r: AuditItem, orgs?: ReadonlyMap<string, string>): string {
  if (isSigninKind(r.kind)) return ''
  if (r.username) return r.username
  for (const k of NAME_KEYS) {
    const v = r.detail?.[k]
    if (typeof v === 'string' && v !== '') return v
  }
  const org = orgOf(r)
  return org ? (orgs?.get(org) ?? shortId(org)) : ''
}
