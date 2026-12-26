// The word filter (docs/api.md, "The filter") as the mock plays it: the administrators' words, and what is refused. Its
// own list is two invented words, so that every form can be tried; the matching is a plain search without the server's
// normal form. Accounts mode only, as the server's.

import type { ContentRefused, RefusedField, RefusedPlace } from '../../types.ts'
import { Refusal } from '../kit.ts'
import type { FixtureData, SpaceData, StoredPage } from './model.ts'

export interface WordLists {
  refuse: string[]
  flag: string[]
  allow: string[]
}
export interface FilterStore {
  site: WordLists
  // By organization id; no `allow`.
  tenants: Record<string, WordLists>
}
export const createFilter = (): FilterStore => ({ site: { refuse: [], flag: [], allow: [] }, tenants: {} })

export const SAMPLE_WORDS = ['zzrefuse', '违禁示例']
// How many words the server's own list is said to have.
export const BUILTIN_COUNT = 120

export interface Named {
  field: RefusedField
  value: string
}

const refusing = (d: FixtureData): boolean =>
  d.auth.mode === 'accounts' &&
  !d.auth.local &&
  (d.admin.settings.find((s) => s.key === 'moderation.filter')?.site.value ?? 'refuse') === 'refuse'

// The refused words in the texts: at most five, each once, with the line each was first found in. null for none.
export function refusedIn(
  d: FixtureData,
  tenant: string,
  texts: readonly Named[],
): Pick<ContentRefused, 'field' | 'words' | 'places'> | null {
  if (!refusing(d)) return null
  const list = [...SAMPLE_WORDS, ...d.admin.filter.site.refuse, ...(d.admin.filter.tenants[tenant]?.refuse ?? [])]
  const allowed = new Set(d.admin.filter.site.allow.map((w) => w.toLowerCase()))
  const places: RefusedPlace[] = []
  const found = new Set<string>()
  for (const { field, value } of texts) {
    for (const line of value.split('\n')) {
      const low = line.toLowerCase()
      const hits = list
        .filter((w) => !allowed.has(w.toLowerCase()))
        .map((w) => ({ at: low.indexOf(w.toLowerCase()), length: w.length }))
        .filter((h) => h.at >= 0)
        .sort((a, b) => a.at - b.at)
      for (const h of hits) {
        const word = line.slice(h.at, h.at + h.length)
        if (found.has(word.toLowerCase()) || places.length >= 5) continue
        found.add(word.toLowerCase())
        const from = Math.max(0, h.at - 40)
        const lead = from > 0 ? '…' : ''
        const text = lead + line.slice(from, from + 110) + (from + 110 < line.length ? '…' : '')
        const start = lead.length + h.at - from
        places.push({ field, word, text, start, end: start + word.length })
      }
    }
  }
  return places.length === 0 ? null : { field: places[0].field, words: places.map((p) => p.word), places }
}

const PAGE_REFUSED = (words: string[]) =>
  `This text cannot be made public. It contains: ${words.join(', ')}. Change it and try again.`

// Refuses a public text (`422 content_refused`), with where the words are.
export function refuseText(d: FixtureData, tenant: string, texts: readonly Named[]): void {
  const no = refusedIn(d, tenant, texts)
  if (no) throw new Refusal(422, 'content_refused', PAGE_REFUSED(no.words), { ...no })
}

// Refuses a name: the words, and no places.
export function refuseName(d: FixtureData, tenant: string, field: RefusedField, value: unknown): void {
  if (typeof value !== 'string') return
  const no = refusedIn(d, tenant, [{ field, value: value.trim() }])
  if (no)
    throw new Refusal(422, 'content_refused', 'This name cannot be used. Choose another one.', {
      field,
      words: no.words,
    })
}

// What of a page is read.
export function pageTexts(s: SpaceData, p: StoredPage, slug?: string): Named[] {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const section = s.publishing.section
  return [
    { field: 'title', value: str(p.meta.title) },
    { field: 'slug', value: slug ?? str(p.meta.slug) },
    { field: 'folder', value: section.showFolders ? p.folder : '' },
    ...section.fields.map((name): Named => ({ field: `field:${name}`, value: [p.meta[name]].flat().join(', ') })),
    { field: 'body', value: p.body },
  ]
}
