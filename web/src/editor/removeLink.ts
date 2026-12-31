import type { Editor } from '@tiptap/core'

// Takes the link at the caret off the whole of its text. The selection stays what it was: left on the text, the next
// key would replace it.
export function removeLink(editor: Editor) {
  const { from, to } = editor.state.selection
  editor.chain().focus().extendMarkRange('link').unsetLink().setTextSelection({ from, to }).run()
}
