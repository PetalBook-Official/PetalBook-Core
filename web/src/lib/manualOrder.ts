// A manual order (docs/api.md, "Manual order (5.8)"): a view with the sort `manual` keeps `order`, the ids of the pages
// in the order people dragged them (at most 1000, each once); the listing answers those first, the rest after them by
// date created. Pure, so it is tested without a page.

import type { SavedView } from '../api/types.ts'

export const MANUAL = 'manual'
// The most page ids a view's order holds (the server's limit).
export const MAX_ORDER = 1000

export const isManual = (sort: string): boolean => sort === MANUAL

// The order a view keeps (a view read from an older server, or one written by hand, may have none).
export const orderOf = (v: Pick<SavedView, 'order'> | null | undefined): string[] =>
  Array.isArray(v?.order) ? v.order.filter((x): x is string => typeof x === 'string') : []

// Whether pages can be put in order by hand in a scope that has `count` pages (null: not known yet): more than the
// order holds cannot be, and the web turns dragging off.
export const orderable = (count: number | null): boolean => count === null || count <= MAX_ORDER

// `seq` with the page `id` taken out and put before `before` (at the end when that is null or not there).
export function placeBefore(seq: readonly string[], id: string, before: string | null): string[] {
  const rest = seq.filter((x) => x !== id)
  const at = before === null ? -1 : rest.indexOf(before)
  if (at < 0) return [...rest, id]
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

// `seq` with the page `id` moved `by` places (negative: up); the same list when it cannot move that far.
export function shift(seq: readonly string[], id: string, by: number): string[] {
  const from = seq.indexOf(id)
  const to = from + by
  if (from < 0 || to < 0 || to >= seq.length || by === 0) return [...seq]
  const next = [...seq]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

// The order a view should keep once what is on screen is in the order `seq` (a prefix of the listing, or of a board's
// column): the places the pages of `seq` held in the old order now hold them as `seq` has them, everything else (the
// pages of other columns, pages that are not shown, ids of pages that are gone or moved out of the folder) stays where
// it was, and the pages of `seq` that were not in the order yet follow the rest. Never more than MAX_ORDER: ids that
// are not on screen are dropped from the end first; null when that is not enough.
export function mergeOrder(old: readonly string[], seq: readonly string[]): string[] | null {
  const shown = new Set(seq)
  const out: string[] = []
  let next = 0
  for (const id of old) {
    if (!shown.has(id)) out.push(id)
    else if (next < seq.length) out.push(seq[next++])
  }
  while (next < seq.length) out.push(seq[next++])
  // Each once (what was left of a repeated id in a view written by hand).
  const seen = new Set<string>()
  const once = out.filter((id) => !seen.has(id) && !!seen.add(id))
  for (let i = once.length - 1; i >= 0 && once.length > MAX_ORDER; i--) if (!shown.has(once[i])) once.splice(i, 1)
  return once.length > MAX_ORDER ? null : once
}

// The rows in the order `seq` names them; rows it does not name follow, as they were. Used to show a move at once,
// before the listing is read again.
export function arrangeBy<T extends { id: string }>(rows: readonly T[], seq: readonly string[] | null): T[] {
  if (!seq) return [...rows]
  const by = new Map(rows.map((r) => [r.id, r]))
  const named = seq.flatMap((id) => (by.has(id) ? [by.get(id)!] : []))
  const used = new Set(named.map((r) => r.id))
  return [...named, ...rows.filter((r) => !used.has(r.id))]
}
