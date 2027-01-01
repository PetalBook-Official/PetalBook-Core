import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Editor } from '@tiptap/core'
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useFinePointer } from '@/hooks/use-fine-pointer'
import { t } from '@/i18n'
import { useMouseOnTouch } from '@/lib/lastPointer'
import { alertKind } from '@/markdown/alerts'
import { COMMANDS, canTurnInto, isCurrent, labelOf, turnInto } from '../slash/commands'
import { openSlashMenu, opensSlashMenu } from '../slash/slashTrigger'
import { shortcutText } from '../shortcuts'
import { toolbarOf } from '../toolbarOf'
import { HandleLayer } from '../HandleLayer'
import { handleOrigin, inThisFrame } from '../handleHost'
import { blocksMoving } from './blockMotion'
import { addBlockAfter, blockAt, blockAtPoint, canMove, selectedBlock, stillThere, type Block } from './blockOps'
import { BLOCK_MIME, actOnBlock, blockHandleOf, endBlockDrag, outlineBlock, startBlockDrag } from './BlockHandle'

// What stands in the left margin of the block under the pointer: a `+` that adds a block below and a grip that opens
// the block's menu and drags the block. Drawn in a layer above the page, not in the document, only for a pointer
// that hovers (on a touch screen, a mouse attached to it); a finger has the bar above the keyboard. The block's menu by
// the keyboard (Mod-/) is there for every pointer: on a touch screen with a keyboard of its own it opens beside the
// block with the cursor.

const WIDTH = 44
const HEIGHT = 24
const TEXT = 'p, h1, h2, h3, h4, h5, h6'

// Counted from the box of the text (`handleOrigin`).
interface Layout {
  top: number
  left: number
  // There is no margin for it: it lies over the start of the text.
  over: boolean
}

// The nearest ancestor that scrolls vertically.
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if (o === 'auto' || o === 'scroll') return p
  }
  return null
}

// The block an element is the drawing of, as the document has it now; null when it is gone.
function blockOfElement(editor: Editor, el: HTMLElement): Block | null {
  if (!el.isConnected || !editor.view.dom.contains(el)) return null
  try {
    return blockAt(editor.state.doc.resolve(editor.view.posAtDOM(el, 0)))
  } catch {
    return null
  }
}

// Where the handle goes for a block: level with its first line, in the margin. Null when that line is out of
// sight (under the toolbar or the edge of the scroll area).
function place(editor: Editor, el: HTMLElement): Layout | null {
  const rect = el.getBoundingClientRect()
  const text = el.matches(TEXT) ? el : el.matches('li, blockquote') ? el.querySelector<HTMLElement>(TEXT) : null
  const line = text?.getBoundingClientRect() ?? rect
  const height = text ? parseFloat(getComputedStyle(text).lineHeight) || line.height : HEIGHT
  const top = line.top + (Math.min(height, line.height || height) - HEIGHT) / 2
  const edge = editor.view.dom.getBoundingClientRect().left
  const clip = scrollerOf(editor.view.dom)?.getBoundingClientRect()
  const bar = toolbarOf(editor)?.getBoundingClientRect().bottom ?? 0
  const clipTop = Math.max(clip?.top ?? 0, bar)
  if (top + HEIGHT < clipTop || top > (clip?.bottom ?? window.innerHeight)) return null
  // A table has handles of its own on its left edge: this one is beside them.
  const table = el.classList.contains('tableWrapper') || el instanceof HTMLTableElement
  const least = (clip?.left ?? 0) + 2
  const left = edge - WIDTH - 2 - (table ? 24 : 0)
  const from = handleOrigin(editor)
  return { top: top - from.top, left: Math.max(least, left) - from.left, over: left < least }
}

export const canTurn = (block: Block) =>
  block.kind === 'item' || block.node.type.name === 'paragraph' || block.node.type.name === 'heading'

// `bar` says the bar above a phone's keyboard is up: on a touch screen the bar itself has the block's actions then.
export function BlockHandleLayer({ editor, bar = false }: { editor: Editor; bar?: boolean }) {
  const fine = useFinePointer()
  const mouse = useMouseOnTouch()
  return <Handles editor={editor} hover={fine || mouse} touch={!fine} keys={fine || !bar} />
}

// `hover`: the handle is drawn beside the block under the pointer, `touch`: which is a mouse on a touch screen. `keys`:
// Mod-/ opens the menu here.
function Handles({ editor, hover, touch, keys }: { editor: Editor; hover: boolean; touch: boolean; keys: boolean }) {
  const hovered = useRef<HTMLElement | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const groupRef = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const dragging = useRef(false)
  // What is drawn: the element of the block the handle is for, and where the handle goes.
  const [shown, setShown] = useState<{ el: HTMLElement; layout: Layout } | null>(null)
  // The block of the open menu, and whether the + was beside the grip: both stay where they are while the menu is open,
  // whatever the pointer does (a finger on the menu takes the mouse away).
  const [menu, setMenu] = useState<{ block: Block; plus: boolean } | null>(null)
  const menuRef = useRef(menu)
  useEffect(() => {
    menuRef.current = menu
  }, [menu])
  const wasOpen = useRef(false)

  const handle = blockHandleOf(editor)
  const asked = useSyncExternalStore(
    (cb) => {
      handle.listeners.add(cb)
      return () => void handle.listeners.delete(cb)
    },
    () => handle.state.menu,
  )

  const again = useRef(() => {})
  const refresh = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      if (!editor.isEditable) return setShown(null)
      let el: HTMLElement | null = null
      if (menuRef.current) {
        const there = stillThere(editor.state.doc, menuRef.current.block)
        const dom = there ? editor.view.nodeDOM(there.pos) : null
        el = dom instanceof HTMLElement ? dom : null
      } else if (hovered.current?.isConnected) el = hovered.current
      const layout = el && blockOfElement(editor, el) ? place(editor, el) : null
      // With no margin beside the text the handle lies over the box of a to-do, which is to be ticked there.
      const covers = touch && !menuRef.current && layout?.over && el?.matches('li[data-checked]')
      const next = el && layout && !covers ? { el, layout } : null
      inThisFrame(() =>
        setShown((prev) =>
          prev?.el === next?.el && prev?.layout.top === next?.layout.top && prev?.layout.left === next?.layout.left
            ? prev
            : next,
        ),
      )
      // It goes along with its block.
      if (blocksMoving()) again.current()
    })
  }, [editor, touch])
  useEffect(() => {
    again.current = refresh
  }, [refresh])

  useEffect(() => {
    const root = editor.view.dom
    const cancelHide = () => clearTimeout(hideTimer.current)
    const scheduleHide = () => {
      cancelHide()
      hideTimer.current = setTimeout(() => {
        if (menuRef.current || dragging.current) return
        hovered.current = null
        refresh()
      }, 300)
    }
    // A pointer that goes straight from the text onto the handle has not left. The browser sends this `mouseleave`
    // after the `mouseout` that React makes its enter from, so the handle's own enter cannot take the timer back.
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget instanceof Node && groupRef.current?.contains(e.relatedTarget)) cancelHide()
      else scheduleHide()
    }
    const onMove = (e: MouseEvent) => {
      if (menuRef.current || dragging.current || !editor.isEditable) return
      cancelHide()
      const hit = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
      if (!hit) return
      const block = blockAtPoint(editor.state.doc, hit)
      const dom = block ? editor.view.nodeDOM(block.pos) : null
      if (dom instanceof HTMLElement && dom !== hovered.current) {
        hovered.current = dom
        refresh()
      }
    }
    if (hover) {
      root.addEventListener('mousemove', onMove)
      root.addEventListener('mouseleave', onLeave)
    } else {
      hovered.current = null
      refresh()
    }
    editor.on('transaction', refresh)
    editor.on('update', refresh)
    window.addEventListener('scroll', refresh, { capture: true, passive: true })
    window.addEventListener('resize', refresh)
    return () => {
      root.removeEventListener('mousemove', onMove)
      root.removeEventListener('mouseleave', onLeave)
      editor.off('transaction', refresh)
      editor.off('update', refresh)
      window.removeEventListener('scroll', refresh, { capture: true })
      window.removeEventListener('resize', refresh)
      cancelHide()
      cancelAnimationFrame(frame.current)
    }
  }, [editor, refresh, hover])

  const open = (block: Block) => {
    setMenu({ block, plus: hover })
    refresh()
  }
  const close = useCallback(() => {
    setMenu(null)
    if (blockHandleOf(editor).state.menu) blockHandleOf(editor).set({ menu: null })
    outlineBlock(editor, false)
    refresh()
  }, [editor, refresh])

  // Mod-/ asks for the menu of the block with the cursor.
  if (asked === 'keyboard' && !menu && keys) {
    const block = selectedBlock(editor.state)
    if (block) setMenu({ block, plus: hover })
  }
  useEffect(() => {
    if (asked === 'keyboard') refresh()
  }, [asked, refresh])

  // The page cannot be written any more: the menu goes.
  useEffect(() => {
    const onUpdate = () => {
      if (!editor.isEditable) close()
    }
    editor.on('transaction', onUpdate)
    return () => void editor.off('transaction', onUpdate)
  }, [editor, close])

  if (!shown || !editor.isEditable) return null
  const { layout } = shown

  // The block the handle is for, as the document has it now.
  const current = (): Block | null => {
    const known = menu?.block
    if (known) return stillThere(editor.state.doc, known)
    return blockOfElement(editor, shown.el)
  }

  const addBelow = () => {
    const block = current()
    if (!block) return
    const empty =
      block.node.textContent === '' &&
      (block.kind === 'item' ? block.node.childCount === 1 : block.node.type.name === 'paragraph')
    if (empty) {
      editor
        .chain()
        .focus()
        .setTextSelection(block.pos + (block.kind === 'item' ? 2 : 1))
        .run()
      openSlashMenu(editor)
      return
    }
    const tr = editor.state.tr
    if (addBlockAfter(tr, block)) {
      editor.view.dispatch(opensSlashMenu(tr, true).scrollIntoView())
      editor.view.focus()
    }
  }

  const act = (action: 'up' | 'down' | 'duplicate' | 'delete') => {
    const block = current()
    if (block) actOnBlock(editor, block, action)
  }

  const block = current()
  const turnable = !block ? [] : canTurn(block) ? turnChoices(editor, block) : quoteChoices(block)

  return (
    <HandleLayer editor={editor} onMouseEnter={() => clearTimeout(hideTimer.current)}>
      <div
        ref={groupRef}
        role="group"
        className="pointer-events-auto absolute flex items-center"
        style={{ left: layout.left, top: layout.top, width: WIDTH, height: HEIGHT }}
        onMouseLeave={() => {
          // Back to the pointer: the handle goes when it has left both the text and this.
          clearTimeout(hideTimer.current)
          hideTimer.current = setTimeout(() => {
            if (menuRef.current || dragging.current) return
            hovered.current = null
            refresh()
          }, 300)
        }}
      >
        {(hover || menu?.plus) && (
          <button
            type="button"
            tabIndex={-1}
            // For a mouse only: the tap area of a touch screen would lie over the grip beside it.
            data-touch-free
            aria-label={t.block.add}
            title={t.block.add}
            onMouseDown={(e) => e.preventDefault()}
            onClick={addBelow}
            className="flex h-6 w-5 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
        )}
        <DropdownMenu
          open={menu !== null}
          onOpenChange={(next, details) => {
            // The menu opens on the click, so that a press that becomes a drag does not open it.
            if (details.reason === 'trigger-press') return
            if (!next) close()
          }}
        >
          <DropdownMenuTrigger
            nativeButton={false}
            render={
              <span
                role="button"
                tabIndex={-1}
                data-touch-free
                draggable={hover}
                // Without a pointer that hovers there is no handle to see: only where the menu opens from.
                aria-hidden={hover ? undefined : true}
                aria-label={t.block.handle}
                aria-keyshortcuts="Control+/"
                title={t.block.handleHint}
                onPointerDown={() => (wasOpen.current = menu !== null)}
                onClick={() => {
                  const b = current()
                  if (wasOpen.current) close()
                  else if (b) open(b)
                }}
                onDragStart={(e) => {
                  const b = current()
                  const el = shown.el
                  if (!b || !el) return e.preventDefault()
                  dragging.current = true
                  e.dataTransfer.effectAllowed = 'move'
                  // Only under a type of its own: as text the title, the source pane or another field would take a
                  // copy of the block, and it would be both there and here.
                  e.dataTransfer.setData(BLOCK_MIME, '1')
                  const box = el.getBoundingClientRect()
                  e.dataTransfer.setDragImage?.(el, 0, Math.min(20, box.height / 2))
                  startBlockDrag(editor, b)
                }}
                onDragEnd={() => {
                  dragging.current = false
                  endBlockDrag(editor)
                  refresh()
                }}
                className={`flex h-6 w-5 cursor-grab items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground ${hover ? '' : 'invisible'}`}
              />
            }
          >
            <GripVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right" className="min-w-48" finalFocus={() => editor.view.dom}>
            {turnable.length > 0 && (
              <>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{t.block.turnInto}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="min-w-44">
                    {turnable.map((c) => (
                      <DropdownMenuItem
                        key={c.id}
                        onClick={() => {
                          const b = current()
                          if (b) turnInto(editor, c, b.pos)
                        }}
                      >
                        {labelOf(c)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={() => act('duplicate')}>
              <Copy />
              {t.block.duplicate}
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!block || !canMove(editor.state.doc, block, -1)} onClick={() => act('up')}>
              <ArrowUp />
              {t.block.moveUp}
              <DropdownMenuShortcut>{shortcutText('Mod-Shift-ArrowUp')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!block || !canMove(editor.state.doc, block, 1)} onClick={() => act('down')}>
              <ArrowDown />
              {t.block.moveDown}
              <DropdownMenuShortcut>{shortcutText('Mod-Shift-ArrowDown')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => act('delete')}>
              <Trash2 />
              {t.block.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </HandleLayer>
  )
}

// A quote as a whole becomes a callout, a callout one of another kind or a quote. (One that begins with a quote is left
// out: the cursor would be put into that.)
function quoteChoices({ node }: Block) {
  if (node.type.name !== 'blockquote' || node.firstChild?.type.name === 'blockquote') return []
  const callout = !!alertKind(node.attrs.alert)
  return COMMANDS.filter((c) => c.id === 'quote' || (callout ? c.group === 'kind' : c.id === 'alert')).filter(
    (c) => !isCurrent(c, node, null),
  )
}

// What the block can be turned into: the items that apply, without the one it already is.
export function turnChoices(editor: Editor, block: Block) {
  const parent = editor.state.doc.resolve(block.pos).parent
  return COMMANDS.filter(
    (c) => c.group === 'turn' && !isCurrent(c, block.node, parent) && canTurnInto(editor, c, block.pos),
  )
}
