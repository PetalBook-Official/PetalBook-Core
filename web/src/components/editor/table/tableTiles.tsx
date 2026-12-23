import type { ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Trash2,
} from 'lucide-react'
import { t } from '@/i18n'
import {
  canRemove,
  cellAtSelection,
  columnAlign,
  insertColumn,
  insertRow,
  removeColumn,
  removeRow,
  removeTable,
  setColumnAlign,
  type Align,
  type CellRef,
} from './tableOps'

export interface Tile {
  id: string
  label: string
  icon: ReactNode
  active?: boolean
  disabled?: boolean
  danger?: boolean
  run: () => void
}

// The entries of the format bar's table menu (TableMenus) for the cell with the cursor, for the sheet of a phone's bar:
// none outside a table.
export function useTableTiles(editor: Editor): Tile[] {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const cell = cellAtSelection(e.state)
      return cell && { ...cell, can: canRemove(e.state, cell), align: columnAlign(e.state, cell) }
    },
  })
  if (!s) return []
  const cell: CellRef = { tablePos: s.tablePos, row: s.row, col: s.col }
  const align = (value: Align, label: string, icon: ReactNode): Tile => ({
    id: `align-${value ?? 'default'}`,
    label,
    icon,
    active: s.align === value,
    run: () => void setColumnAlign(editor, cell, value),
  })
  const w = t.toolbar
  return [
    // Above the header row would make an empty row the header and demote the real one.
    {
      id: 'row-before',
      label: w.addRowBefore,
      icon: <ArrowUpToLine />,
      disabled: s.row === 0,
      run: () => void insertRow(editor, cell, 'before'),
    },
    {
      id: 'row-after',
      label: w.addRowAfter,
      icon: <ArrowDownToLine />,
      run: () => void insertRow(editor, cell, 'after'),
    },
    {
      id: 'column-before',
      label: w.addColumnBefore,
      icon: <ArrowLeftToLine />,
      run: () => void insertColumn(editor, cell, 'before'),
    },
    {
      id: 'column-after',
      label: w.addColumnAfter,
      icon: <ArrowRightToLine />,
      run: () => void insertColumn(editor, cell, 'after'),
    },
    align('left', w.alignLeft, <AlignLeft />),
    align('center', w.alignCenter, <AlignCenter />),
    align('right', w.alignRight, <AlignRight />),
    align(null, w.alignDefault, <AlignJustify />),
    {
      id: 'delete-row',
      label: s.row === 0 ? w.deleteHeaderRow : w.deleteRow,
      icon: <Trash2 />,
      danger: true,
      disabled: !s.can.row,
      run: () => void removeRow(editor, cell),
    },
    {
      id: 'delete-column',
      label: w.deleteColumn,
      icon: <Trash2 />,
      danger: true,
      disabled: !s.can.column,
      run: () => void removeColumn(editor, cell),
    },
    {
      id: 'delete-table',
      label: w.deleteTable,
      icon: <Trash2 />,
      danger: true,
      run: () => void removeTable(editor, cell),
    },
  ]
}
