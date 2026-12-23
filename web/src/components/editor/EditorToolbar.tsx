import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { ChevronDown, Copy, MoreHorizontal, Table2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { touchDense } from '@/lib/touch'
import { editorBar } from './SplitDivider'
import { cn } from 'cn'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { t } from '@/i18n'
import { actOnBlock, type BlockAction } from './block/BlockHandle'
import { selectedBlock } from './block/blockOps'
import { GROUPS, useEditTools, wordOf, type ToolId, type ToolItem } from './editTools'
import { shortcutText } from './shortcuts'
import { keepFocus } from './keepFocus'
import { useExclusiveMenu } from './table/exclusiveMenu'
import { ColumnItems, RowItems, TableItems } from './table/TableMenus'
import { cellAtSelection, type CellRef } from './table/tableOps'
import { ToolButton, ToolRow, useToolFit } from './ToolRow'
import { onToolbarKeyDown, useRovingToolbar } from './toolbarRoving'
import type { useFilePickers } from './useFilePickers'

// The levels the menu offers. Markdown has six, and a page that uses 5 or 6
// shows and keeps them; they are just not offered for new text.
const OFFERED_LEVELS = [1, 2, 3, 4]

// The text styles as radio lines, in the menu of its own or in "…".
function HeadingLines({ editor, level, disabled }: { editor: Editor; level: number; disabled?: boolean }) {
  return (
    <DropdownMenuRadioGroup
      value={String(level)}
      onValueChange={(v) => {
        const next = Number(v)
        const chain = editor.chain().focus()
        ;(next === 0 ? chain.setParagraph() : chain.setHeading({ level: next as 1 | 2 | 3 | 4 })).run()
      }}
    >
      <DropdownMenuRadioItem value="0" closeOnClick disabled={disabled}>
        {t.toolbar.paragraph}
      </DropdownMenuRadioItem>
      {OFFERED_LEVELS.map((n) => (
        <DropdownMenuRadioItem key={n} value={String(n)} closeOnClick disabled={disabled}>
          {t.toolbar.heading(n)}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

// What a menu of the bar is given while the keyboard is on the screen (`held`): it takes no focus, neither as it
// opens nor at a press, so the keyboard stays up and the text keeps the cursor. With a mouse or keys a menu takes the
// focus as ever. (`initialFocus` is read by Base UI's menu but is not in its types.)
function menuProps(editor: Editor, held: boolean): { root: object; content: object } {
  if (!held) return { root: {}, content: {} }
  return {
    root: { modal: false, highlightItemOnHover: false },
    content: { ...keepFocus(editor), initialFocus: false, finalFocus: false, 'data-editor-bar': '' },
  }
}

export function HeadingMenu({
  editor,
  level,
  disabled,
  held,
  away = false,
  className,
}: {
  editor: Editor
  level: number
  disabled: boolean
  held: boolean
  // Its bar is out of sight.
  away?: boolean
  className?: string
}) {
  // Kept here, so that it goes with the button: a button that comes back comes back closed.
  const [open, setOpen] = useState(false)
  if (away && open) setOpen(false)
  const props = menuProps(editor, held)
  const label = level ? t.toolbar.heading(level) : t.toolbar.paragraph
  return (
    <DropdownMenu {...props.root} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        data-tool="style"
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={t.toolbar.headingMenu}
            aria-label={`${t.toolbar.headingMenu}: ${label}`}
            className={cn(
              'h-8 w-[6.5rem] touch-hit-y justify-between gap-1 text-muted-foreground pointer-coarse:h-9',
              className,
            )}
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent data-editor-menu="" {...props.content} align="start" className="min-w-40">
        <HeadingLines editor={editor} level={level} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// A table's row, column and table actions, as the lines of a menu.
function CellItems({ editor, cell }: { editor: Editor; cell: CellRef }) {
  return (
    <>
      <RowItems editor={editor} cell={cell} />
      <DropdownMenuSeparator />
      <ColumnItems editor={editor} cell={cell} />
      <DropdownMenuSeparator />
      <TableItems editor={editor} cell={cell} />
    </>
  )
}

// In a table the table tool is the table's menu (the keyboard's way to what the handles at the table's edges do with
// the pointer): a new table cannot be made there anyway. The same place and width, so moving into a table and out of
// it changes nothing about what fits.
function TableMenu({
  editor,
  cell,
  disabled,
  word,
  held,
  away,
}: {
  editor: Editor
  cell: CellRef
  disabled: boolean
  word?: string
  held: boolean
  away: boolean
}) {
  const menu = useExclusiveMenu()
  // Closed for good, not only out of sight: it would be open again when the bar is back.
  const { open, onOpenChange } = menu
  useEffect(() => {
    if (away && open) onOpenChange(false)
  }, [away, open, onOpenChange])
  const props = menuProps(editor, held)
  return (
    <DropdownMenu {...props.root} {...menu} open={menu.open && !away}>
      <DropdownMenuTrigger
        data-tool="table"
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={t.toolbar.table}
            aria-label={t.toolbar.table}
            disabled={disabled}
            className={cn(
              touchDense,
              'size-8 bg-muted text-foreground',
              word && 'w-auto gap-1.5 px-2.25 text-[0.8125rem] font-normal pointer-coarse:w-auto',
            )}
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <Table2 />
        {word && <span>{word}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-editor-menu=""
        {...props.content}
        align="start"
        collisionPadding={8}
        className="min-w-64 max-w-[calc(100vw-1rem)]"
      >
        <CellItems editor={editor} cell={cell} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// What the format bar has, without what moves a block (that is in "…").
const ROWS: readonly (readonly ToolId[])[] = GROUPS.slice(0, -1)
const ROWS_WITHOUT_PAGES = ROWS.map((ids) => ids.filter((id) => id !== 'page'))

// Formatting. Shown above the page body and kept in view while scrolling. The row holds what its own width allows
// (useToolFit); what has left it is in the "…" menu at its end, with the same names, shortcuts and on/off state, above
// what is done to the block with the cursor.
export function EditorToolbar({
  editor,
  pickers,
  held = false,
  away = false,
}: {
  editor: Editor
  // The file inputs, which outlast this bar: one is still there when a file has been chosen.
  pickers: Pick<ReturnType<typeof useFilePickers>, 'pickImage' | 'pickFile'>
  held?: boolean
  // The tools are above the keyboard, and this bar is out of sight: nothing of it stays open.
  away?: boolean
}) {
  // A link to a page is written only where the editor has the picker for it.
  const [rowRef, measureRef, fit] = useToolFit('pageLinkPicker' in editor.storage ? ROWS : ROWS_WITHOUT_PAGES)
  useRovingToolbar(rowRef)
  const [menuOpen, setMenuOpen] = useState(false)
  if (away && menuOpen) setMenuOpen(false)
  const tools = useEditTools(editor, { seen: (id) => fit.shown(id) || menuOpen, pickers })
  const s = tools.state
  const cell = useEditorState({ editor, selector: ({ editor: e }) => cellAtSelection(e.state) })

  const draw = (id: ToolId, { word, measure }: { word: boolean; measure: boolean }) => {
    const words = word ? wordOf(id) : undefined
    if (id === 'style')
      return measure ? (
        <span data-tool="style" className="inline-block h-8 w-[6.5rem] shrink-0" />
      ) : (
        <HeadingMenu editor={editor} level={s.level} disabled={s.table || s.codeBlock} held={held} away={away} />
      )
    if (id === 'table' && cell && !measure)
      return <TableMenu editor={editor} cell={cell} disabled={s.codeBlock} word={words} held={held} away={away} />
    return <ToolButton editor={editor} item={tools.items[id]} word={words} />
  }

  const gone = fit.groups.map((ids) => ids.filter((id) => !fit.shown(id))).filter((ids) => ids.length > 0)
  const line = (id: ToolId) => {
    if (id === 'style')
      return <HeadingLines key={id} editor={editor} level={s.level} disabled={s.table || s.codeBlock} />
    if (id === 'table' && cell) return <CellItems key={id} editor={editor} cell={cell} />
    return <MoreLine key={id} item={tools.items[id]} />
  }
  const moreMenu = menuProps(editor, held)
  // A line that works on the block leaves the focus in the text, not on "…" as a closing menu would (a key pressed
  // next would open it again). With the keyboard up the menu takes no focus and gives none back.
  const toText = useRef(false)
  const onText = (run: () => void) => () => {
    toText.current = true
    run()
  }
  const act = (action: BlockAction) => () => {
    toText.current = true
    const block = selectedBlock(editor.state)
    if (block) actOnBlock(editor, block, action)
  }
  const more = (
    <Button type="button" variant="ghost" size="icon-sm" className={cn(touchDense, 'size-8 text-muted-foreground')} />
  )

  return (
    <>
      <div
        ref={rowRef}
        role="toolbar"
        data-editor-toolbar
        aria-label={t.toolbar.label}
        onKeyDown={onToolbarKeyDown}
        className={`${editorBar} bar-capsule flex min-w-0 items-center gap-0.5 overflow-hidden px-1`}
      >
        <ToolRow
          fit={fit}
          measure={measureRef}
          draw={draw}
          end={
            <Button type="button" variant="ghost" size="icon-sm" className={cn(touchDense, 'size-8')}>
              <MoreHorizontal />
            </Button>
          }
        />
        {/* (With the tools, not before them: the first button of the bar is its stop in the Tab order.) */}
        {fit.measured && (
          <DropdownMenu
            {...moreMenu.root}
            open={menuOpen}
            onOpenChange={(open) => {
              if (open) toText.current = false
              setMenuOpen(open)
            }}
          >
            <DropdownMenuTrigger
              data-more
              title={t.toolbar.more}
              aria-label={t.toolbar.more}
              onMouseDown={(e) => e.preventDefault()}
              render={more}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              data-editor-menu=""
              finalFocus={() => (toText.current ? editor.view.dom : true)}
              {...moreMenu.content}
              align="end"
              className="min-w-64 max-w-[calc(100vw-1rem)]"
              collisionPadding={8}
            >
              {gone.map((ids) => (
                <div key={ids[0]} className="contents">
                  {ids.map(line)}
                  <DropdownMenuSeparator />
                </div>
              ))}
              <MoreLine item={{ ...tools.items.up, run: onText(tools.items.up.run) }} />
              <MoreLine item={{ ...tools.items.down, run: onText(tools.items.down.run) }} />
              <DropdownMenuItem disabled={!s.hasBlock} onClick={act('duplicate')} className="pr-8">
                <Copy />
                <span className="whitespace-nowrap">{t.block.duplicate}</span>
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" disabled={!s.hasBlock} onClick={act('delete')} className="pr-8">
                <Trash2 />
                <span className="whitespace-nowrap">{t.block.delete}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </>
  )
}

// A line of the "…" menu: the icon, the name and the shortcut, and ticked when it is on.
function MoreLine({ item }: { item: ToolItem }) {
  const body = (
    <>
      {item.icon}
      <span className="whitespace-nowrap">{item.label}</span>
      {item.shortcut && <DropdownMenuShortcut>{shortcutText(item.shortcut)}</DropdownMenuShortcut>}
    </>
  )
  // The link opens a box of its own, which is not a switch.
  return item.active === undefined || item.id === 'link' ? (
    <DropdownMenuItem disabled={item.disabled} onClick={item.run} className="pr-8">
      {body}
    </DropdownMenuItem>
  ) : (
    <DropdownMenuCheckboxItem checked={item.active} disabled={item.disabled} onCheckedChange={item.run}>
      {body}
    </DropdownMenuCheckboxItem>
  )
}
