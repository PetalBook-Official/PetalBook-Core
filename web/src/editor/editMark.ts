// Which edits a text contains, so that of two copies of a page it can be proved that one came after the other.
//
// Every open editor has a random id and counts the changes of its text. A mark lists the editors whose text went into
// a text, each with the count it had then: the editor that wrote it first, then those it was opened from. The browser's
// copy carries one, and so does every store (`mark` of `PUT …/draft`), which the server gives back at the end of the
// draft's version, after a dot (docs/api.md, "Drafts").
//
// If the server's text contains the editor of a copy with the same count or a higher one, it was read from that very
// editor at the same moment or later, or continues such a text: it is the newer one, and what it lacks was deleted on
// purpose. Nothing else proves that. Clocks differ between machines; a text that begins with the other may be the one
// from before a deletion; and that one draft replaced another says nothing of words that never left the browser.

export interface Edits {
  id: string
  n: number
}
export type Mark = Edits[]

// Each entry is at most 20 characters (an id of 8, a count of 11 in base 36), so a mark is well within the 200 the
// server takes. An editor that is dropped only loses its proof: the person is asked.
const CAP = 8

export const newEditorId = (): string =>
  Array.from({ length: 8 }, () => Math.floor(Math.random() * 36).toString(36)).join('')

export const formatMark = (mark: Mark): string => mark.map((e) => `${e.id}-${e.n.toString(36)}`).join('_')

// A mark that does not read is no mark.
export function parseMark(text: string | undefined): Mark {
  if (typeof text !== 'string' || !/^[a-z0-9]+-[a-z0-9]{1,11}(_[a-z0-9]+-[a-z0-9]{1,11})*$/.test(text)) return []
  return text.split('_').map((entry) => {
    const [id, n] = entry.split('-')
    return { id, n: parseInt(n, 36) }
  })
}

export function markOfVersion(version: string | undefined): Mark {
  const dot = version?.indexOf('.') ?? -1
  return dot < 0 ? [] : parseMark(version!.slice(dot + 1))
}

// Whether a text marked `newer` contains all of the one marked `copy`, whose own editor is the first.
export const contains = (newer: Mark, copy: Mark): boolean =>
  copy.length > 0 && newer.some((e) => e.id === copy[0].id && e.n >= copy[0].n)

export function mergeMarks(...marks: Mark[]): Mark {
  const latest = new Map<string, number>()
  // The first of each, then the second of each: with too many it is the oldest that go, of whichever text.
  for (let i = 0; marks.some((m) => i < m.length); i++)
    for (const m of marks) if (i < m.length) latest.set(m[i].id, Math.max(latest.get(m[i].id) ?? 0, m[i].n))
  return [...latest].slice(0, CAP).map(([id, n]) => ({ id, n }))
}
