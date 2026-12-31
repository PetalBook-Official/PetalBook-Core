import type { PageMeta } from '@/api/types'

// Apart from cover.ts, which brings the editor's code with it: a page that has no editor yet asks for it too.

// The cover a header names, or '' for none. Anything but a string is no cover.
export function coverOf(meta: PageMeta | undefined): string {
  const v = meta?.cover
  return typeof v === 'string' ? v.trim() : ''
}
