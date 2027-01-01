// Inserting a footnote: a reference at the cursor and its definition at the end
// of the page, where Markdown keeps them. The cursor moves to the definition to
// write the note, as in Google Docs.

import type { Editor } from '@tiptap/core'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'

// The smallest positive whole number no footnote uses yet. Names that are not
// numbers ("note") are never reused or renumbered.
export function nextFootnoteId(used: Iterable<string>): string {
  const taken = new Set(used)
  let n = 1
  while (taken.has(String(n))) n++
  return String(n)
}

// A reference needs a line of text to sit in, which is not code.
export function canInsertFootnote(state: EditorState): boolean {
  const { $to } = state.selection
  return (
    $to.parent.inlineContent &&
    !$to.parent.type.spec.code &&
    Boolean($to.parent.type.contentMatch.matchType(state.schema.nodes.footnoteRef))
  )
}

// The names of the page's footnotes: all of them, and those that have their note.
export function footnoteIds(doc: PMNode): { all: Set<string>; defs: Set<string> } {
  const all = new Set<string>()
  const defs = new Set<string>()
  doc.descendants((node) => {
    const def = node.type.name === 'footnoteDef'
    if (def || node.type.name === 'footnoteRef') all.add(String(node.attrs.id))
    if (def) defs.add(String(node.attrs.id))
    return true
  })
  return { all, defs }
}

// A reference in place of a range. `write`: with an empty note at the end of the page, and the cursor in it.
export function putFootnote(
  tr: Transaction,
  schema: Schema,
  id: string,
  at: { from: number; to: number },
  write: boolean,
) {
  const { footnoteRef, footnoteDef, paragraph } = schema.nodes
  tr.delete(at.from, at.to).insert(at.from, footnoteRef.create({ id }))
  if (!write) return void tr.setSelection(TextSelection.create(tr.doc, at.from + 1))
  const end = tr.doc.content.size
  tr.insert(end, footnoteDef.create({ id }, paragraph.create()))
  // Inside the definition's paragraph.
  tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView()
}

// With `replace`, in place of that text (what the `/` menu typed), in the same transaction.
export function insertFootnote(editor: Editor, replace?: { from: number; to: number }): boolean {
  const { state } = editor
  if (!canInsertFootnote(state)) return false
  const ids = footnoteIds(state.doc)
  const tr = state.tr
  if (replace) closeHistory(tr)
  const { to } = state.selection
  putFootnote(tr, state.schema, nextFootnoteId(ids.all), replace ?? { from: to, to }, true)
  editor.view.dispatch(tr)
  editor.view.focus()
  return true
}
