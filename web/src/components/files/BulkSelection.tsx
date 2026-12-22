import { useEffect, useRef } from 'react'
import type { PageSummary } from '@/api/types'
import { Checkbox } from '@/components/ui/checkbox'

// The selection of a listing, handed to the views that draw their own rows (the table and the board), so a page in
// them is selected the way a page in the list is, and the same bar acts on it (move, delete, set a field, tags).
// The listing owns the selection; a view tells it which pages it shows, in order, so a range (shift) and the actions
// know them.
export interface BulkSelect {
  // The ids of the selected pages.
  selected: ReadonlySet<string>
  // Toggles one page; with shift, selects the run from the last one picked.
  pick: (id: string, mods: { shift?: boolean }) => void
  // Selects these pages, or lets go of them.
  setMany: (ids: string[], on: boolean) => void
  // The pages a view shows now; `part` says which part of the view (a column of the board), so each can be told alone.
  publish: (part: string, rows: PageSummary[]) => void
}

// Tells the listing the pages this part of a view shows, and that it shows none when it goes.
// `bulk` is null where the pages cannot be selected (read only, or a view with no bar above it).
export function usePublishRows(bulk: BulkSelect | null | undefined, part: string, rows: PageSummary[]) {
  const publish = bulk?.publish
  useEffect(() => {
    publish?.(part, rows)
  }, [publish, part, rows])
  const last = useRef({ publish, part })
  useEffect(() => {
    last.current = { publish, part }
  })
  useEffect(() => () => last.current.publish?.(last.current.part, []), [])
}

// The checkbox that selects a row, a card or a line of a table: the box of the app (ui/checkbox) in a label of 36 px, 44 to
// a finger. `mixed`: some of what it stands for is selected. With shift the click picks a range: whether it was held is
// read where the finger or the key goes down and on the click itself, since the click a label passes on to its box does
// not carry it in every browser.
export function RowCheck({
  checked,
  mixed = false,
  label,
  onPick,
  className = '',
  tabIndex,
}: {
  checked: boolean
  mixed?: boolean
  label: string
  onPick: (mods: { shift: boolean }) => void
  className?: string
  tabIndex?: number
}) {
  const shift = useRef(false)
  return (
    <label
      data-slot="row-check"
      onPointerDown={(e) => (shift.current = e.shiftKey)}
      onKeyDown={(e) => (shift.current = e.shiftKey)}
      onClick={(e) => {
        // Not a click on the row or the card it stands on.
        e.stopPropagation()
        shift.current ||= e.shiftKey
      }}
      className={`flex size-9 shrink-0 cursor-pointer items-center justify-center touch-hit select-none ${className}`}
    >
      <Checkbox
        checked={checked}
        indeterminate={mixed && !checked}
        aria-label={label}
        tabIndex={tabIndex}
        onChange={() => {
          onPick({ shift: shift.current })
          shift.current = false
        }}
      />
    </label>
  )
}
