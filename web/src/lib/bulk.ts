// Changing a field or the tags of several pages at once (docs/api.md, "Changing a field of several pages"): what the
// dialogs offer, and the checks that need no server.

import type { FieldKind, PageType, RefusedPage } from '@/api/types'

// The most tags one request adds, and as many it removes.
export const MAX_BULK_TAGS = 20

// The header fields beside the properties that can be set; id, type and tags have their own ways.
export const HEADER_FIELDS: readonly { key: string; kind: FieldKind }[] = [
  { key: 'title', kind: 'text' },
  { key: 'subtitle', kind: 'text' },
  { key: 'source', kind: 'text' },
  { key: 'created', kind: 'date' },
  { key: 'icon', kind: 'text' },
  { key: 'color', kind: 'text' },
]

export interface FieldChoice {
  key: string
  kind: FieldKind
  options?: string[]
  // One of HEADER_FIELDS, not a property of the type.
  header: boolean
}

// What can be set: the properties of the folder's type, in its order, then the header fields.
export function fieldChoices(type: PageType | undefined): FieldChoice[] {
  const props = (type && !type.error ? type.fields : []).filter((f) => !HEADER_FIELDS.some((h) => h.key === f.key))
  return [
    ...props.map((f) => ({ key: f.key, kind: f.kind, ...(f.options ? { options: f.options } : {}), header: false })),
    ...HEADER_FIELDS.map((h) => ({ ...h, header: true })),
  ]
}

// The pages a 422 names, as the answer carried them; none for any other error.
export function refusedPagesOf(e: unknown): RefusedPage[] {
  const body = (e as { status?: number; body?: unknown } | null)?.body
  if ((e as { status?: number } | null)?.status !== 422 || !body || typeof body !== 'object') return []
  const pages = (body as { pages?: unknown }).pages
  if (!Array.isArray(pages)) return []
  return pages.filter(
    (p): p is RefusedPage =>
      !!p && typeof (p as RefusedPage).id === 'string' && typeof (p as RefusedPage).reason === 'string',
  )
}

// Tags typed in a box: separated by commas (or new lines), trimmed, each once.
export function parseTags(text: string): string[] {
  const out: string[] = []
  for (const part of text.split(/[,，\n]/)) {
    const tag = part.trim()
    if (tag !== '' && !out.includes(tag)) out.push(tag)
  }
  return out
}

export type TagsProblem = { kind: 'none' } | { kind: 'many' } | { kind: 'both'; tag: string }

// What is wrong with a change of tags before it is sent: none at all, too many, or a tag in both lists.
export function tagsProblem(add: string[], remove: string[]): TagsProblem | null {
  if (add.length + remove.length === 0) return { kind: 'none' }
  if (add.length > MAX_BULK_TAGS || remove.length > MAX_BULK_TAGS) return { kind: 'many' }
  const both = add.find((t) => remove.includes(t))
  return both === undefined ? null : { kind: 'both', tag: both }
}
