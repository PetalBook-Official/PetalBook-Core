import { useRef, type ComponentProps } from 'react'
import type { Editor } from '@tiptap/core'
import { useFadesOut } from './pop'

// What the handles beside a block or a table are drawn in: over the page, letting through every press but theirs. They
// fade in and out; from one block to the next they only change their place.
export function HandleLayer({
  editor,
  ...props
}: { editor: Editor } & Omit<ComponentProps<'div'>, 'ref' | 'className'>) {
  const ref = useRef<HTMLDivElement>(null)
  useFadesOut(ref, () => editor.view.dom)
  return <div ref={ref} {...props} className="pointer-events-none fixed inset-0 z-10 pb-fade" />
}
