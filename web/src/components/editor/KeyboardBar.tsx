import { Component, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { useEditorState } from '@tiptap/react'
import { Copy, MoreHorizontal, Plus, Trash2, X } from 'lucide-react'
import { scrollFadeClass, useScrollFade } from '@/components/ui/scroll-fade'
import { useFinePointer } from '@/hooks/use-fine-pointer'
import { keyboardSeen, useKeyboardOpen } from '@/hooks/use-visual-viewport'
import { exits, hideSecrets, makeGhost } from '@/components/ui/exitGhost'
import { useSheetHeight } from '@/components/ui/sheetHeight'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { midway, movesOf } from '@/lib/rise'
import { typedIn } from '@/lib/typedIn'
import { useLayer } from '@/lib/layers'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { keepFocus, keepTextFocus } from './keepFocus'
import { revealCaret } from './keyboardShell'
import { GROUPS, SWIPED, useEditTools, wordOf, type ToolId } from './editTools'
import { HeadingMenu } from './EditorToolbar'
import { BarButton, ToolButton, ToolRow, touchPlace, useToolFit } from './ToolRow'
import { onToolbarKeyDown, useRovingToolbar } from './toolbarRoving'
import { useTableTiles, type Tile } from './table/tableTiles'
import { BLOCK_ACTION_META, actOnBlock, blockHandleOf, outlineBlock, type BlockAction } from './block/BlockHandle'
import { canTurn, turnChoices } from './block/BlockHandleLayer'
import { selectedBlock, type Block } from './block/blockOps'
import {
  COMMANDS,
  canRun,
  isAlertHere,
  isInAlert,
  labelOf,
  turnInto,
  type CommandId,
  type SlashCommand,
} from './slash/commands'
import { COMMAND_ICONS } from './slash/SlashMenu'
import { useSwipeHint } from './swipeHint'
import { openSlashMenu, slashOf } from './slash/slashTrigger'

// In a window that is narrow or low the tools sit above the on-screen keyboard, in reach of a thumb (barPlace.ts), and
// there are no others: every tool of the format bar at the top of the page (EditorToolbar) is in this bar or in one of
// its sheets. A narrow touch window has no format bar at the top at all, and with a keyboard of its own has this one at
// the bottom of the page. The bar is the last row of the page's shell, which is laid out inside what the keyboard leaves
// in view (keyboardShell.ts): it is in the normal flow, and nothing places it by script.
//
// A bar narrower than SWIPE_MAX is one row that is swiped sideways, the everyday tools first; a wider one has the tools
// in the order of the format bar, and what does not fit it is in the sheet of its "…". What does not fit a row comes up from the bottom as a sheet over the
// page, in the bar's own color so that it reads as the bar grown taller: what can be inserted (+, or a typed `/`), and the actions of the block with the cursor ("…", at the end of
// the bar; the block is outlined while it lasts). A sheet is drawn over the bar and never takes the focus: the
// keyboard stays up under it, so typing goes on filtering what + lists, and nothing jumps when it closes.

// A bar narrower than this is swiped. Under it even the everyday tools would leave the row: "+", undo, redo, the text
// style, bold and italic with the end of the bar take about 452 px.
const SWIPE_MAX = 480
const GROUPS_WITHOUT_PAGES = GROUPS.map((ids) => ids.filter((id) => id !== 'page'))

type Pickers = Parameters<typeof useEditTools>[1]['pickers']

// A sheet goes down as it came up. What was in it is gone the moment it closes (the `/` menu takes its list away,
// the block's actions end), so what goes down is a picture of it: a copy of the sheet as it stood just before the
// change, put in its place, slid away and removed. Nothing in the copy can be pressed or is read out.
class SheetExit extends Component<{ open: boolean; sheet: () => HTMLElement | null; children: ReactNode }> {
  moves: (ghost: HTMLElement) => void = () => {}
  getSnapshotBeforeUpdate(prev: { open: boolean }): HTMLElement | null {
    const el = this.props.sheet()
    if (!prev.open || this.props.open || !el?.parentElement) return null
    const ghost = el.cloneNode(true) as HTMLElement
    hideSecrets(ghost)
    // It may still be on its way up.
    Object.assign(ghost.style, midway(el))
    this.moves = movesOf(el)
    const from = el.querySelectorAll<HTMLElement>(SHEET_SCROLLERS)
    ghost.querySelectorAll<HTMLElement>(SHEET_SCROLLERS).forEach((g, i) => {
      g.dataset.scrollTop = String(from[i]?.scrollTop ?? 0)
    })
    return ghost
  }
  componentDidUpdate(_: unknown, __: unknown, ghost: HTMLElement | null) {
    const parent = this.props.sheet()?.parentElement
    if (!ghost || !parent) return
    ghost.removeAttribute('data-keyboard-list')
    ghost.setAttribute('data-keyboard-ghost', '')
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    for (const el of [ghost, ...ghost.querySelectorAll('[id]')]) el.removeAttribute('id')
    ghost.classList.remove('hidden')
    ghost.classList.add('pointer-events-none')
    parent.appendChild(ghost)
    this.moves(ghost)
    // One frame where it was, and from there down (sheets.css).
    void ghost.offsetWidth
    Object.assign(ghost.style, { translate: '', opacity: '' })
    ghost.setAttribute('data-ending-style', '')
    // Let go of by a finger that had moved it: from where it was.
    exits.get(this.props.sheet()!)?.(ghost)
    ghost.querySelectorAll<HTMLElement>('[data-scroll-top]').forEach((g) => (g.scrollTop = Number(g.dataset.scrollTop)))
    const done = () => ghost.remove()
    ghost.addEventListener('transitionend', (e) => e.target === ghost && done())
    // (Where nothing moves, or its end is never told.)
    setTimeout(done, 400)
  }
  render() {
    return this.props.children
  }
}

// What scrolls inside a sheet.
const SHEET_SCROLLERS = '[role="listbox"], [data-sheet-scroll]'

// While a sheet is up, a finger dragged on it or on the page behind it moves nothing but the sheet's own list,
// when that has more than fits. Left alone, the drag goes on to the document, which the phone pans under the
// keyboard and the shell puts back, again and again: the whole page twitches.
function useSheetTouch(root: React.RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    const el = root.current
    if (!open || !el) return
    const onMove = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null
      // (The bar itself is swiped sideways.)
      if (target?.closest('[role="toolbar"]')) return
      const scroller = target?.closest<HTMLElement>(SHEET_SCROLLERS)
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) return
      if (e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchmove', onMove, { passive: false })
    return () => el.removeEventListener('touchmove', onMove)
  }, [root, open])
}

// In landscape a phone's camera and round corners take a strip at its sides: what can be pressed keeps out of it. Only
// as much as the shell reaches into it (beside a sidebar, or in a panel, it may not).
const sideInsets =
  'pl-[max(0px,calc(max(var(--safe-left),var(--corner))-var(--kb-left,0px)))] pr-[max(0px,calc(max(var(--safe-right),var(--corner))-100vw+var(--kb-left,0px)+var(--kb-width,100vw)))]'

// The capsule is nearly as wide as the keyboard under it, 8 px from the sides, and out of the round corners.
const barInsets =
  'pl-[max(0.5rem,calc(max(var(--safe-left),var(--corner))-var(--kb-left,0px)))] pr-[max(0.5rem,calc(max(var(--safe-right),var(--corner))-100vw+var(--kb-left,0px)+var(--kb-width,100vw)))]'

// A keyboard with an arrow down: a bare arrow is what the system's keyboards have for "more", right below.
function KeyboardDown() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="2" y="2.5" width="20" height="13" rx="2" />
      <path d="M6 6.5h.01M10 6.5h.01M14 6.5h.01M18 6.5h.01M8 11.5h8M9 19.5l3 2.5 3-2.5" />
    </svg>
  )
}

// With a keyboard on the screen the bar comes and goes with that. Without one it comes up from the bottom by itself, and a
// picture of it goes back down. So it does over the keyboard where that stays for another field of the page, the title:
// down behind it. (Where the keyboard has gone, the bar went with it.)
const otherField = () => typedIn() && !!document.activeElement?.matches('input, textarea') && keyboardSeen()
function useBarMotion(row: React.RefObject<HTMLElement | null>, up: boolean) {
  const keyboard = useKeyboardOpen()
  const latest = useRef(keyboard)
  useLayoutEffect(() => {
    latest.current = keyboard
  }, [keyboard])
  useLayoutEffect(() => {
    const el = row.current
    const moves = () => !latest.current && motionOk()
    if (!el || !up) return
    if (moves()) flow(el, { translate: '0 100%' }, { ms: MS.rise, ease: EASE.move })
    return () => {
      const { top, left, width, height } = el.getBoundingClientRect()
      if (!(moves() || (otherField() && motionOk())) || height === 0) return
      const ghost = makeGhost(el)
      Object.assign(ghost.style, {
        position: 'fixed',
        top: `${top}px`,
        left: `${left}px`,
        width: `${width}px`,
        zIndex: 40,
      })
      document.body.append(ghost)
      const down = [{ translate: '0 0' }, { translate: '0 100%' }]
      flow(ghost, down, { ms: MS.sink, ease: EASE.move, keep: true }).onfinish = () => ghost.remove()
    }
  }, [row, up])
}

export function KeyboardBar({
  editor,
  pickers,
  up = true,
  onDock,
}: {
  editor: Editor
  pickers: Pickers
  // Not yet: it is made ahead, out of sight (useBarAhead), and nothing of it is open.
  up?: boolean
  onDock: (el: HTMLElement | null) => void
}) {
  const fine = useFinePointer()
  const slash = slashOf(editor)
  const slashOpen = useSyncExternalStore(
    (cb) => {
      slash.listeners.add(cb)
      return () => void slash.listeners.delete(cb)
    },
    () => up && slash.trigger !== null,
  )
  const handle = blockHandleOf(editor)
  const asked = useSyncExternalStore(
    (cb) => {
      handle.listeners.add(cb)
      return () => void handle.listeners.delete(cb)
    },
    () => handle.state.menu,
  )
  // (A hardware keyboard's Ctrl+/ on a touch device asks for it too; a mouse has the menu beside the block.)
  const blockOpen = up && (asked === 'bar' || (asked === 'keyboard' && !fine))
  const sheetOpen = slashOpen || blockOpen
  // A sheet covers the end of the page: the line with the cursor is brought above it.
  useEffect(() => {
    if (up) revealCaret(editor)
  }, [editor, sheetOpen, up])
  const root = useRef<HTMLDivElement>(null)
  // The row's own width says whether it is swiped or holds what fits (a panel may be narrower than the window).
  const [row, measure, fit] = useToolFit('pageLinkPicker' in editor.storage ? GROUPS : GROUPS_WITHOUT_PAGES, {
    from: SWIPE_MAX,
  })
  useBarMotion(row, up)
  const gone = fit.roomy ? fit.groups.flat().filter((id) => !fit.shown(id)) : []
  const sheet = useRef<HTMLDivElement>(null)
  useSheetTouch(root, sheetOpen)

  const closeBlock = () => handle.set({ menu: null })
  // The phone's back closes the block's sheet. Not the `/` menu's: it comes and goes with what is typed.
  const parts = useLayer(blockOpen, closeBlock)
  const height = useSheetHeight()
  const sheetRef = useCallback(
    (el: HTMLDivElement | null) => {
      sheet.current = el
      height(el)
      parts.take('popup', el)
    },
    [parts, height],
  )
  const closeSheet = () => {
    if (slashOpen) slash.dismiss()
    if (blockOpen) closeBlock()
  }

  // The block the actions are about is outlined; the sheet goes with the bar (the keyboard closing, the page left).
  useEffect(() => {
    outlineBlock(editor, blockOpen)
    return () => outlineBlock(editor, false)
  }, [editor, blockOpen])
  useEffect(
    () => () => {
      if (blockHandleOf(editor).state.menu) blockHandleOf(editor).set({ menu: null })
    },
    [editor],
  )
  // It also closes when the cursor leaves the block (Enter that starts a new block, `/` typed), and on Escape.
  useEffect(() => {
    if (!blockOpen) return
    let at = selectedBlock(editor.state)?.pos ?? null
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      const now = selectedBlock(editor.state)?.pos ?? null
      if (transaction.getMeta(BLOCK_ACTION_META)) at = now
      else if (at !== null) at = transaction.mapping.map(at, 1)
      // (With no block, in a footnote, the sheet has tiles all the same: it stays until there is one.)
      if (now !== at) blockHandleOf(editor).set({ menu: null })
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      blockHandleOf(editor).set({ menu: null })
    }
    const dom = editor.view.dom
    editor.on('transaction', onTransaction)
    dom.addEventListener('keydown', onKey, true)
    return () => {
      editor.off('transaction', onTransaction)
      dom.removeEventListener('keydown', onKey, true)
    }
  }, [editor, blockOpen])
  useEffect(() => {
    if (slashOpen && blockHandleOf(editor).state.menu) blockHandleOf(editor).set({ menu: null })
  }, [editor, slashOpen])

  return (
    <div
      ref={root}
      data-editor-bar
      className="relative flex flex-col"
      onMouseDown={keepTextFocus}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && blockOpen) {
          e.preventDefault()
          closeBlock()
        }
      }}
    >
      {/* A tap on the page behind a sheet closes it (without taking the focus from the text). The page is not
          dimmed: the browser's own row above the keyboard (iOS) cannot be, and would stand out bright under it. */}
      {sheetOpen && (
        <div
          data-keyboard-scrim
          aria-hidden
          className="fixed inset-0 z-40 touch-none"
          {...keepFocus(editor)}
          onClick={closeSheet}
        />
      )}
      {/* The sheet: over the bar, from the bottom of what is in view, as tall as what is in it and never taller
          than what the keyboard leaves (less a strip of the page, so it is plain there is a page behind). */}
      <SheetExit open={sheetOpen} sheet={() => sheet.current}>
        <div
          ref={sheetRef}
          data-keyboard-list
          data-back-way="down"
          className={cn(
            'pb-rise absolute inset-x-0 bottom-0 z-50 flex max-h-[calc(var(--vvh,100dvh)-max(3.5rem,var(--safe-top)+0.5rem))] flex-col overflow-hidden rounded-t-2xl border-t bg-background pb-(--view-under) text-foreground shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.12)]',
            sideInsets,
            // (It comes up each time it is displayed.)
            !sheetOpen && 'hidden',
          )}
        >
          <div className="flex shrink-0 items-center gap-2 pr-1.5 pl-(--press-side)">
            <div className="min-w-0 flex-1 truncate text-sm font-medium">
              {blockOpen ? t.keyboardBar.panel : t.slash.label}
            </div>
            <BarButton editor={editor} label={t.keyboardBar.back} onClick={closeSheet}>
              <X />
            </BarButton>
          </div>
          {/* The `/` menu draws what can be inserted here. */}
          <div ref={onDock} className={cn('flex min-h-0 flex-col', !slashOpen && 'hidden')} />
          {blockOpen && <BlockSheet editor={editor} pickers={pickers} gone={gone} onDone={closeBlock} />}
        </div>
      </SheetExit>
      <div
        ref={row}
        role="toolbar"
        aria-label={t.keyboardBar.label}
        onKeyDown={onToolbarKeyDown}
        className={cn(
          'bar-foot relative flex h-[calc(3.5rem+var(--view-under))] touch-pan-x pointer-coarse:h-[calc(3.75rem+var(--view-under))] items-center bg-background pb-(--view-under)',
          barInsets,
        )}
      >
        <MainRow
          editor={editor}
          pickers={pickers}
          row={row}
          measure={measure}
          fit={fit}
          gone={gone}
          blockOpen={blockOpen}
          up={up}
          onInsert={() => {
            closeBlock()
            openSlashMenu(editor)
          }}
          onBlock={() => {
            if (slashOpen) slash.dismiss()
            handle.set({ menu: 'bar' })
          }}
        />
      </div>
    </div>
  )
}

// One capsule (bars.css): the tools, and at its end what is always in reach. It is 48 px high, a little more than those
// at the top: it lies right over the keys of the keyboard, and has their weight.
const CAPSULE =
  'bar-group flex min-w-0 flex-1 items-center gap-0 overflow-hidden px-0 [--bar-button:3rem] [--sep:transparent]'

type Fit = ReturnType<typeof useToolFit>

function MainRow({
  editor,
  pickers,
  row,
  measure,
  fit,
  gone,
  blockOpen,
  up,
  onInsert,
  onBlock,
}: {
  editor: Editor
  pickers: Pickers
  row: Fit[0]
  measure: Fit[1]
  fit: Fit[2]
  gone: ToolId[]
  blockOpen: boolean
  up: boolean
  onInsert: () => void
  onBlock: () => void
}) {
  useRovingToolbar(row)
  const tools = useEditTools(editor, { seen: (id) => fit.roomy && fit.shown(id), pickers })
  const s = tools.state
  // The one that leads to everything else: it stands out from the tools beside it, with clear room around it in the
  // capsule (7 px on every side).
  const plus = (
    <span
      data-plus
      className="relative -left-0.5 flex size-8.5 items-center justify-center rounded-full bg-primary text-primary-foreground"
    >
      <Plus />
    </span>
  )
  const items = { ...tools.items, plus: { ...tools.items.plus, icon: plus, run: onInsert } }
  // In a table the table tool is the sheet, which has the table's tiles.
  if (s.table)
    items.table = { ...items.table, label: t.toolbar.table, active: true, disabled: s.codeBlock, run: onBlock }
  const hasTiles = sheetTools(gone, s.table).length > 0
  // Always in reach, at the end: more for this block, and the keyboard away.
  const end = (narrow: boolean) => (
    <div className="flex shrink-0 items-center">
      <BarButton
        editor={editor}
        label={t.keyboardBar.block}
        expanded={blockOpen}
        data-more
        disabled={!s.hasBlock && !hasTiles}
        className={cn(narrow && 'w-10', touchPlace)}
        onClick={onBlock}
      >
        <MoreHorizontal />
      </BarButton>
      <BarButton
        editor={editor}
        label={t.keyboardBar.done}
        data-keyboard-down
        className={cn(narrow && 'w-10', touchPlace)}
        onClick={() => editor.commands.blur()}
      >
        <KeyboardDown />
      </BarButton>
    </div>
  )
  if (!fit.roomy)
    return (
      <div className={CAPSULE}>
        {/* It stays where it is as the row is swiped, and so does the end. */}
        <ToolButton editor={editor} item={items.plus} keyboard="swiped" />
        <SwipedRow up={up}>
          {SWIPED.filter((id) => id !== 'plus').map((id) => (
            <ToolButton key={id} editor={editor} item={items[id]} keyboard="swiped" />
          ))}
        </SwipedRow>
        {end(false)}
      </div>
    )
  const draw = (id: ToolId, { word, measure: measuring }: { word: boolean; measure: boolean }) => {
    if (id !== 'style')
      return <ToolButton editor={editor} item={items[id]} keyboard="fitted" word={word ? wordOf(id) : undefined} />
    return measuring ? (
      <span data-tool="style" className="inline-block h-11 w-[6.5rem] shrink-0" />
    ) : (
      <HeadingMenu
        editor={editor}
        level={s.level}
        disabled={s.table || s.codeBlock}
        held
        className="h-11 pointer-coarse:h-(--bar-tool)"
      />
    )
  }
  return (
    <div className={CAPSULE}>
      <ToolRow fit={fit} measure={measure} draw={draw} end={end(true)} className="gap-0" />
      {end(true)}
    </div>
  )
}

// The row that is swiped sideways. Moving the block is in it, not in the sheet: it is pressed again and again, with the
// block in sight.
function SwipedRow({ up, children }: { up: boolean; children: ReactNode }) {
  const fade = useRef<HTMLDivElement>(null)
  useScrollFade(fade)
  // That the row goes on past the edge has to show (swipeHint.ts).
  useSwipeHint(fade, up)
  return (
    <div ref={fade} className={`${scrollFadeClass} flex min-w-0 flex-1 items-center gap-0 pr-1`}>
      {children}
    </div>
  )
}

// What a list, a quote or a code block is while the cursor is in one: on, and pressed again it is gone, as in the format bar.
const NODES: Partial<Record<CommandId, string>> = {
  bullet: 'bulletList',
  ordered: 'orderedList',
  task: 'taskList',
  quote: 'blockquote',
  code: 'codeBlock',
}
const isOn = (e: Editor, c: SlashCommand) =>
  isAlertHere(e, c) || (NODES[c.id] !== undefined && e.isActive(NODES[c.id]!, c.id === 'quote' ? { alert: null } : {}))
// Text over more than one block is turned as a whole; else the block with the cursor is.
const spansBlocks = (e: Editor) => {
  const { $from, $to, empty } = e.state.selection
  return !empty && !$from.sameParent($to)
}
const turnsBlock = (e: Editor, block: Block | null): block is Block =>
  block !== null && canTurn(block) && !spansBlocks(e)

function turnTiles(e: Editor): SlashCommand[] {
  // Code is code or plain text, and nothing else.
  if (e.isActive('codeBlock')) return COMMANDS.filter((c) => c.id === 'code')
  const block = selectedBlock(e.state)
  const choices = turnsBlock(e, block)
    ? turnChoices(e, block)
    : COMMANDS.filter((c) => c.group === 'turn' && canRun(e, c))
  return COMMANDS.filter(
    (c) => choices.includes(c) || (c.group === 'turn' && isOn(e, c)) || (c.group === 'kind' && isInAlert(e)),
  )
}

function turn(editor: Editor, c: SlashCommand) {
  const block = selectedBlock(editor.state)
  if (!isOn(editor, c) && turnsBlock(editor, block)) turnInto(editor, c, block.pos)
  else c.chain!(editor.chain().focus()).run()
}

const pressed = 'transition-[background-color,scale] duration-fast active:scale-[0.97] active:bg-accent'

function Tiles({ editor, label, tiles, onDone }: { editor: Editor; label: string; tiles: Tile[]; onDone: () => void }) {
  if (tiles.length === 0) return null
  return (
    <div role="group" aria-label={label} className="-mx-2">
      <div aria-hidden className="px-2 pt-3 pb-1 text-xs text-muted-foreground">
        {label}
      </div>
      <div className="grid grid-cols-4 gap-0.5">
        {tiles.map((c) => (
          <button
            key={c.id}
            type="button"
            {...keepFocus(editor)}
            aria-pressed={c.active}
            disabled={c.disabled}
            onClick={() => {
              c.run()
              onDone()
            }}
            className={cn(
              'flex min-h-16 flex-col items-center justify-center gap-1 rounded-md px-1 py-1.5 text-center text-xs leading-tight disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0',
              c.active && 'bg-muted',
              c.danger ? 'text-destructive' : '[&>svg]:text-muted-foreground',
              pressed,
            )}
          >
            {c.icon}
            <span className="line-clamp-2 w-full break-words">{c.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// What the sheet has of the tools the row has no room for: not what "Turn into" has already, and in a table not the
// table tool, whose tiles are there.
const TURNED: ReadonlySet<ToolId> = new Set(['style', 'bullet', 'ordered', 'task', 'quote', 'codeBlock'])
const sheetTools = (gone: ToolId[], inTable: boolean) =>
  gone.filter((id): id is Exclude<ToolId, 'style'> => !TURNED.has(id) && !(inTable && id === 'table'))

// What the sheet lists for the block with the cursor: a copy of it, its removal, in a table what the format bar's table
// menu has for the cell, and what the block can be turned into. Each closes the sheet. Delete is one tap: Undo, in the
// bar, brings the block back, and a question first would make every delete two taps.
function BlockSheet({
  editor,
  pickers,
  gone,
  onDone,
}: {
  editor: Editor
  pickers: Pickers
  // What the bar has no room for.
  gone: ToolId[]
  onDone: () => void
}) {
  const tools = useEditTools(editor, { seen: () => true, pickers })
  // (A tool with more than one way has a tile for each.)
  const more = sheetTools(gone, tools.state.table).flatMap((id): Tile[] => {
    const item = tools.items[id]
    return item.choices ? item.choices.map((c) => ({ ...item, ...c, id: c.id })) : [item]
  })
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      has: selectedBlock(e.state) !== null,
      // (Joined: the selector's value is compared as it is, and a new array each time would draw this again.)
      turn: turnTiles(e)
        .map((c) => (isOn(e, c) ? `${c.id}!` : c.id))
        .join(' '),
    }),
  })
  const table = useTableTiles(editor)
  const ids = s.turn.split(' ')
  const turns = COMMANDS.filter((c) => ids.includes(c.id) || ids.includes(`${c.id}!`)).map((c): Tile => {
    const Icon = COMMAND_ICONS[c.id]
    // (Only what can be switched off again says whether it is on, and which kind a callout has.)
    const active = NODES[c.id] || c.id === 'alert' || c.group === 'kind' ? ids.includes(`${c.id}!`) : undefined
    return { id: c.id, label: labelOf(c), icon: <Icon />, active, run: () => turn(editor, c) }
  })
  const act = (action: BlockAction) => () => {
    const block = selectedBlock(editor.state)
    if (block) actOnBlock(editor, block, action)
    onDone()
  }
  const row = 'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-muted/60 px-3 text-sm'
  return (
    <div
      role="group"
      aria-label={t.keyboardBar.panel}
      data-sheet-scroll
      className="min-h-0 overflow-y-auto overscroll-contain px-(--press-side) pt-0.5 pb-3"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex gap-(--press-gap)">
        <button
          type="button"
          {...keepFocus(editor)}
          disabled={!s.has}
          onClick={act('duplicate')}
          className={cn(row, pressed)}
        >
          <Copy className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{t.block.duplicate}</span>
        </button>
        <button
          type="button"
          {...keepFocus(editor)}
          disabled={!s.has}
          onClick={act('delete')}
          className={cn(row, pressed, 'text-destructive')}
        >
          <Trash2 className="size-4 shrink-0" />
          <span className="truncate">{t.block.delete}</span>
        </button>
      </div>
      <Tiles editor={editor} label={t.toolbar.more} tiles={more} onDone={onDone} />
      <Tiles editor={editor} label={t.toolbar.table} tiles={table} onDone={onDone} />
      <Tiles editor={editor} label={t.block.turnInto} tiles={turns} onDone={onDone} />
    </div>
  )
}
