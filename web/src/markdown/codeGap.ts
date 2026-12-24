// A small gap between two pieces of inline code that touch, as `a` in bold beside `b` in italic: each has its own
// ground, and without the gap they look like one that was cut. It is drawn only: nothing is added to the text, so it
// is neither saved nor copied. A selector cannot find them, because it does not see the text that may stand between
// two elements.
//
// The gap stands after the first piece, not before the second, which may start a line of its own.

import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import { Mark as PMMark } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { getChangedRanges } from '@tiptap/core'

export const CODE_GAP = 'pb-code-gap'

// The marks that decide which `code` element a text is in: its own and those drawn around it. (Marks are in the order
// they nest.) Null for text that is not code.
function element(node: PMNode | null): readonly Mark[] | null {
  if (!node?.isText) return null
  const at = node.marks.findIndex((m) => m.type.name === 'code')
  return at < 0 ? null : node.marks.slice(0, at + 1)
}

function gapsIn(block: PMNode, pos: number): Decoration[] {
  const out: Decoration[] = []
  let before: readonly Mark[] | null = null
  let from = 0
  block.forEach((node, offset) => {
    const here = element(node)
    const at = pos + 1 + offset
    if (before && here && !PMMark.sameSet(before, here)) out.push(Decoration.inline(from, at, { class: CODE_GAP }))
    before = here
    from = at
  })
  return out
}

const key = new PluginKey<DecorationSet>('codeGap')

export function codeGapPlugin() {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, { doc }) => {
        const out: Decoration[] = []
        doc.descendants((node, pos) => {
          if (!node.isTextblock) return true
          out.push(...gapsIn(node, pos))
          return false
        })
        return DecorationSet.create(doc, out)
      },
      // Only the paragraphs a change touched are looked at again.
      apply: (tr, set) => {
        if (!tr.docChanged) return set
        const blocks = new Map<number, PMNode>()
        for (const { newRange } of getChangedRanges(tr))
          tr.doc.nodesBetween(newRange.from, newRange.to, (node, pos) => {
            if (!node.isTextblock) return true
            blocks.set(pos, node)
            return false
          })
        let next = set.map(tr.mapping, tr.doc)
        for (const [pos, node] of blocks) {
          next = next.remove(next.find(pos + 1, pos + node.nodeSize - 1)).add(tr.doc, gapsIn(node, pos))
        }
        return next
      },
    },
    props: { decorations: (state) => key.getState(state) },
  })
}
