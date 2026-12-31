import { useRef, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { handleHost } from './handleHost'
import { useFadesOut } from './pop'

// What the handles beside a block or a table are drawn in: over the page, letting through every press but theirs. They
// fade in and out; from one block to the next they only change their place. It lies in the box of the text and not in the
// window, so that the browser scrolls both as one: handles put in their place by a script come after the text.
export function HandleLayer({
  editor,
  ...props
}: { editor: Editor } & Omit<ComponentProps<'div'>, 'ref' | 'className'>) {
  const ref = useRef<HTMLDivElement>(null)
  useFadesOut(ref, () => editor.view.dom)
  const host = handleHost(editor)
  if (!host) return null
  return createPortal(<div ref={ref} {...props} className="pointer-events-none absolute inset-0 z-10 pb-fade" />, host)
}
