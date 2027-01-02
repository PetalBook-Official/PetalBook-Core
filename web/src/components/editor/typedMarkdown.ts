// Markdown that is typed out by hand and that no other rule takes: `- [ ] `, `1) `, `[words](address)`, `[^1]`,
// `> [!NOTE] ` and a table's first line. What they become is what the same text is when a page is read. Backspace right
// after gives the typed text back, as for every typing rule. (Bold, italic and the like: markdown/inputRules.ts.)

import { Extension, InputRule, wrappingInputRule, type Editor } from '@tiptap/core'
import { isAllowedUri } from '@tiptap/extension-link'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { alertKind } from '@/markdown/alerts'
import { canInsertFootnote, footnoteIds, putFootnote } from './footnote'
import { inTableCell } from './table/cellText'

const TASK = /^\[([ xX]?)\]\s$/
const ORDERED = /^(\d{1,9})\)\s$/
const ALERT = /^\[!([a-z]+)\]\s$/i
// The address has no blanks, and brackets only in pairs; a title may follow it.
const LINK = /(?<![!\\])\[([^[\]]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:\s+"([^"]*)")?\)$/
// Numbers only: `[^a-z]` is an expression somebody writes about. A note that opens its line is the note itself.
const FOOTNOTE = /(?<=\S.*)(?<!\\)\[\^(\d{1,9})\]$/
const ROW = /^\|(?:[^|\\]*\|){2,}\s*$/

// A range whose text stands one character for one position: no formula, picture or line break in it.
const plain = (state: EditorState, from: number, to: number) => {
  const text = state.doc.textBetween(from, to, '\n', '\ufffc')
  return text.length === to - from && !text.includes('\ufffc')
}

const inCode = (state: EditorState, from: number, to: number) =>
  Boolean(state.schema.marks.code && state.doc.rangeHasMark(from, to, state.schema.marks.code))

// `[ ] ` in an item of a list that has just been begun with `- ` or `1. `: the item becomes a to-do, and the items round it
// stay a list before and after it.
const task = () =>
  new InputRule({
    find: TASK,
    handler: ({ state, range, match }) => {
      const $from = state.doc.resolve(range.from)
      const item = $from.depth > 1 ? $from.node(-1) : null
      if (item?.type.name !== 'listItem' || $from.index(-1) !== 0 || !$from.parent.isTextblock) return null
      const list = $from.node(-2)
      const { taskList, taskItem } = state.schema.nodes
      const at = $from.index(-2)
      const listAt = $from.before(-2)
      const first = $from.parent
      const line = first.copy(first.content.cut(range.to - $from.start()))
      const checked = match[1].toLowerCase() === 'x'
      const ordered = list.type.name === 'orderedList'
      const start = ordered ? Number(list.attrs.start ?? 1) : null
      const todo = taskList.create(
        start === null ? null : { start: start + at },
        taskItem.create({ checked }, item.content.replaceChild(0, line)),
      )
      const part = (from: number, to: number, attrs: PMNode['attrs']) => {
        const items: PMNode[] = []
        list.forEach((n, _, i) => void (i >= from && i < to && items.push(n)))
        return items.length ? [list.type.create(attrs, items)] : []
      }
      const before = part(0, at, list.attrs)
      const after = part(
        at + 1,
        list.childCount,
        start === null ? list.attrs : { ...list.attrs, start: start + at + 1 },
      )
      const { tr } = state
      tr.replaceWith(listAt, listAt + list.nodeSize, [...before, todo, ...after])
      // Into the list, the item and its line.
      const inside = listAt + before.reduce((n, b) => n + b.nodeSize, 0) + 3
      tr.setSelection(TextSelection.create(tr.doc, inside))
    },
  })

const link = () =>
  new InputRule({
    find: LINK,
    handler: ({ state, range, match }) => {
      const [, words, href, title] = match
      const { from } = range
      const type = state.schema.marks.link
      if (!type || !isAllowedUri(href) || !words.trim()) return null
      if (!plain(state, from, range.to) || inCode(state, from, range.to)) return null
      if (state.doc.rangeHasMark(from, range.to, type)) return null
      const label = state.doc.slice(from + 1, from + 1 + words.length).content
      const { tr } = state
      tr.replaceWith(from, range.to, label)
      tr.addMark(from, from + words.length, type.create({ href, ...(title ? { title } : {}) }))
      tr.setSelection(TextSelection.create(tr.doc, from + words.length))
      tr.removeStoredMark(type)
    },
  })

const alert = () =>
  new InputRule({
    find: ALERT,
    handler: ({ state, range, match }) => {
      const $from = state.doc.resolve(range.from)
      if ($from.depth < 2 || $from.node(-1).type.name !== 'blockquote' || $from.index(-1) !== 0) return null
      if (!alertKind(match[1]) || alertKind($from.node(-1).attrs.alert)) return null
      state.tr.delete(range.from, range.to).setNodeAttribute($from.before(-1), 'alert', match[1].toUpperCase())
    },
  })

const footnote = () =>
  new InputRule({
    find: FOOTNOTE,
    handler: ({ state, range, match }) => {
      if (!canInsertFootnote(state) || inCode(state, range.from, range.to)) return null
      putFootnote(state.tr, state.schema, match[1], range, !footnoteIds(state.doc).defs.has(match[1]))
    },
  })

// Enter after `| a | b |` makes the table with these headings, and its first row.
function tableFromLine(editor: Editor): boolean {
  const { state } = editor
  const { $from, empty } = state.selection
  const line = $from.parent
  const { table, tableRow, tableHeader, tableCell } = state.schema.nodes
  if (!empty || line.type.name !== 'paragraph' || $from.parentOffset !== line.content.size || !table) return false
  if (inTableCell($from) || !ROW.test(line.textContent)) return false
  const from = $from.start()
  if (!plain(state, from, $from.end()) || inCode(state, from, $from.end())) return false
  const container = $from.node(-1)
  if (!container.canReplaceWith($from.index(-1), $from.indexAfter(-1), table)) return false
  const text = line.textContent
  const bars = [...text].flatMap((c, i) => (c === '|' ? [i] : []))
  const head = bars.slice(0, -1).map((bar, i) => {
    const raw = text.slice(bar + 1, bars[i + 1])
    const a = bar + 1 + (raw.length - raw.trimStart().length)
    return tableHeader.createAndFill(null, raw.trim() ? inCell(tableHeader, line, a, a + raw.trim().length) : null)!
  })
  const made = table.create(null, [
    tableRow.create(null, head),
    tableRow.create(
      null,
      head.map(() => tableCell.createAndFill()!),
    ),
  ])
  const at = $from.before()
  const tr = state.tr.replaceWith(at, $from.after(), made)
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1 + made.child(0).nodeSize + 2)))
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

// A cell holds its text itself, or in a paragraph.
const inCell = (cell: PMNode['type'], line: PMNode, from: number, to: number) => {
  const words = line.content.cut(from, to)
  return cell.inlineContent ? words : line.type.create(null, words)
}

export const TypedMarkdown = Extension.create({
  name: 'typedMarkdown',
  // Before the lists' own rules and Enter.
  priority: 900,
  addInputRules() {
    const { orderedList } = this.editor.schema.nodes
    return [
      task(),
      alert(),
      link(),
      footnote(),
      wrappingInputRule({
        find: ORDERED,
        type: orderedList,
        getAttributes: (match) => ({ start: Number(match[1]) }),
        joinPredicate: (match, node) => node.childCount + Number(node.attrs.start) === Number(match[1]),
      }),
    ]
  },
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => tableFromLine(editor) }
  },
})
