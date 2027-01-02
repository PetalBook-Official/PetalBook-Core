import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import {
  CalendarDays,
  Code2,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Info,
  Lightbulb,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  MessageSquareWarning,
  Minus,
  OctagonAlert,
  Paperclip,
  Quote,
  Sigma,
  SquarePi,
  Superscript,
  Table2,
  TriangleAlert,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { useAtCursor } from '../atCursor'
import { rowId, useEditorListbox } from '../editorListbox'
import {
  availableCommands,
  isInAlert,
  labelOf,
  matchCommands,
  runCommand,
  type CommandId,
  type Env,
  type SlashCommand,
} from './commands'
import { slashOf } from './slashTrigger'

export const COMMAND_ICONS: Record<CommandId, LucideIcon> = {
  text: Type,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  h4: Heading4,
  bullet: List,
  ordered: ListOrdered,
  task: ListChecks,
  quote: Quote,
  alert: MessageSquareWarning,
  note: Info,
  tip: Lightbulb,
  important: MessageSquareWarning,
  warning: TriangleAlert,
  caution: OctagonAlert,
  code: Code2,
  table: Table2,
  rule: Minus,
  image: ImagePlus,
  imageLink: Link2,
  file: Paperclip,
  page: FileText,
  footnote: Superscript,
  math: Sigma,
  mathBlock: SquarePi,
  date: CalendarDays,
}

// In the sheet above the keyboard the items are tiles, four to a row.
const DOCK_GRID = 'grid grid-cols-4 gap-0.5'

// The list that opens at the cursor after `/`: what can be inserted or turned into here, narrowed by what is typed,
// chosen with the arrow keys and Enter, or the pointer. On a phone it is drawn in the list above the keyboard bar
// (`dock`) instead of floating at the cursor.
export function SlashMenu({
  editor,
  env,
  dock,
}: {
  editor: Editor
  // The file pickers; without them there is no image or file item.
  env: Env
  dock?: HTMLElement | null
}) {
  const storage = slashOf(editor)
  const trigger = useSyncExternalStore(
    (cb) => {
      storage.listeners.add(cb)
      return () => void storage.listeners.delete(cb)
    },
    () => storage.trigger,
  )
  return trigger ? <Open editor={editor} env={env} dock={dock ?? null} to={trigger.to} query={trigger.query} /> : null
}

function Open({
  editor,
  env,
  dock,
  to,
  query,
}: {
  editor: Editor
  env: Env
  dock: HTMLElement | null
  to: number
  query: string
}) {
  const storage = slashOf(editor)
  const features = { files: Boolean(env.pickFile), links: 'pageLinkPicker' in editor.storage }
  const here = availableCommands(editor, features).filter(
    (c) => (c.id !== 'image' || env.pickImage) && (c.id !== 'imageLink' || env.linkImage),
  )
  const items = matchCommands(query, here, isInAlert(editor))
  const [active, setActive] = useState(0)
  const [prevQuery, setPrevQuery] = useState(query)
  if (prevQuery !== query) {
    setPrevQuery(query)
    setActive(0)
  }
  const index = Math.min(active, Math.max(items.length - 1, 0))
  const base = useId()
  const listId = `${base}-list`

  const choose = (c: SlashCommand) => {
    const go = () => {
      // What is typed may have changed while waiting for an input method.
      const at = storage.trigger
      if (!at) return
      storage.settle()
      if (!runCommand(editor, c, { from: at.from, to: at.to }, env)) return storage.settle(false)
      // (The menu of a button has no slash whose going closes it.)
      if (at.origin === 'button') storage.dismiss()
    }
    // Nothing is written while an input method is composing: the choice waits for its end. (With nothing typed what is
    // composed is the word before the menu, which no choice changes.)
    if (editor.view.composing && storage.trigger?.from !== storage.trigger?.to) {
      const dom = editor.view.dom
      const done = () => {
        dom.removeEventListener('compositionend', done)
        setTimeout(() => !editor.isDestroyed && go(), 0)
      }
      dom.addEventListener('compositionend', done)
    } else go()
  }

  // The keys go to the list while it is open.
  useEffect(() => {
    storage.setKeyHandler((e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return false
      if (e.key === 'Escape') {
        storage.dismiss()
        return true
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (items.length === 0) return false
        setActive(
          (i) => (Math.min(i, items.length - 1) + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length,
        )
        return true
      }
      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
        // Nothing to choose: the key is the editor's own, so the line is not lost.
        const c = items[index]
        if (!c) return false
        choose(c)
        return true
      }
      return false
    })
    return () => storage.setKeyHandler(null)
  })

  useEditorListbox(editor, listId, items.length > 0 ? rowId(base, index) : undefined)

  // The row that is chosen stays in view.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    row?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [index, query])

  const grouped = query.trim() === ''
  const rows = (c: SlashCommand, i: number) => {
    const Icon = COMMAND_ICONS[c.id]
    // In the sheet above the keyboard there is little height and the whole width: an item is a tile, its icon
    // over its name, so that what there is can be seen at once instead of a long list to scroll.
    if (dock)
      return (
        <div
          key={c.id}
          id={rowId(base, i)}
          role="option"
          aria-selected={i === index}
          className={cn(
            'flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-md px-1 py-1.5 text-center text-xs leading-tight transition-colors duration-fast active:bg-accent',
            i === index && 'bg-accent text-accent-foreground',
          )}
          onClick={() => choose(c)}
        >
          <Icon className="size-5 shrink-0 text-muted-foreground" />
          <span className="line-clamp-2 w-full break-words">{labelOf(c)}</span>
        </div>
      )
    return (
      <div
        key={c.id}
        id={rowId(base, i)}
        role="option"
        aria-selected={i === index}
        className={cn(
          'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm pointer-coarse:min-h-11 pointer-coarse:py-2',
          i === index && 'bg-accent text-accent-foreground',
        )}
        onMouseMove={() => i !== index && setActive(i)}
        onClick={() => choose(c)}
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{labelOf(c)}</span>
      </div>
    )
  }
  let body: ReactNode
  if (items.length === 0) {
    body = (
      <div role="status" className="px-2 py-2 text-sm text-muted-foreground">
        {t.slash.empty}
      </div>
    )
  } else if (grouped) {
    const groups = [
      { id: 'turn', label: t.slash.groupTurn },
      { id: 'insert', label: t.slash.groupInsert },
    ] as const
    body = groups.map((g) => {
      const members = items
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.group === g.id || (g.id === 'turn' && c.group === 'kind'))
      if (members.length === 0) return null
      if (dock)
        return (
          <div key={g.id} role="group" aria-label={g.label}>
            <div aria-hidden className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
              {g.label}
            </div>
            <div className={DOCK_GRID}>{members.map(({ c, i }) => rows(c, i))}</div>
          </div>
        )
      return (
        <div key={g.id} role="group" aria-label={g.label}>
          <div aria-hidden className="px-2 pt-1.5 pb-0.5 text-xs text-muted-foreground">
            {g.label}
          </div>
          {members.map(({ c, i }) => rows(c, i))}
        </div>
      )
    })
  } else if (dock) {
    body = <div className={DOCK_GRID}>{items.map(rows)}</div>
  } else {
    body = items.map(rows)
  }

  const content = (
    <>
      <div
        id={listId}
        ref={list}
        role="listbox"
        aria-label={t.slash.label}
        className={cn('overflow-y-auto overscroll-contain p-1', dock ? 'min-h-0 px-2 pt-0 pb-3' : 'max-h-72 min-h-0')}
      >
        {body}
      </div>
      {items.length > 0 && (
        <div role="status" aria-live="polite" className="sr-only">
          {t.slash.count(items.length, labelOf(items[index]))}
        </div>
      )}
    </>
  )

  if (dock)
    return createPortal(
      // As tall as its rows, up to what the list above the bar allows.
      <div data-testid="slash-menu" className="flex min-h-0 flex-col" onMouseDown={(e) => e.preventDefault()}>
        {content}
      </div>,
      dock,
    )
  return (
    <Floating editor={editor} to={to}>
      {content}
    </Floating>
  )
}

// At the cursor (atCursor.ts): drawn again when the page scrolls or resizes and when a keyboard comes or goes.
function Floating({ editor, to, children }: { editor: Editor; to: number; children: ReactNode }) {
  const pos = useAtCursor(editor, to)
  return createPortal(
    <div
      className="fixed z-50 flex w-[min(22rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
      style={pos?.style ?? { left: 8, top: 56 }}
      data-tight={pos?.tight || undefined}
      // Pressing on the list must not take the focus from the text.
      onMouseDown={(e) => e.preventDefault()}
      data-testid="slash-menu"
    >
      {children}
      <div className="border-t px-2 py-1 text-xs text-muted-foreground pointer-coarse:hidden">{t.slash.hint}</div>
    </div>,
    document.body,
  )
}
