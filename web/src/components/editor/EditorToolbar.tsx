import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { ChevronDown, MoreHorizontal, Table2 } from 'lucide-react'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t } from '@/i18n'
import { UrlInput } from './BubbleToolbar'
import { shortcutText, withShortcut } from './shortcuts'
import { useExclusiveMenu } from './table/exclusiveMenu'
import { ColumnItems, RowItems, TableItems } from './table/TableMenus'
import { cellAtSelection } from './table/tableOps'
import { useFilePickers } from './useFilePickers'
import { useEditTools, type ToolId, type ToolItem } from './editTools'
import { useLinkKey } from './formatCommands'
import { ToolButton } from './ToolRow'
import { fitGroups } from './toolbarFit'
import { onToolbarKeyDown, useRovingToolbar } from './toolbarRoving'

const Sep = () => <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden />

// The levels the menu offers. Markdown has six, and a page that uses 5 or 6
// shows and keeps them; they are just not offered for new text.
const OFFERED_LEVELS = [1, 2, 3, 4]

function HeadingMenu({ editor, level, disabled }: { editor: Editor; level: number; disabled: boolean }) {
  const label = level ? t.toolbar.heading(level) : t.toolbar.paragraph
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={t.toolbar.headingMenu}
            aria-label={`${t.toolbar.headingMenu}: ${label}`}
            className="h-8 w-[6.5rem] touch-hit-y justify-between gap-1 text-muted-foreground pointer-coarse:h-9"
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        <DropdownMenuRadioGroup
          value={String(level)}
          onValueChange={(v) => {
            const next = Number(v)
            const chain = editor.chain().focus()
            ;(next === 0 ? chain.setParagraph() : chain.setHeading({ level: next as 1 | 2 | 3 | 4 })).run()
          }}
        >
          <DropdownMenuRadioItem value="0" closeOnClick>
            {t.toolbar.paragraph}
          </DropdownMenuRadioItem>
          {OFFERED_LEVELS.map((n) => (
            <DropdownMenuRadioItem key={n} value={String(n)} closeOnClick>
              {t.toolbar.heading(n)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Inside a table, its row, column and table actions (the keyboard's way to what the handles at the table's edges do
// with the pointer). A new table is inserted from the `/` menu or the `+` button.
function TableMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const cell = useEditorState({ editor, selector: ({ editor: e }) => cellAtSelection(e.state) })
  const menu = useExclusiveMenu()
  if (!cell) return null
  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={t.toolbar.table}
            aria-label={t.toolbar.table}
            disabled={disabled}
            className={cn(touchDense, 'size-8 bg-muted text-foreground')}
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <Table2 />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className="min-w-64 max-w-[calc(100vw-1rem)]">
        <RowItems editor={editor} cell={cell} />
        <DropdownMenuSeparator />
        <ColumnItems editor={editor} cell={cell} />
        <DropdownMenuSeparator />
        <TableItems editor={editor} cell={cell} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// The groups, in the order they are drawn, which is also the order of priority: when the row is too narrow the last
// group goes into the "More" menu first, then the one before it. The text style menu and the `+` never go (the `+`
// reaches everything the groups after the text style do, so it is what is left when those have gone).
export const GROUPS = ['history', 'block', 'text', 'lists', 'insert', 'extras', 'plus'] as const
export type GroupId = (typeof GROUPS)[number]
const PINNED: ReadonlySet<GroupId> = new Set<GroupId>(['block', 'plus'])

// What a divider and the gaps (2 px) on both sides of it take, when it cannot be measured.
const BETWEEN = 13
// What the row has for its groups: less its own padding, which is more in the capsule of a touch screen.
function innerWidth(bar: HTMLElement): number {
  const { paddingLeft, paddingRight } = getComputedStyle(bar)
  return Math.max(0, bar.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0))
}
// The gap between two things in the row.
const GAP = 2

// The groups as drawn, and what lies between two of them (a divider with its gaps), read from the page.
type Widths = Record<GroupId, number> & { between: number }

// Formatting. Shown above the page body and kept in view while scrolling. The row holds what its own width allows
// (not the window's: beside the source in split view it is half as wide), a whole group at a time; what is left goes
// into a "More" menu, with the same names, shortcuts and on/off state. The widths of the groups are measured once, in
// a hidden pass before the first paint, and again only when the size of the buttons changes (a touch screen); a
// resize only compares the width of the row with those numbers and renders again when a group comes or goes.
export function EditorToolbar({ editor }: { editor: Editor }) {
  const barRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  useRovingToolbar(barRef)
  const files = useFilePickers(editor)
  const [linkOpen, setLinkOpen] = useState(false)
  // `widths`: null while they are being measured (a hidden pass, before paint), 'none' where there is no layout to
  // measure (a hidden toolbar, a test environment): the whole row is drawn then.
  const [widths, setWidths] = useState<Widths | 'none' | null>(null)
  // The groups that are in the row, as ids joined; null while there is nothing to go by (the row is whole).
  const [fitKey, setFitKey] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  // Whether the insert group can be seen, in the row or in the open menu: only then is it asked what can be inserted
  // where the cursor is.
  const insertSeen = fitKey === null || fitKey.split(',').includes('insert') || menuOpen
  const tools = useEditTools(editor, { seen: () => insertSeen, onLink: () => setLinkOpen(true), pickers: files })
  const s = tools.state

  useLinkKey(editor, () => setLinkOpen(true))

  const of = (...ids: ToolId[]) => ids.map((id) => tools.items[id])
  const items: Record<Exclude<GroupId, 'block'>, ToolItem[]> = {
    history: of('undo', 'redo'),
    text: of('bold', 'italic', 'strike', 'code', 'link'),
    lists: of('bullet', 'ordered', 'task', 'outdent', 'indent'),
    insert: of('table', 'image', 'codeBlock', 'quote', 'rule'),
    extras: of(...(tools.hasPages ? (['page'] as const) : []), 'file', 'math', 'mathBlock', 'footnote', 'clear'),
    plus: of('plus'),
  }

  // --- how much of it fits ---
  const latest = useRef({ widths, table: s.table, row: 0 })
  useLayoutEffect(() => {
    latest.current.widths = widths
    latest.current.table = s.table
  })
  const recompute = () => {
    const { widths: w, table, row } = latest.current
    if (!w || w === 'none' || row <= 0) return
    const list = GROUPS.map((id) => ({
      id,
      // The table menu is a second button after the `+`.
      width: id === 'plus' && table ? w.plus * 2 + 2 : w[id],
      pinned: PINNED.has(id),
    }))
    const next = fitGroups(list, row, { between: w.between, more: w.plus + GAP }).visible.join(',')
    // The same groups: React keeps the state and does not render again.
    setFitKey(next)
  }

  // The measuring pass: every group drawn once, hidden, and its width read.
  useLayoutEffect(() => {
    if (widths !== null) return
    const measure = measureRef.current
    const bar = barRef.current
    const found = {} as Widths
    let total = 0
    const sep = measure?.querySelector<HTMLElement>('[data-sep]')
    const gap = parseFloat(measure ? getComputedStyle(measure).columnGap : '') || GAP
    found.between = sep && sep.offsetWidth > 0 ? sep.offsetWidth + 2 * gap : BETWEEN
    for (const id of GROUPS) {
      const el = measure?.querySelector<HTMLElement>(`[data-group="${id}"]`)
      found[id] = el ? el.offsetWidth : 0
      total += found[id]
    }
    latest.current.row = bar ? innerWidth(bar) : 0
    // Measuring is reading the page after it was drawn, which can only be said in an effect: the result is
    // what the same render pass then draws (before paint).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWidths(total > 0 ? found : 'none')
  }, [widths])
  useLayoutEffect(() => {
    if (widths === 'none') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFitKey(null)
      return
    }
    recompute()
  }, [widths, s.table])

  // The row's own width, not the window's.
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const width = Math.floor(entries?.at(-1)?.contentRect.width ?? innerWidth(bar))
      latest.current.row = width
      // A toolbar that was hidden (no width) when it was measured is measured again once it has one.
      if (width > 0 && latest.current.widths === 'none') setWidths(null)
      else recompute()
    })
    ro.observe(bar)
    return () => ro.disconnect()
  }, [])

  // A touch screen has bigger buttons than a mouse: measured again when the kind of pointer changes.
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const query = matchMedia('(pointer: coarse)')
    const again = () => setWidths(null)
    query.addEventListener?.('change', again)
    return () => query.removeEventListener?.('change', again)
  }, [])

  const inRow = fitKey === null ? new Set<string>(GROUPS) : new Set(fitKey.split(','))
  const hidden = widths === null ? [] : GROUPS.filter((id) => !inRow.has(id))
  const linkOut = hidden.includes('text')

  // `measure`: drawn only for its width (no popover, no menu, nothing to act on).
  const drawGroup = (id: GroupId, measure: boolean): ReactNode => {
    if (id === 'block')
      return measure ? (
        <span className="inline-block h-8 w-[6.5rem]" />
      ) : (
        <HeadingMenu editor={editor} level={s.level} disabled={s.table || s.codeBlock} />
      )
    return items[id].map((it) =>
      it.id === 'link' && !measure ? (
        <PopoverTrigger
          key={it.id}
          data-tool={it.id}
          disabled={it.disabled}
          title={withShortcut(it.label, it.shortcut!)}
          aria-label={it.label}
          aria-pressed={it.active}
          aria-keyshortcuts="Control+K"
          onMouseDown={(e) => e.preventDefault()}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={cn(touchDense, 'size-8', it.active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
            />
          }
        >
          {it.icon}
        </PopoverTrigger>
      ) : (
        <ToolButton key={it.id} editor={editor} item={it} />
      ),
    )
  }
  const group = (id: GroupId, measure: boolean) => (
    <div key={id} data-group={id} className="flex shrink-0 items-center gap-0.5">
      {drawGroup(id, measure)}
      {id === 'plus' && !measure && s.table && (
        // The keyboard's way to a table's rows and columns, so it is there while the cursor is in one.
        <TableMenu editor={editor} disabled={s.codeBlock} />
      )}
    </div>
  )
  const shown = GROUPS.filter((id) => inRow.has(id))

  return (
    <Popover open={linkOpen} onOpenChange={setLinkOpen}>
      {files.inputs}
      {widths === null && (
        <div
          ref={measureRef}
          aria-hidden
          inert
          className="pointer-events-none invisible fixed top-0 left-0 flex items-center gap-0.5"
        >
          {GROUPS.map((id) => group(id, true))}
          <div data-sep className="flex">
            <Sep />
          </div>
        </div>
      )}
      <div
        ref={barRef}
        role="toolbar"
        data-editor-toolbar
        aria-label={t.toolbar.label}
        onKeyDown={onToolbarKeyDown}
        className={`${editorBar} bar-capsule flex items-center gap-0.5 overflow-hidden px-1`}
      >
        {/* What does not fit even after every group has left (a row under about 180 px) is clipped here, never the
            More button after it. */}
        <div data-slot="bar-clip" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          {widths !== null &&
            shown.map((id, i) => (
              <div key={id} className="contents">
                {i > 0 && <Sep />}
                {group(id, false)}
              </div>
            ))}
        </div>
        <PopoverContent
          contain={false}
          align={linkOut ? 'end' : 'start'}
          className="w-auto flex-row items-center gap-0.5 p-1"
        >
          <UrlInput key={s.href} editor={editor} initial={s.href} autoFocus onDone={() => setLinkOpen(false)} />
        </PopoverContent>
        {hidden.length > 0 && (
          <span className="relative shrink-0">
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger
                title={t.toolbar.more}
                aria-label={t.toolbar.more}
                onMouseDown={(e) => e.preventDefault()}
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className={cn(touchDense, 'size-8 text-muted-foreground')}
                  />
                }
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-64 max-w-[calc(100vw-1rem)]" collisionPadding={8}>
                {hidden.map((id, i) => (
                  <div key={id} className="contents">
                    {i > 0 && <DropdownMenuSeparator />}
                    {id !== 'block' && items[id].map((it) => <MoreLine key={it.id} item={it} />)}
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {/* Where the link box opens from, now that the button for it is in the menu. */}
            {linkOut && (
              <PopoverTrigger
                nativeButton={false}
                tabIndex={-1}
                aria-hidden
                className="pointer-events-none absolute inset-0"
                render={<span />}
              />
            )}
          </span>
        )}
      </div>
    </Popover>
  )
}

// A line of the "More" menu: the icon, the name and the shortcut, and ticked when it is on.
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
