import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { gapFrom } from '@/components/ui/floatingGap'
import { UrlInput } from './BubbleToolbar'
import { showLinkBox, useLinkKey } from './formatCommands'

// What the box is drawn at: the link's button in whichever bar can be seen, else the button for what the bar has no
// room for. Asked again each time the box is placed, so it follows a button that is made anew.
function buttonFor(editor: Editor): HTMLElement | null {
  const scope = editor.view.dom.closest('[data-editor-shell]') ?? document
  for (const selector of ['[data-tool="link"]', '[data-more]']) {
    for (const el of scope.querySelectorAll<HTMLElement>(selector))
      if (!el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden') return el
  }
  return null
}

// The box for a link's address, asked for by the bars' buttons and by Ctrl+K. No bar owns it: what was typed in it
// stays when a button leaves its bar, or the tools move from the top of the page to the keyboard.
export function LinkBox({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState<{ above: boolean } | null>(null)
  useLinkKey(editor, (toggle) =>
    setOpen((was) => (was && toggle ? null : { above: !!buttonFor(editor)?.closest('[data-editor-bar]') })),
  )
  const up = !!open
  useEffect(() => {
    showLinkBox(editor, up)
    return () => showLinkBox(editor, false)
  }, [editor, up])
  // The box is at a button of a bar that fits itself to its width, and moves between the page's top and the keyboard,
  // without this knowing: while the box is up the button is watched, and a new place asks for the box to be placed again.
  const [, setAt] = useState('')
  useEffect(() => {
    if (!up) return
    let frame = 0
    const look = () => {
      const box = buttonFor(editor)?.getBoundingClientRect()
      if (box) setAt(`${box.x},${box.y},${box.width},${box.height}`)
      frame = requestAnimationFrame(look)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [editor, up])
  const href = useEditorState({
    editor,
    selector: ({ editor: e }) => (e.getAttributes('link').href as string | undefined) ?? '',
  })
  return (
    <Popover
      open={!!open}
      onOpenChange={(next, details) => {
        if (next) return
        // A press on the link's button is its own to answer: it closes the box, and would else open it again.
        const on = details.reason === 'outside-press' && (details.event.target as Element | null)
        if (on && on.closest?.('[data-tool="link"]') && buttonFor(editor)?.contains(on)) return
        setOpen(null)
      }}
    >
      <PopoverContent
        contain={false}
        side={open?.above ? 'top' : 'bottom'}
        align="start"
        sideOffset={({ side }) => gapFrom(buttonFor(editor) ?? null, side)}
        anchor={{
          getBoundingClientRect: () => (buttonFor(editor) ?? editor.view.dom).getBoundingClientRect(),
        }}
        finalFocus={() => editor.view.dom}
        data-editor-bar
        className="w-auto flex-row items-center gap-0.5 rounded-lg p-1"
      >
        <UrlInput key={href} editor={editor} initial={href} autoFocus onDone={() => setOpen(null)} />
      </PopoverContent>
    </Popover>
  )
}
