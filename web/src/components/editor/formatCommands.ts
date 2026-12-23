import { useEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'

// What the format bar at the top of the page (EditorToolbar) and the bar at the bottom of a phone (KeyboardBar) both do.

// One step further into a list (1), or out of it (-1).
export const canIndent = (editor: Editor, by: 1 | -1): boolean =>
  by > 0
    ? editor.can().sinkListItem('listItem') || editor.can().sinkListItem('taskItem')
    : editor.can().liftListItem('listItem') || editor.can().liftListItem('taskItem')
export function indent(editor: Editor, by: 1 | -1) {
  const item = editor.isActive('taskItem') ? 'taskItem' : 'listItem'
  const chain = editor.chain().focus()
  ;(by > 0 ? chain.sinkListItem(item) : chain.liftListItem(item)).run()
}

// The styles of the selection go; its links stay.
export const clearFormat = (editor: Editor) =>
  void editor.chain().focus().unsetBold().unsetItalic().unsetStrike().unsetCode().run()

// The box for a link's address is one thing of the editor's (LinkBox), which the buttons of both bars and Ctrl/Cmd+K
// (as in Docs and Notion) ask for.
const askers = new WeakMap<Editor, () => void>()
export const askForLink = (editor: Editor) => askers.get(editor)?.()

export function useLinkKey(editor: Editor, open: () => void) {
  const latest = useRef(open)
  useEffect(() => {
    latest.current = open
  })
  useEffect(() => {
    const dom = editor.view.dom
    const ask = () => latest.current()
    askers.set(editor, ask)
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if (
        !editor.can().setLink({ href: 'https://example.com' }) ||
        (editor.state.selection.empty && !editor.isActive('link'))
      )
        return
      e.preventDefault()
      ask()
    }
    dom.addEventListener('keydown', onKey)
    return () => {
      dom.removeEventListener('keydown', onKey)
      if (askers.get(editor) === ask) askers.delete(editor)
    }
  }, [editor])
}
