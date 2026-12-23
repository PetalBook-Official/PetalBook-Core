import type { ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Code,
  Eraser,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Plus,
  Redo2,
  Strikethrough,
  Table2,
  Undo2,
} from 'lucide-react'
import { t } from '@/i18n'
import { actOnBlock, type BlockAction } from './block/BlockHandle'
import { canMove, selectedBlock } from './block/blockOps'
import { canInsertFootnote, insertFootnote } from './footnote'
import { askForLink, canIndent, clearFormat, indent } from './formatCommands'
import { canInsertMathInline, insertMathBlock, insertMathInline } from './math/mathCommands'
import { COMMAND_ICONS } from './slash/SlashMenu'
import { openSlashMenu } from './slash/slashTrigger'
import { inTableCell, insertTable } from './table/tableOps'
import type { useFilePickers } from './useFilePickers'

// The editor's tools, defined once: what each is called, when it can be used and what it does. The format bar at the
// top of the page (EditorToolbar) and the bar above a phone's keyboard (KeyboardBar) both take them from here.

export type ToolId =
  | 'plus'
  | 'undo'
  | 'redo'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'link'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'outdent'
  | 'indent'
  | 'table'
  | 'image'
  | 'codeBlock'
  | 'quote'
  | 'rule'
  | 'page'
  | 'file'
  | 'math'
  | 'mathBlock'
  | 'footnote'
  | 'clear'
  | 'up'
  | 'down'

// One tool: what its button is, and what its line is in a menu when the bar has no room for it: the same command
// either way (`run`).
export interface ToolItem {
  id: ToolId
  label: string
  // Said when the pointer rests on the button, where the label alone is too little.
  hint?: string
  // As Tiptap writes it ("Mod-b"); shown in the tooltip and in the menu.
  shortcut?: string
  icon: ReactNode
  // Whether it is on at the cursor. Only an item that can be on has it (it is `aria-pressed` and a ticked line).
  active?: boolean
  disabled: boolean
  run: () => void
}

// The row a phone swipes above its keyboard, the everyday ones first.
export const SWIPED = [
  'plus',
  'bold',
  'italic',
  'strike',
  'code',
  'link',
  'outdent',
  'indent',
  'up',
  'down',
  'undo',
  'redo',
  'clear',
] as const satisfies readonly ToolId[]

export function useEditTools(
  editor: Editor,
  {
    seen,
    pickers,
  }: {
    // Whether a tool can be seen. Only then is it asked whether it can be inserted where the cursor is (building a table
    // to ask is not free, and the cursor moves on every key).
    seen: (id: ToolId) => boolean
    // The file inputs that the picture and the attachment open. They are kept by what stays while a file is chosen.
    pickers: Pick<ReturnType<typeof useFilePickers>, 'pickImage' | 'pickFile'>
  },
) {
  const asked = {
    table: seen('table'),
    quote: seen('quote'),
    codeBlock: seen('codeBlock'),
    rule: seen('rule'),
  }
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const inCell = inTableCell(e.state)
      const { $to } = e.state.selection
      // A line of text that takes inline content: where a picture, a formula or a link to a page can be written.
      const inText = $to.parent.inlineContent && !$to.parent.type.spec.code
      const block = selectedBlock(e.state)
      return {
        level: e.isActive('heading') ? Number(e.getAttributes('heading').level) : 0,
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        strike: e.isActive('strike'),
        code: e.isActive('code'),
        link: e.isActive('link'),
        href: (e.getAttributes('link').href as string | undefined) ?? '',
        // Code blocks take no formatting; a link needs text to sit on or a link to edit.
        canMark: e.can().toggleBold(),
        canCode: e.can().toggleCode(),
        canLink: e.can().setLink({ href: 'https://example.com' }) && (!e.state.selection.empty || e.isActive('link')),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        task: e.isActive('taskList'),
        canIndent: canIndent(e, 1),
        canOutdent: canIndent(e, -1),
        codeBlock: e.isActive('codeBlock'),
        quote: e.isActive('blockquote'),
        table: e.isActive('table'),
        // A block cannot be made in a table cell (a cell is one line of text in Markdown).
        canTable:
          asked.table && e.isEditable && !inCell && e.can().insertTable({ rows: 2, cols: 3, withHeaderRow: true }),
        canQuote: asked.quote && e.isEditable && !inCell && e.can().toggleBlockquote(),
        canCodeBlock: asked.codeBlock && e.isEditable && !inCell && e.can().toggleCodeBlock(),
        canRule: asked.rule && e.isEditable && !inCell && e.can().setHorizontalRule(),
        canMathBlock: e.isEditable && !inCell,
        canInline: e.isEditable && inText,
        canFootnote: e.isEditable && canInsertFootnote(e.state),
        canMath: e.isEditable && canInsertMathInline(e),
        // Where a `/` can be written, which opens the menu of what to insert.
        canInsert: e.isEditable && !e.isActive('codeBlock') && !e.isActive('code'),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        hasBlock: block !== null,
        up: block !== null && canMove(e.state.doc, block, -1),
        down: block !== null && canMove(e.state.doc, block, 1),
      }
    },
  })
  const run = () => editor.chain().focus()
  const move = (action: BlockAction) => () => {
    const block = selectedBlock(editor.state)
    if (block) actOnBlock(editor, block, action)
  }
  const item = (
    id: ToolId,
    label: string,
    icon: ReactNode,
    disabled: boolean,
    run: () => void,
    more: Pick<ToolItem, 'shortcut' | 'active' | 'hint'> = {},
  ): ToolItem => ({ id, label, icon, disabled, run, ...more })
  const slash = (id: keyof typeof COMMAND_ICONS) => {
    const Icon = COMMAND_ICONS[id]
    return <Icon />
  }
  const list: ToolItem[] = [
    item('plus', t.toolbar.insert, <Plus />, !s.canInsert, () => void openSlashMenu(editor), {
      hint: t.toolbar.insertHint,
    }),
    item('undo', t.toolbar.undo, <Undo2 />, !s.canUndo, () => run().undo().run(), { shortcut: 'Mod-z' }),
    item('redo', t.toolbar.redo, <Redo2 />, !s.canRedo, () => run().redo().run(), { shortcut: 'Mod-Shift-z' }),
    item('bold', t.toolbar.bold, <Bold />, !s.canMark, () => run().toggleBold().run(), {
      shortcut: 'Mod-b',
      active: s.bold,
    }),
    item('italic', t.toolbar.italic, <Italic />, !s.canMark, () => run().toggleItalic().run(), {
      shortcut: 'Mod-i',
      active: s.italic,
    }),
    item('strike', t.toolbar.strike, <Strikethrough />, !s.canMark, () => run().toggleStrike().run(), {
      shortcut: 'Mod-Shift-s',
      active: s.strike,
    }),
    item('code', t.toolbar.code, <Code />, !s.canCode, () => run().toggleCode().run(), {
      shortcut: 'Mod-e',
      active: s.code,
    }),
    item('link', t.toolbar.link, <Link2 />, !s.canLink, () => askForLink(editor), {
      shortcut: 'Mod-k',
      active: s.link,
    }),
    item('bullet', t.toolbar.bulletList, <List />, s.table, () => run().toggleBulletList().run(), {
      shortcut: 'Mod-Shift-8',
      active: s.bullet,
    }),
    item('ordered', t.toolbar.orderedList, <ListOrdered />, s.table, () => run().toggleOrderedList().run(), {
      shortcut: 'Mod-Shift-7',
      active: s.ordered,
    }),
    item('task', t.toolbar.taskList, <ListChecks />, s.table, () => run().toggleTaskList().run(), {
      shortcut: 'Mod-Shift-9',
      active: s.task,
    }),
    item('outdent', t.toolbar.outdent, <IndentDecrease />, !s.canOutdent, () => indent(editor, -1), {
      shortcut: 'Shift-Tab',
    }),
    item('indent', t.toolbar.indent, <IndentIncrease />, !s.canIndent, () => indent(editor, 1), { shortcut: 'Tab' }),
    item('table', t.toolbar.insertTable, <Table2 />, !s.canTable, () => void insertTable(editor, 3, 2)),
    item('image', t.slash.items.image, slash('image'), !s.canInline, () => pickers.pickImage()),
    item('codeBlock', t.slash.items.code, slash('code'), !s.canCodeBlock, () => run().toggleCodeBlock().run(), {
      shortcut: 'Mod-Alt-c',
      active: s.codeBlock,
    }),
    item('quote', t.slash.items.quote, slash('quote'), !s.canQuote, () => run().toggleBlockquote().run(), {
      shortcut: 'Mod-Shift-b',
      active: s.quote,
    }),
    item('rule', t.slash.items.rule, slash('rule'), !s.canRule, () => run().setHorizontalRule().run()),
    item('page', t.slash.items.page, slash('page'), !s.canInline, () => run().insertContent('[[').run()),
    item('file', t.slash.items.file, slash('file'), !s.canInline, () => pickers.pickFile()),
    item('math', t.slash.items.math, slash('math'), !s.canMath, () => void insertMathInline(editor)),
    item('mathBlock', t.slash.items.mathBlock, slash('mathBlock'), !s.canMathBlock, () => void insertMathBlock(editor)),
    item('footnote', t.slash.items.footnote, slash('footnote'), !s.canFootnote, () => void insertFootnote(editor)),
    item('clear', t.toolbar.clearFormat, <Eraser />, !s.canMark, () => clearFormat(editor)),
    item('up', t.block.moveUp, <ArrowUp />, !s.up, move('up')),
    item('down', t.block.moveDown, <ArrowDown />, !s.down, move('down')),
  ]
  return {
    items: Object.fromEntries(list.map((i) => [i.id, i])) as Record<ToolId, ToolItem>,
    state: s,
    // A link to a page is written only where the editor has the picker for it.
    hasPages: 'pageLinkPicker' in editor.storage,
  }
}

export type EditTools = ReturnType<typeof useEditTools>
