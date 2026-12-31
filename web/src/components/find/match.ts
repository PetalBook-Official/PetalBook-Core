// How what is typed finds an entry. Case, width (full or half) and spaces make no difference. What a title holds comes
// before what only the other words hold, and those before the description; in each the start of a word before the middle.
// Chinese puts no space between words, so their borders are asked of the platform: letters that stand across one
// (个人|数据 holds 人数) are the last resort.

import { TERMS } from '@/i18n/find/terms'

export interface Findable {
  titles: readonly string[]
  words: readonly string[]
  descriptions: readonly string[]
}

interface Folded {
  text: string
  starts: Set<number>
  // Where the word that holds a place ends, by the place.
  ends: number[]
}

const HAN = /\p{Script=Han}/u
const WORD = /[\p{L}\p{M}\p{N}]/u
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null

export const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

function fold(s: string): Folded {
  let text = ''
  const starts = new Set<number>()
  let before = ' '
  const plain = s.normalize('NFKC').toLowerCase()
  for (const ch of plain) {
    if (/\s/.test(ch)) {
      before = ' '
      continue
    }
    if (!WORD.test(before) || HAN.test(before) !== HAN.test(ch)) starts.add(text.length)
    text += ch
    before = ch
  }
  const ends: number[] = []
  let at = 0
  for (const { segment, isWordLike } of segmenter?.segment(plain) ?? []) {
    const long = compact(segment).length
    if (long && isWordLike) {
      starts.add(at)
      for (let i = at; i < at + long; i++) ends[i] = at + long
    }
    at += long
  }
  return { text, starts, ends }
}

// 0 at the start of a word, 1 inside one, 2 from inside one into the next; null not there.
function place(f: Folded, q: string): 0 | 1 | 2 | null {
  let best: 1 | 2 | null = null
  for (let at = f.text.indexOf(q); at >= 0; at = f.text.indexOf(q, at + 1)) {
    if (f.starts.has(at)) return 0
    const across = f.ends[at] !== undefined && at + q.length > f.ends[at]!
    if (!across) best = 1
    else best ??= 2
  }
  return best
}

const cache = new Map<string, Folded>()
const folded = (s: string) => {
  let f = cache.get(s)
  if (!f) cache.set(s, (f = fold(s)))
  return f
}

// Found only across a border of words: kept where nothing else is found.
const ACROSS = 7

// The lower the better; null when it is not found.
export function rank(entry: Findable, query: string): number | null {
  const q = compact(query)
  if (!q) return null
  const fields = [entry.titles, entry.words, entry.descriptions]
  let across = false
  for (let tier = 0; tier < fields.length; tier++) {
    let best: number | null = null
    for (const s of fields[tier]!) {
      const at = place(folded(s), q)
      if (at === 2) across = true
      else if (at !== null && (best === null || at < best)) best = at
    }
    if (best !== null) return tier * 2 + best
  }
  // Several words, each of them somewhere.
  const parts = query.trim().split(/\s+/).map(compact)
  if (parts.length > 1) {
    const all = fields.flat().map((s) => folded(s).text)
    if (parts.every((p) => all.some((s) => s.includes(p)))) return fields.length * 2
  }
  return across ? ACROSS : null
}

// The other names of a term that is all that was typed, one or several of it.
function named(query: string): string[] {
  const q = compact(query)
  return TERMS.filter((line) => line.some((term) => [compact(term), `${compact(term)}s`].includes(q))).flat()
}

export function search<E extends Findable>(entries: readonly E[], query: string): E[] {
  const asked = [query, ...named(query)]
  const best = (e: E) => asked.reduce((at, q) => Math.min(at, rank(e, q) ?? Infinity), Infinity)
  const found = entries
    .map((e, i) => ({ e, i, at: best(e) }))
    .filter((x) => x.at < Infinity)
    .sort((a, b) => a.at - b.at || a.i - b.i)
  const better = found.filter((x) => x.at < ACROSS)
  return (better.length ? better : found).map((x) => x.e)
}
