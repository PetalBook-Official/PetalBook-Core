// A merged document (diffVersions) made easier to read, for a short look at what changed: whole words are marked and not
// single letters of them, what was added or removed is marked by its text and not by its whole block, and a passage that
// moved stands only where it is now. It is for showing alone: `projectDoc` does not read the two sides back from it.

import { DEL, FMT, INS, isDiffMark, setDiff, withMarks, type Node } from './doc'
import { graphemes, wordCuts } from './segment'

type Kind = 'eq' | 'ins' | 'del' | 'fmt'
interface Letter {
  text: string
  node: Node
  kind: Kind
}

// Unchanged text of so few letters between two changes is read as a part of them.
const BETWEEN = 3
// A text longer than this stays as it was compared.
const MOST = 20_000

const kindOf = (n: Node): Kind => {
  const mark = n.marks?.find(isDiffMark)?.type
  return mark === INS ? 'ins' : mark === DEL ? 'del' : mark === FMT ? 'fmt' : 'eq'
}
const marked = (n: Node, kind: 'ins' | 'del'): Node =>
  withMarks(n, [...(n.marks ?? []).filter((m) => !isDiffMark(m)), { type: kind === 'ins' ? INS : DEL }])

function words(content: Node[]): Node[] {
  if (!content.some((n) => ['ins', 'del'].includes(kindOf(n)))) return content
  if (content.reduce((n, x) => n + (x.text?.length ?? 1), 0) > MOST) return content
  const letters: Letter[] = content.flatMap((node) =>
    (node.type === 'text' ? graphemes(node.text ?? '') : ['\ufffc']).map((text) => ({
      text,
      node,
      kind: kindOf(node),
    })),
  )
  // Unchanged letters that are to be shown as changed: only text, and with the formatting it had.
  const taken = new Set<Letter>()
  const changed = (l: Letter) => l.kind === 'ins' || l.kind === 'del' || taken.has(l)
  const take = (some: Letter[]) => {
    const more = some.filter((l) => !changed(l))
    if (more.length === 0 || more.some((l) => l.kind !== 'eq' || l.node.type !== 'text')) return false
    more.forEach((l) => taken.add(l))
    return true
  }
  // The words of each side. A word that changed in part changed as a whole, which may cut a word of the other side.
  const sides = (['ins', 'del'] as const).map((other) => {
    const side = letters.filter((l) => l.kind !== other)
    const cuts = wordCuts(side.map((l) => l.text).join(''))
    const all: Letter[][] = []
    let at = 0
    let i = 0
    for (const cut of cuts) {
      const word: Letter[] = []
      while (i < side.length && at < cut) {
        word.push(side[i])
        at += side[i++].text.length
      }
      if (word.length > 1) all.push(word)
    }
    return all
  })
  for (let again = true; again;) {
    again = false
    for (const side of sides) for (const word of side) if (word.some(changed) && take(word)) again = true
  }
  for (let i = 0; i < letters.length;) {
    if (changed(letters[i])) {
      i++
      continue
    }
    let j = i
    while (j < letters.length && !changed(letters[j])) j++
    if (i > 0 && j < letters.length && j - i <= BETWEEN) take(letters.slice(i, j))
    i = j
  }

  // In each run of changes what was removed comes first.
  const out: Node[] = []
  const put = (node: Node) => {
    const last = out.at(-1)
    if (
      last?.type === 'text' &&
      node.type === 'text' &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    )
      out[out.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') }
    else out.push(node)
  }
  const piece = (l: Letter): Node => (l.node.type === 'text' ? { ...l.node, text: l.text } : l.node)
  for (let i = 0; i < letters.length;) {
    if (!changed(letters[i])) {
      put(piece(letters[i++]))
      continue
    }
    let j = i
    while (j < letters.length && changed(letters[j])) j++
    const run = letters.slice(i, j)
    for (const l of run) if (l.kind !== 'ins') put(marked(piece(l), 'del'))
    for (const l of run) if (l.kind !== 'del') put(marked(piece(l), 'ins'))
    i = j
  }
  return out
}

const TEXT = ['paragraph', 'heading']
const HOLDS = ['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote']

const TABLE = ['table', 'tableRow', 'tableCell', 'tableHeader']

// `under`: what the block it is in is, as a whole.
function quiet(node: Node, under: 'ins' | 'del' | null): Node | null {
  const own = node.attrs?.diff as 'ins' | 'del' | 'fmt' | undefined
  const moved = !!node.attrs?.diffMove
  const kind = own === 'ins' || own === 'del' ? own : under
  if (TEXT.includes(node.type ?? '')) {
    const content = node.content ?? []
    // (An empty one has no text to mark.)
    if (kind && !moved && content.length === 0) return setDiff(node, kind)
    if (moved || !kind) return { ...node, content: words(content) }
    return { ...setDiff(node, null), content: content.map((n) => marked(n, kind)) }
  }
  if (HOLDS.includes(node.type ?? '') && !moved) {
    const content = (node.content ?? []).flatMap((n) => quiet(n, kind) ?? [])
    if (content.length === 0) return null
    return { ...(kind ? setDiff(node, null) : node), content }
  }
  if (TABLE.includes(node.type ?? '')) {
    // A row, a column and a table are marked as they are.
    const content = (node.content ?? []).flatMap((n) => quiet(n, null) ?? [])
    return { ...(kind && !own ? setDiff(node, kind) : node), content }
  }
  return kind && !own ? setDiff(node, kind) : node
}

const ITEMS = ['listItem', 'taskItem']

function withoutOld(node: Node): Node | null {
  if (node.attrs?.diffMove && node.attrs.diff === 'del') return null
  if (!node.content) return node
  const content = node.content.flatMap((n) => withoutOld(n) ?? [])
  if (content.length === node.content.length && content.every((n, i) => n === node.content![i])) return node
  if (content.length === 0) return null
  // (An item starts with a paragraph.)
  if (ITEMS.includes(node.type ?? '') && content[0].type !== 'paragraph') content.unshift({ type: 'paragraph' })
  return { ...node, content }
}

/** A merged document in which what moved stands only where it is now. For showing alone, like `quietDoc`. */
export function withoutOldPlaces(doc: Node): Node {
  return withoutOld(doc) ?? { ...doc, content: [{ type: 'paragraph' }] }
}

export function quietDoc(merged: Node): Node {
  const doc = withoutOldPlaces(merged)
  const content = (doc.content ?? []).flatMap((n) => quiet(n, null) ?? [])
  return { ...doc, content: content.length ? content : [{ type: 'paragraph' }] }
}
