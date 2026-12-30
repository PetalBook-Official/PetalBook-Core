// Counting what a merged document holds: characters inserted and deleted,
// characters whose formatting changed, and how many separate changes there
// are (a deletion next to the insertion that replaces it is one).

import { DEL, FMT, INS, plainText, type Node } from './doc'
import type { HeaderChange } from './header'
import { graphemeCount } from './segment'

export interface DiffStats {
  inserted: number
  deleted: number
  formatted: number
  // Separate places that changed, in document order.
  changes: number
}

const size = (n: Node) => graphemeCount(plainText(n))

function inlineKind(n: Node): 'ins' | 'del' | 'fmt' | null {
  for (const m of n.marks ?? []) {
    if (m.type === INS) return 'ins'
    if (m.type === DEL) return 'del'
    if (m.type === FMT) return 'fmt'
  }
  return null
}

export function countChanges(doc: Node): DiffStats {
  const s: DiffStats = { inserted: 0, deleted: 0, formatted: 0, changes: 0 }
  const walk = (nodes: readonly Node[]) => {
    let open = false
    for (const n of nodes) {
      // What moved is one change, where it is now, and nothing that was added or removed.
      if (n.attrs?.diffMove && n.attrs.diff === 'del') continue
      const block = n.attrs?.diff as 'ins' | 'del' | 'fmt' | undefined
      const kind = n.type === 'text' || !n.attrs?.diff ? inlineKind(n) : block
      if (kind) {
        const moved = !!n.attrs?.diffMove
        if (!open || moved) s.changes++
        open = !moved
        if (moved) continue
        if (kind === 'ins') s.inserted += size(n)
        else if (kind === 'del') s.deleted += size(n)
        else s.formatted += n.type === 'text' ? size(n) : 0
      } else open = false
      // A wholly inserted or deleted block has nothing marked inside it.
      if (n.content && kind !== 'ins' && kind !== 'del') walk(n.content)
    }
  }
  walk(doc.content ?? [])
  return s
}

// `block`: a whole block that has another format.
export type DiffKind = 'ins' | 'del' | 'fmt' | 'block' | 'move'

/** The kinds of changes that a comparison shows. */
export function kindsOf(doc: Node, header: readonly HeaderChange[] = []): Set<DiffKind> {
  const kinds = new Set<DiffKind>()
  const walk = (n: Node) => {
    const own = n.attrs?.diff as 'ins' | 'del' | 'fmt' | undefined
    if (n.attrs?.diffMove) {
      if (own === 'ins') kinds.add('move')
      return
    }
    if (own) kinds.add(own === 'fmt' ? 'block' : own)
    const inline = inlineKind(n)
    if (inline) kinds.add(inline)
    n.content?.forEach(walk)
  }
  walk(doc)
  for (const h of header) {
    const [added, removed] =
      h.kind === 'text'
        ? [h.parts.some((p) => p.type === 'ins'), h.parts.some((p) => p.type === 'del')]
        : h.kind === 'tags'
          ? [h.added.length > 0, h.removed.length > 0]
          : [h.change !== 'removed', h.change !== 'added']
    if (added) kinds.add('ins')
    if (removed) kinds.add('del')
  }
  return kinds
}
