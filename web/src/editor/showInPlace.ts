// Show another version of the page in the open editor by changing only what differs: down to the words of a paragraph,
// however many places there are. The caret and the selection stay in the text they are in, the page does not jump, Undo
// does not step back over what others wrote, and no update is reported (the text is the server's, nothing was typed).
// The new line or the space just typed, which Markdown does not say, stays while the caret is at it.

import type { Editor } from '@tiptap/core'
import type { Fragment, Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import type { DocJSON } from '@/markdown'

// Comparing every block with every other: beyond this many pairs the whole stretch counts as changed.
const MAX_PAIRS = 1_000_000

type Hunk = { fromA: number; toA: number; fromB: number; toB: number }

// Where the children of two nodes differ, first to last.
function hunks(a: Fragment, b: Fragment): Hunk[] {
  let start = 0
  let endA = a.childCount
  let endB = b.childCount
  while (start < endA && start < endB && a.child(start).eq(b.child(start))) start++
  while (endA > start && endB > start && a.child(endA - 1).eq(b.child(endB - 1))) {
    endA--
    endB--
  }
  const n = endA - start
  const m = endB - start
  if (n === 0 && m === 0) return []
  if (n === 0 || m === 0 || n * m > MAX_PAIRS) return [{ fromA: start, toA: endA, fromB: start, toB: endB }]
  // The longest run of children both have, in order.
  const w = m + 1
  const len = new Uint32Array((n + 1) * w)
  const same = (i: number, j: number) => a.child(start + i).eq(b.child(start + j))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i * w + j] = same(i, j) ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
  const out: Hunk[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && same(i, j)) {
      i++
      j++
      continue
    }
    const at: Hunk = { fromA: start + i, toA: 0, fromB: start + j, toB: 0 }
    while ((i < n || j < m) && !(i < n && j < m && same(i, j)))
      if (j >= m || (i < n && len[(i + 1) * w + j] >= len[i * w + j + 1])) i++
      else j++
    at.toA = start + i
    at.toB = start + j
    out.push(at)
  }
  return out
}

// Makes the content of the node whose content starts at `pos` (in the document as it was) that of `b`.
function change(tr: Transform, a: PMNode, b: PMNode, pos: number) {
  if (a.isTextblock) {
    const from = a.content.findDiffStart(b.content)
    if (from === null) return
    let { a: endA, b: endB } = a.content.findDiffEnd(b.content)!
    // What repeats (a doubled letter) is found from both sides.
    const over = from - Math.min(endA, endB)
    if (over > 0) {
      endA += over
      endB += over
    }
    tr.replace(pos + from, pos + endA, b.slice(from, endB))
    return
  }
  // From the last to the first, so that the places before stay where they are.
  const starts: number[] = [pos]
  a.forEach((child) => starts.push(starts.at(-1)! + child.nodeSize))
  for (const h of hunks(a.content, b.content).reverse()) {
    const pairs = h.toA - h.fromA
    let alike = pairs === h.toB - h.fromB
    for (let i = 0; alike && i < pairs; i++) {
      const x = a.child(h.fromA + i)
      alike = !x.isLeaf && x.sameMarkup(b.child(h.fromB + i))
    }
    if (alike)
      for (let i = pairs - 1; i >= 0; i--)
        change(tr, a.child(h.fromA + i), b.child(h.fromB + i), starts[h.fromA + i] + 1)
    else {
      const nodes: PMNode[] = []
      for (let i = h.fromB; i < h.toB; i++) nodes.push(b.child(i))
      tr.replaceWith(starts[h.fromA], starts[h.toA], nodes)
    }
  }
}

const blank = (n: PMNode): boolean =>
  n.isText ? !n.text!.trim() : !n.isLeaf && n.children.every((child) => blank(child))

// `next` with what the caret is at and Markdown leaves out: the empty paragraph (or list item) it is in at the end, or
// the space before it at the end of a text. (An empty paragraph that others wrote behind is a `<br>` once it is saved.)
// Its place in `next` is found from the document without it.
function withTyping({ doc, selection }: EditorState, next: PMNode): PMNode {
  const $at = selection.$from
  if (!selection.empty || !$at.parent.isTextblock || blank(doc)) return next
  let from = $at.pos
  let to = $at.pos
  let holder = $at.parent
  if (blank(holder)) {
    let depth = $at.depth
    while (depth > 1 && $at.node(depth - 1).childCount === 1) depth--
    from = $at.before(depth)
    to = $at.after(depth)
    holder = $at.node(depth - 1)
  } else {
    if ($at.parentOffset < holder.content.size) return next
    from -= /\s*$/.exec($at.nodeBefore?.text ?? '')![0].length
    if (from === to) return next
  }
  const typed = doc.slice(from, to).content
  const without = new Transform(doc).delete(from, to).doc
  const shown = new Transform(without)
  change(shown, without, next, 0)
  const place = shown.mapping.map(from, -1)
  const $place = next.resolve(place)
  const index = $place.index()
  if ($place.parent.type !== holder.type || !$place.parent.canReplace(index, index, typed)) return next
  if (holder.isTextblock ? $place.parentOffset < $place.parent.content.size : next.nodeAt(place)?.eq(typed.child(0)))
    return next
  return new Transform(next).insert(place, typed).doc
}

// The first block of the page that is in view, and where. Only for an engine that does not hold the page by itself
// when something above changes (WebKit).
function holdPlace(editor: Editor): () => void {
  if (typeof CSS === 'undefined' || !CSS.supports || CSS.supports('overflow-anchor', 'auto')) return () => {}
  let scroller: HTMLElement | null = editor.view.dom.parentElement
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
  if (!scroller) return () => {}
  const box = scroller
  const top = box.getBoundingClientRect().top
  const first = [...editor.view.dom.children].find((el) => el.getBoundingClientRect().bottom > top)
  if (!first) return () => {}
  const was = first.getBoundingClientRect().top
  return () => {
    if (first.isConnected) box.scrollTop += first.getBoundingClientRect().top - was
  }
}

export function showInPlace(editor: Editor, json: DocJSON): void {
  const { state, view } = editor
  let tr: Transaction
  try {
    const next = state.schema.nodeFromJSON(json)
    next.check()
    const to = withTyping(state, next)
    tr = state.tr
    change(tr, state.doc, to, 0)
    if (!tr.doc.eq(to)) throw new Error('not the same document')
  } catch {
    // Not a document this editor can hold as it is: let the editor repair it.
    editor.chain().setMeta('addToHistory', false).setContent(json, { emitUpdate: false }).run()
    return
  }
  if (!tr.docChanged) return
  const settle = holdPlace(editor)
  view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  settle()
}
