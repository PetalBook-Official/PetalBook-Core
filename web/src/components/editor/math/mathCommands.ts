// Making a formula: from the `/` menu, and from typing `$...$` or `$$ ` (input rules).

import { Extension, InputRule, Node, type AnyExtension, type Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { MathBlock, MathInline } from '@/markdown/extensions'
import { closeHistory } from '@tiptap/pm/history'

// Sent to the drawing of a selected formula to open its source (the Enter key).
export const MATH_EDIT_EVENT = 'pb-math-edit'

interface Range {
  from: number
  to: number
}

// Where the cursor is a line of text that is not code: what an inline formula needs.
export function canInsertMathInline(editor: Editor): boolean {
  const { $to } = editor.state.selection
  return (
    $to.parent.inlineContent &&
    !$to.parent.type.spec.code &&
    $to.parent.type.contentMatch.matchType(editor.schema.nodes.mathInline) !== null
  )
}

// The editor has the focus before the change, so that the source field, which takes it when it opens, keeps it.
function focusFirst(editor: Editor) {
  if (!editor.view.hasFocus()) editor.view.focus()
}

// An empty formula at the cursor (or in place of `replace`), selected, which opens for its source.
export function insertMathInline(editor: Editor, replace?: Range): boolean {
  if (!canInsertMathInline(editor)) return false
  focusFirst(editor)
  const { state } = editor
  const tr = state.tr
  if (replace) {
    closeHistory(tr)
    tr.delete(replace.from, replace.to)
  }
  const at = replace ? replace.from : tr.selection.to
  tr.insert(at, editor.schema.nodes.mathInline.create({ value: '', display: false }))
  tr.setSelection(NodeSelection.create(tr.doc, at))
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

// A block formula in place of an empty line, or after the line the cursor is in.
export function insertMathBlock(editor: Editor, replace?: Range): boolean {
  focusFirst(editor)
  const { state } = editor
  const tr = state.tr
  if (replace) {
    closeHistory(tr)
    tr.delete(replace.from, replace.to)
  }
  const $pos = tr.doc.resolve(replace ? replace.from : tr.selection.from)
  const type = editor.schema.nodes.mathBlock
  const node = type.create({ value: '', meta: '' })
  let depth = $pos.depth
  // The block the cursor is in, at the outermost level that can take a formula next to it.
  while (depth > 0 && !$pos.node(depth - 1).canReplaceWith($pos.index(depth - 1), $pos.index(depth - 1), type)) depth--
  if (depth === 0) return false
  const line = $pos.node(depth)
  const container = $pos.node(depth - 1)
  const index = $pos.index(depth - 1)
  let at: number
  if (line.type.name === 'paragraph' && line.childCount === 0 && container.canReplaceWith(index, index + 1, type)) {
    at = $pos.before(depth)
    tr.replaceWith(at, $pos.after(depth), node)
  } else {
    at = $pos.after(depth)
    tr.insert(at, node)
  }
  tr.setSelection(NodeSelection.create(tr.doc, at))
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

// Typing `$x^2$` and then something that is not a digit makes the formula (a digit after the closing dollar
// sign would make it a price: `$5-$6`). The opening dollar sign is not after another or a backslash.
const INLINE_RULE = /(?:^|[^$\\])\$([^\s$](?:[^$]*[^\s$\\])?)\$([^\d$])$/

// Typing `$$` and a space at the start of an empty line makes a block formula.
const BLOCK_RULE = /^\$\$\s$/

function inlineRule(): InputRule {
  return new InputRule({
    find: INLINE_RULE,
    handler: ({ state, range, match }) => {
      const value = match[1]
      const tail = match[2]
      const from = range.from + (match[0].length - (value.length + 2 + tail.length))
      const { schema } = state
      if (schema.marks.code && state.doc.rangeHasMark(from, range.to, schema.marks.code)) return null
      const node = schema.nodes.mathInline.create({ value, display: false })
      const tr = state.tr.replaceWith(from, range.to, [node, schema.text(tail)])
      tr.setSelection(TextSelection.create(tr.doc, from + node.nodeSize + tail.length))
      return undefined
    },
  })
}

function blockRule(): InputRule {
  return new InputRule({
    find: BLOCK_RULE,
    handler: ({ state, range }) => {
      const $from = state.doc.resolve(range.from)
      const type = state.schema.nodes.mathBlock
      if ($from.parent.type.name !== 'paragraph' || $from.parent.content.size !== range.to - range.from) return null
      const index = $from.index($from.depth - 1)
      if (!$from.node($from.depth - 1).canReplaceWith(index, index + 1, type)) return null
      const at = $from.before()
      const tr = state.tr.replaceWith(at, $from.after(), type.create({ value: '', meta: '' }))
      tr.setSelection(NodeSelection.create(tr.doc, at))
      return undefined
    },
  })
}

// Enter on a selected formula opens its source.
function openOnEnter(editor: Editor): boolean {
  const { selection } = editor.state
  if (!(selection instanceof NodeSelection) || !selection.node.type.name.startsWith('math')) return false
  const dom = editor.view.nodeDOM(selection.from)
  if (!(dom instanceof HTMLElement)) return false
  const view = dom.matches('[data-node-view-wrapper]') ? dom : dom.querySelector('[data-node-view-wrapper]')
  if (!view) return false
  view.dispatchEvent(new CustomEvent(MATH_EDIT_EVENT))
  return true
}

// Before the editor's own Enter (a new paragraph), which would otherwise take the key.
const MathKeys = Extension.create({
  name: 'mathKeys',
  priority: 1000,
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => openOnEnter(editor) }
  },
})

const withView = (
  base: Node,
  view: Parameters<typeof ReactNodeViewRenderer>[0],
  rules: () => InputRule[],
): AnyExtension =>
  base.extend({
    addNodeView: () => ReactNodeViewRenderer(view),
    addInputRules: () => rules(),
    addExtensions: () => (base.name === 'mathBlock' ? [MathKeys] : []),
  })

export const mathExtensions = (views: {
  inline: Parameters<typeof ReactNodeViewRenderer>[0]
  block: Parameters<typeof ReactNodeViewRenderer>[0]
}) => ({
  mathInline: withView(MathInline, views.inline, () => [inlineRule()]),
  mathBlock: withView(MathBlock, views.block, () => [blockRule()]),
})
