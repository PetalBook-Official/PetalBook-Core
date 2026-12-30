// The format of a page file (docs/api.md, "Pages of a newer format"): one above PAGE_FORMAT was made by a newer version,
// and is only read here. The server says so by its own knowledge; this app may be older than the server. What counts as a
// number is the engine's rule (engine/page, Meta.Newer).
import type { PageMeta } from '../api/types.ts'

export const PAGE_FORMAT = 1
export const FORMAT_KEY = 'petalbook_format'

export const isNewerFormat = (page: { newerFormat?: boolean; meta?: PageMeta } | null | undefined): boolean =>
  page?.newerFormat === true || formatOf(page?.meta?.[FORMAT_KEY]) > PAGE_FORMAT

function formatOf(v: unknown): number {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v
  return typeof n === 'number' && Math.trunc(n) === n ? n : PAGE_FORMAT
}
