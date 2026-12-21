import { useEffect, useLayoutEffect, useState, type ReactNode, useRef } from 'react'
import { scrollFadeClass, useScrollFade } from '@/components/ui/scroll-fade'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  Bold,
  ChevronDown,
  Code,
  Italic,
  Link2,
  MoreHorizontal,
  Plus,
  List,
  ListChecks,
  ListOrdered,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
} from 'lucide-react'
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t } from '@/i18n'
import { UrlInput } from './BubbleToolbar'
import { withShortcut } from './shortcuts'
import { useExclusiveMenu } from './table/exclusiveMenu'
import { ColumnItems, RowItems, TableItems } from './table/TableMenus'
import { cellAtSelection } from './table/tableOps'
import { openSlashMenu } from './slash/slashTrigger'

function Tool({
  label,
  hint,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string
  // Said when the pointer rests on the button, where the label alone is too little.
  hint?: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const title = shortcut ? withShortcut(label, shortcut) : (hint ?? label)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={title}
      aria-label={label}
      aria-keyshortcuts={shortcut?.replace('Mod', 'Control')}
      aria-pressed={active}
      disabled={disabled}
      // Keep the text selection and focus in the editor while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(touchDense, active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
    >
      {children}
    </Button>
  )
}

// A button of the row that is a line of the "More" menu when the row is narrow.
function MoreItem({
  label,
  icon,
  active,
  disabled,
  onClick,
}: {
  label: string
  icon: ReactNode
  active: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <DropdownMenuCheckboxItem checked={active} disabled={disabled} onCheckedChange={onClick}>
      {icon}
      {label}
    </DropdownMenuCheckboxItem>
  )
}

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
            className="min-w-[4.5rem] touch-hit-y justify-between gap-1 text-muted-foreground pointer-coarse:h-9"
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        {label}
        <ChevronDown className="size-3" />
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
            className="bg-muted text-foreground"
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <Table2 />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className="min-w-56 max-w-[calc(100vw-1rem)]">
        <RowItems editor={editor} cell={cell} />
        <DropdownMenuSeparator />
        <ColumnItems editor={editor} cell={cell} />
        <DropdownMenuSeparator />
        <TableItems editor={editor} cell={cell} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// The buttons of the row, by the order in which they leave it for the "More" menu when the row does not fit: the first
// listed goes first. Insert, the text style menu and (inside a table) the table menu never leave.
export const LEAVES_FIRST = [
  'task',
  'ordered',
  'code',
  'strike',
  'link',
  'redo',
  'bullet',
  'italic',
  'bold',
  'undo',
] as const
export type ToolId = (typeof LEAVES_FIRST)[number]

// How many buttons have to leave the row. It does not guess from a width: with the buttons as they are drawn (44 px
// to touch, 28 px for a mouse) it looks at whether the row overflows (`scrollWidth` over `clientWidth`) and moves one
// more button into the menu until it does not, so it works for any button size. It starts again from the whole row
// when the row's width changes, or when `resetKey` says the contents changed (the table menu appears, the text style
// label changes). With no width at all (a test environment) there is no information and the row stays whole.
export function useFit(ref: React.RefObject<HTMLElement | null>, max: number, resetKey: string) {
  const [state, setState] = useState({ key: resetKey, drop: 0, width: 0 })
  const drop = state.key === resetKey ? state.drop : 0
  const { width } = state
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || el.clientWidth <= 0) return
    if (el.scrollWidth > el.clientWidth && drop < max) setState({ key: resetKey, drop: drop + 1, width })
  }, [ref, drop, max, resetKey, width])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      setState((st) => (el.clientWidth === st.width ? st : { key: st.key, drop: 0, width: el.clientWidth }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return drop
}

// Formatting. Shown above the page body and kept in view while scrolling; the
// same actions are on the Markdown shortcuts for those who know them. When the row is narrower than its buttons (a
// phone, or half a window beside the source) the buttons that are used least go into a "More" menu, one at a time
// from the end of LEAVES_FIRST, until the row fits.
export function EditorToolbar({ editor }: { editor: Editor }) {
  const fadeRef = useRef<HTMLDivElement>(null)
  useScrollFade(fadeRef)
  const [linkOpen, setLinkOpen] = useState(false)
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      level: e.isActive('heading') ? Number(e.getAttributes('heading').level) : 0,
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
      // Code blocks take no formatting; a link needs text to sit on or a link to edit.
      canMark: e.can().toggleBold(),
      canLink: e.can().setLink({ href: 'https://example.com' }) && (!e.state.selection.empty || e.isActive('link')),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      codeBlock: e.isActive('codeBlock'),
      table: e.isActive('table'),
      // Where a `/` can be written, which opens the menu of what to insert.
      canInsert: e.isEditable && !e.isActive('codeBlock') && !e.isActive('code'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  })
  const run = () => editor.chain().focus()

  // Ctrl/Cmd+K opens the link box, as in Docs and Notion.
  useEffect(() => {
    const dom = editor.view.dom
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      if (
        !editor.can().setLink({ href: 'https://example.com' }) ||
        (editor.state.selection.empty && !editor.isActive('link'))
      )
        return
      e.preventDefault()
      setLinkOpen(true)
    }
    dom.addEventListener('keydown', onKey)
    return () => dom.removeEventListener('keydown', onKey)
  }, [editor])

  const drop = useFit(fadeRef, LEAVES_FIRST.length, `${s.table}|${s.level}`)
  const out = new Set<ToolId>(LEAVES_FIRST.slice(0, drop))
  const linkOut = out.has('link')
  const compact = drop > 0
  const tool = {
    undo: {
      label: t.toolbar.undo,
      shortcut: 'Mod-z',
      disabled: !s.canUndo,
      active: false,
      icon: <Undo2 />,
      run: () => run().undo().run(),
    },
    redo: {
      label: t.toolbar.redo,
      shortcut: 'Mod-Shift-z',
      disabled: !s.canRedo,
      active: false,
      icon: <Redo2 />,
      run: () => run().redo().run(),
    },
    bold: {
      label: t.toolbar.bold,
      shortcut: 'Mod-b',
      disabled: !s.canMark,
      active: s.bold,
      icon: <Bold />,
      run: () => run().toggleBold().run(),
    },
    italic: {
      label: t.toolbar.italic,
      shortcut: 'Mod-i',
      disabled: !s.canMark,
      active: s.italic,
      icon: <Italic />,
      run: () => run().toggleItalic().run(),
    },
    strike: {
      label: t.toolbar.strike,
      shortcut: 'Mod-Shift-s',
      disabled: !s.canMark,
      active: s.strike,
      icon: <Strikethrough />,
      run: () => run().toggleStrike().run(),
    },
    code: {
      label: t.toolbar.code,
      shortcut: 'Mod-e',
      disabled: !s.canMark,
      active: s.code,
      icon: <Code />,
      run: () => run().toggleCode().run(),
    },
    link: {
      label: t.toolbar.link,
      shortcut: 'Mod-k',
      disabled: !s.canLink,
      active: s.link,
      icon: <Link2 />,
      run: () => setLinkOpen(true),
    },
    bullet: {
      label: t.toolbar.bulletList,
      shortcut: 'Mod-Shift-8',
      disabled: s.table,
      active: s.bullet,
      icon: <List />,
      run: () => run().toggleBulletList().run(),
    },
    ordered: {
      label: t.toolbar.orderedList,
      shortcut: 'Mod-Shift-7',
      disabled: s.table,
      active: s.ordered,
      icon: <ListOrdered />,
      run: () => run().toggleOrderedList().run(),
    },
    task: {
      label: t.toolbar.taskList,
      shortcut: 'Mod-Shift-9',
      disabled: s.table,
      active: s.task,
      icon: <ListChecks />,
      run: () => run().toggleTaskList().run(),
    },
  } satisfies Record<
    ToolId,
    { label: string; shortcut: string; disabled: boolean; active: boolean; icon: ReactNode; run: () => void }
  >
  const row = (id: ToolId) =>
    out.has(id) ? null : (
      <Tool
        key={id}
        label={tool[id].label}
        shortcut={tool[id].shortcut}
        active={tool[id].active}
        disabled={tool[id].disabled}
        onClick={tool[id].run}
      >
        {tool[id].icon}
      </Tool>
    )
  // In the menu the buttons keep the order they have in the row.
  const menuOrder: ToolId[] = ['undo', 'redo', 'bold', 'italic', 'strike', 'code', 'link', 'bullet', 'ordered', 'task']

  return (
    <Popover open={linkOpen} onOpenChange={setLinkOpen}>
      <div
        ref={fadeRef}
        role="toolbar"
        data-editor-toolbar
        aria-label={t.toolbar.label}
        className={`${scrollFadeClass} ${editorBar} flex items-center gap-0.5 px-1`}
      >
        {row('undo')}
        {row('redo')}
        {!compact && <Sep />}
        {/* Headings do not go in table cells (a cell is one line of text in Markdown) or code. */}
        <HeadingMenu editor={editor} level={s.level} disabled={s.table || s.codeBlock} />
        {!compact && <Sep />}
        {row('bold')}
        {row('italic')}
        {row('strike')}
        {row('code')}
        {!linkOut && (
          <PopoverTrigger
            disabled={!s.canLink}
            title={withShortcut(t.toolbar.link, 'Mod-k')}
            aria-label={t.toolbar.link}
            aria-pressed={s.link}
            aria-keyshortcuts="Control+K"
            onMouseDown={(e) => e.preventDefault()}
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className={cn(touchDense, s.link ? 'bg-muted text-foreground' : 'text-muted-foreground')}
              />
            }
          >
            <Link2 />
          </PopoverTrigger>
        )}
        <PopoverContent
          contain={false}
          align={linkOut ? 'end' : 'start'}
          className="w-auto flex-row items-center gap-0.5 p-1"
        >
          <UrlInput key={s.href} editor={editor} initial={s.href} autoFocus onDone={() => setLinkOpen(false)} />
        </PopoverContent>
        {!compact && <Sep />}
        {row('bullet')}
        {row('ordered')}
        {row('task')}
        {!compact && <Sep />}
        {/* Everything else is inserted from here, or by typing `/`. */}
        <Tool
          label={t.toolbar.insert}
          hint={t.toolbar.insertHint}
          disabled={!s.canInsert}
          onClick={() => openSlashMenu(editor)}
        >
          <Plus />
        </Tool>
        {/* The keyboard's way to a table's rows and columns, so it is there while the cursor is in one. */}
        {s.table && <TableMenu editor={editor} disabled={s.codeBlock} />}
        {compact && (
          <span className="relative ml-auto shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger
                title={t.editor.more}
                aria-label={t.editor.more}
                onMouseDown={(e) => e.preventDefault()}
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className={cn(touchDense, 'text-muted-foreground')}
                  />
                }
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {menuOrder
                  .filter((id) => out.has(id))
                  .map((id) =>
                    id === 'link' || id === 'undo' || id === 'redo' ? (
                      <DropdownMenuItem key={id} disabled={tool[id].disabled} onClick={tool[id].run}>
                        {tool[id].icon}
                        {tool[id].label}
                      </DropdownMenuItem>
                    ) : (
                      <MoreItem
                        key={id}
                        label={tool[id].label}
                        active={tool[id].active}
                        disabled={tool[id].disabled}
                        icon={tool[id].icon}
                        onClick={tool[id].run}
                      />
                    ),
                  )}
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
