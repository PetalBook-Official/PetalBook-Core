import { useState } from 'react'
import { PureEditorContent, type Editor } from '@tiptap/react'

// The text of the page being edited. As the page is left, Tiptap's own takes the views out of the text before the editor
// itself goes, and for that the whole text is drawn again: 300 ms of a long page in WebKit, before the page that comes
// can move. The editor goes a moment later (useEditor), and its views with it.
class Text extends PureEditorContent {
  componentWillUnmount() {
    const { editor } = this.props
    const view = editor && !editor.isDestroyed ? editor.view : null
    if (!view) return super.componentWillUnmount()
    const own = Object.getOwnPropertyDescriptor(view, 'setProps')
    view.setProps = () => {}
    try {
      super.componentWillUnmount()
    } finally {
      if (own) Object.defineProperty(view, 'setProps', own)
      else delete (view as Partial<typeof view>).setProps
    }
  }
}

// Made anew with the editor.
export function PageText({ editor, className }: { editor: Editor; className?: string }) {
  const [of, setOf] = useState({ editor, key: 0 })
  if (of.editor !== editor) setOf({ editor, key: of.key + 1 })
  return <Text key={of.key} editor={editor} className={className} />
}
