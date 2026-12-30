// How what is typed finds an entry. Case, width (full or half) and spaces make no difference. What a title holds comes
// before what only the other words hold, and those before the description; in each the start of a word before the middle.

export interface Findable {
  titles: readonly string[]
  words: readonly string[]
  descriptions: readonly string[]
}

interface Folded {
  text: string
  starts: Set<number>
}

const HAN = /\p{Script=Han}/u
const WORD = /[\p{L}\p{M}\p{N}]/u

export const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

function fold(s: string): Folded {
  let text = ''
  const starts = new Set<number>()
  let before = ' '
  for (const ch of s.normalize('NFKC').toLowerCase()) {
    if (/\s/.test(ch)) {
      before = ' '
      continue
    }
    if (!WORD.test(before) || HAN.test(before) !== HAN.test(ch)) starts.add(text.length)
    text += ch
    before = ch
  }
  return { text, starts }
}

// 0 at the start of a word, 1 inside one, null not there.
function place(f: Folded, q: string): 0 | 1 | null {
  let at = f.text.indexOf(q)
  if (at < 0) return null
  for (; at >= 0; at = f.text.indexOf(q, at + 1)) if (f.starts.has(at)) return 0
  return 1
}

const cache = new Map<string, Folded>()
const folded = (s: string) => {
  let f = cache.get(s)
  if (!f) cache.set(s, (f = fold(s)))
  return f
}

// The lower the better; null when it is not found.
export function rank(entry: Findable, query: string): number | null {
  const q = compact(query)
  if (!q) return null
  const fields = [entry.titles, entry.words, entry.descriptions]
  for (let tier = 0; tier < fields.length; tier++) {
    let best: number | null = null
    for (const s of fields[tier]!) {
      const at = place(folded(s), q)
      if (at !== null && (best === null || at < best)) best = at
    }
    if (best !== null) return tier * 2 + best
  }
  // Several words, each of them somewhere.
  const parts = query.trim().split(/\s+/).map(compact)
  if (parts.length < 2) return null
  const all = fields.flat().map((s) => folded(s).text)
  return parts.every((p) => all.some((s) => s.includes(p))) ? fields.length * 2 : null
}

export function search<E extends Findable>(entries: readonly E[], query: string): E[] {
  return entries
    .map((e, i) => ({ e, i, at: rank(e, query) }))
    .filter((x) => x.at !== null)
    .sort((a, b) => a.at! - b.at! || a.i - b.i)
    .map((x) => x.e)
}
