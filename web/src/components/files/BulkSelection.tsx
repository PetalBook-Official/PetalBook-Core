import { useEffect, useRef } from 'react'
import { Check, Minus } from 'lucide-react'
import type { PageSummary } from '@/api/types'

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

// A check box that is 44 pixels to a finger and small to a mouse. `mixed`: some of what it stands for is selected.
export function RowCheck({
  checked,
  mixed = false,
  label,
  onPick,
  className = '',
}: {
  checked: boolean
  mixed?: boolean
  label: string
  onPick: (mods: { shift: boolean }) => void
  className?: string
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed && !checked ? 'mixed' : checked}
      aria-label={label}
      data-slot="row-check"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPick({ shift: e.shiftKey })
      }}
      className={`flex size-7 shrink-0 items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:size-11 ${className}`}
    >
      <span
        className={`flex size-5 items-center justify-center rounded border ${checked || mixed ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}`}
      >
        {checked ? (
          <Check className="size-3.5" strokeWidth={3} />
        ) : mixed ? (
          <Minus className="size-3.5" strokeWidth={3} />
        ) : null}
      </span>
    </button>
  )
}
