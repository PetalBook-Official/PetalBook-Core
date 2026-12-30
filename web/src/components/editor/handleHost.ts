import { flushSync } from 'react-dom'
import type { Editor } from '@tiptap/core'

// The box around the text of the page, which scrolls with it: what stands beside the text is drawn in it.
export const handleHost = (editor: Editor): HTMLElement | null => editor.view.dom.parentElement?.parentElement ?? null

// Where that box begins in the window. A place counted from it stays the same while the page scrolls.
export function handleOrigin(editor: Editor): { left: number; top: number } {
  const { left, top } = handleHost(editor)?.getBoundingClientRect() ?? { left: 0, top: 0 }
  return { left, top }
}

// In a frame of the browser: what `change` sets is drawn in this frame, and not in the next one, after the text has moved.
export const inThisFrame = (change: () => void) => flushSync(change)
