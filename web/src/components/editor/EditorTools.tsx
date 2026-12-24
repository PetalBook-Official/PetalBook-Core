import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { BlockHandleLayer } from './block/BlockHandleLayer'
import { KeyboardBar } from './KeyboardBar'
import { useCaretInView } from './keyboardShell'
import { LinkBox } from './LinkBox'
import { blockHandleOf } from './block/BlockHandle'
import { SlashMenu } from './slash/SlashMenu'
import type { useFilePickers } from './useFilePickers'

// What a screen reader is told about what a block action did ("Moved up"), in a region that is always there.
function Announcer({ editor }: { editor: Editor }) {
  const storage = blockHandleOf(editor)
  const message = useSyncExternalStore(
    (cb) => {
      storage.listeners.add(cb)
      return () => void storage.listeners.delete(cb)
    },
    () => storage.state.message,
  )
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {message}
    </div>
  )
}

// What the page editor draws over its text besides the pickers and popovers of its own: the `/` menu, the handle
// beside a block and the bar above a phone's keyboard. Mounted only where the
// page can be written. `bar` is where the bar is drawn while it is up (barPlace.ts; the last row of the page's
// shell, keyboardShell.ts), null while it is not: the `/` menu is then drawn in the list above it. `ahead`: it is there but not up yet. `shell` says the
// page is laid out inside what the keyboard leaves, with the bar or without.
export function EditorTools({
  editor,
  bar,
  ahead = false,
  shell,
  pickers,
}: {
  editor: Editor
  bar: HTMLElement | null
  ahead?: boolean
  shell: boolean
  pickers: Pick<ReturnType<typeof useFilePickers>, 'pickImage' | 'pickFile'>
}) {
  useCaretInView(editor, shell)
  const { pickImage, pickFile } = pickers
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const up = !!bar && !ahead
  return (
    <>
      <SlashMenu editor={editor} env={{ pickImage, pickFile }} dock={up ? dock : null} />
      {bar &&
        createPortal(<KeyboardBar editor={editor} pickers={{ pickImage, pickFile }} up={up} onDock={setDock} />, bar)}
      <LinkBox editor={editor} />
      <BlockHandleLayer editor={editor} bar={up} />
      <Announcer editor={editor} />
    </>
  )
}
