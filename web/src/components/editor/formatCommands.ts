import { useEffect, useRef, useSyncExternalStore } from 'react'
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
// (as in Docs and Notion) ask for. A button's second ask puts it away; the keys only ever open it.
const askers = new WeakMap<Editor, (toggle: boolean) => void>()
export const askForLink = (editor: Editor) => askers.get(editor)?.(true)

// Whether the box is up, which the buttons that open it say.
const shown = new WeakSet<Editor>()
const watching = new Set<() => void>()
export function showLinkBox(editor: Editor, open: boolean) {
  if (open) shown.add(editor)
  else shown.delete(editor)
  watching.forEach((told) => told())
}
export const useLinkBoxShown = (editor: Editor) =>
  useSyncExternalStore(
    (told) => {
      watching.add(told)
      return () => void watching.delete(told)
    },
    () => shown.has(editor),
  )

export function useLinkKey(editor: Editor, open: (toggle: boolean) => void) {
  const latest = useRef(open)
  useEffect(() => {
    latest.current = open
  })
  useEffect(() => {
    const dom = editor.view.dom
    const ask = (toggle: boolean) => latest.current(toggle)
    askers.set(editor, ask)
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if (
        !editor.can().setLink({ href: 'https://example.com' }) ||
        (editor.state.selection.empty && !editor.isActive('link'))
      )
        return
      e.preventDefault()
      ask(false)
    }
    dom.addEventListener('keydown', onKey)
    return () => {
      dom.removeEventListener('keydown', onKey)
      if (askers.get(editor) === ask) askers.delete(editor)
    }
  }, [editor])
}
