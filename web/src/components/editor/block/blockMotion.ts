import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { EASE, flow, motionOk } from '@/lib/motion'

// Blocks that change places by a button or a key go there (docs/design/motion.md): a block that is moved and the one it
// changes with, and what is below one that is added or taken out; in a table, the rows. Typing and Undo do not come
// through here. Only `transform` is moved, by script, so nothing of the document changes.

let running: Animation[] = []
export const blocksMoving = () => running.some((a) => a.playState === 'running')

// How far down a block stands in the text.
function topOf(view: EditorView, pos: number): { el: HTMLElement; top: number } | null {
  const el = view.nodeDOM(pos)
  if (!(el instanceof HTMLElement)) return null
  return { el, top: el.getBoundingClientRect().top - view.dom.getBoundingClientRect().top }
}

/** Does `run`, a change to the block (or the row) at `pos`, and lets what it moved go to its place. */
export function withBlockMotion<T>(editor: Editor, pos: number, run: () => T): T {
  if (!motionOk()) return run()
  const { view } = editor
  // The blocks beside it, at every level it is in. A block that is moved stays the same node, though not the same element.
  const was = new Map<PMNode, number[]>()
  const { doc } = editor.state
  const $pos = doc.resolve(pos)
  for (let depth = 0; depth <= $pos.depth; depth++)
    $pos.node(depth).forEach((node, offset) => {
      const at = topOf(view, $pos.start(depth) + offset)
      if (at) was.set(node, [...(was.get(node) ?? []), at.top])
    })
  running.forEach((a) => a.cancel())
  running = []
  const done = run()
  if (editor.state.doc === doc) return done
  const height = window.innerHeight
  const origin = view.dom.getBoundingClientRect().top
  const seen = (top: number, el: HTMLElement) => top + origin < height && top + origin + el.offsetHeight > 0
  const moves: [HTMLElement, number][] = []
  editor.state.doc.descendants((node, at) => {
    const from = was.get(node)?.shift()
    if (from === undefined) return !node.isTextblock && node.type.name !== 'tableRow'
    const now = topOf(view, at)
    if (now && Math.abs(from - now.top) > 0.5 && (seen(from, now.el) || seen(now.top, now.el)))
      moves.push([now.el, from - now.top])
    return false
  })
  running = moves.map(([el, by]) => flow(el, { transform: `translateY(${by}px)` }, { ease: EASE.move }))
  return done
}
