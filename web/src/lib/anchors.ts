// The anchors of the headings of a page: what a link's `#` names a heading by. The rules are the server's
// (internal/headings) and are held to the same cases (markdown/headings.test.ts): the heading's text in lower
// case, spaces as `-`, every character other than letters (of any script, with their marks), digits, `-` and `_`
// taken out; a repeated anchor gets `-1`, `-2`… in order, as GitHub makes them.

import type { Node as PMNode } from '@tiptap/pm/model'

const KEPT = /[\p{L}\p{M}\p{Nd}]/u

// Lower case one character at a time with the simple mapping, as the server does: the whole-string form of
// `toLowerCase` reads its context (a final Σ becomes ς) and turns İ into two characters.
function lower(ch: string): string {
  if (ch === 'İ') return 'i'
  const l = ch.toLowerCase()
  return [...l].length === 1 ? l : ch
}

// The anchor a heading text gives before repeats are numbered.
export function slugOf(text: string): string {
  let out = ''
  for (const ch of text) {
    const c = lower(ch)
    if (c === ' ') out += '-'
    else if (c === '-' || c === '_' || KEPT.test(c)) out += c
  }
  return out
}

// Numbers the anchors of one page: the first heading of a text has the plain anchor, the next `-1`, then `-2`.
// An anchor that a number made counts as taken too.
export class AnchorMaker {
  private seen = new Map<string, number>()
  // The anchor of the next heading, '' for a text with nothing to make one of.
  next(text: string): string {
    const base = slugOf(text)
    if (base === '') return ''
    let a = base
    while (this.seen.has(a)) {
      const n = (this.seen.get(base) ?? 0) + 1
      this.seen.set(base, n)
      a = `${base}-${n}`
    }
    this.seen.set(a, 0)
    return a
  }
}

const leafText = (leaf: PMNode): string => {
  if (leaf.type.name === 'hardBreak') return ' '
  if (leaf.type.name !== 'mathInline') return ''
  const fence = leaf.attrs.display ? '$$' : '$'
  return fence + String(leaf.attrs.value) + fence
}

// The most headings of one page that are given an anchor (the server keeps 2000).
export const MAX_HEADINGS = 2000

export interface DocHeading {
  level: number
  text: string
  anchor: string
  // Where the heading node starts in the document.
  pos: number
}

// The headings of an editor document, in order, with their anchors. Only the blocks are walked (a heading
// is never inside a textblock), so it costs what the number of blocks costs, not the length of the text.
export function headingsOfDoc(doc: PMNode): DocHeading[] {
  const out: DocHeading[] = []
  const maker = new AnchorMaker()
  doc.descendants((node, pos) => {
    if (out.length >= MAX_HEADINGS) return false
    if (node.type.name !== 'heading') return node.isTextblock ? false : true
    // A formula counts as the Markdown it is written in, as the server reads the heading.
    const text = node.textBetween(0, node.content.size, '', leafText).trim()
    const anchor = maker.next(text)
    if (anchor) out.push({ level: Number(node.attrs.level) || 1, text, anchor, pos })
    return false
  })
  return out
}

// What an anchor in an address means: percent-encoding undone.
export function anchorOfHash(hash: string): string {
  const h = hash.startsWith('#') ? hash.slice(1) : hash
  try {
    return decodeURIComponent(h)
  } catch {
    return h
  }
}
