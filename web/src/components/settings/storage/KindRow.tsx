import type { ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Swap } from '@/components/ui/motion'
import type { Kind } from '@/lib/deviceStorage'
import { percent } from './Ring'
import { HUES, LABELS, NOTES } from './kinds'
import { SizeText } from './SpaceList'

// One kind: its color (a tick where it can be cleared, else a dot), its name, its part of the total and its size.
export function KindRow({
  kind,
  total,
  ticked,
  onTick,
  note = NOTES[kind.id]?.(),
  action,
}: {
  kind: Kind
  // Of what the ring shows; 0 where no part is said.
  total: number
  ticked?: boolean
  onTick?: (on: boolean) => void
  // In the place of the kind's own.
  note?: string
  // A button for this kind alone, after its size.
  action?: ReactNode
}) {
  const known = typeof kind.size === 'number'
  const part = known && total > 0 && ticked !== false ? percent(kind.size as number, total) : ''
  const Tag = onTick ? 'label' : 'div'
  return (
    <li data-kind={kind.id}>
      <Tag
        className={`flex min-h-9 w-full items-center gap-3 py-1 pointer-coarse:min-h-row ${Tag === 'label' ? 'cursor-pointer' : ''}`}
      >
        {Tag === 'label' ? (
          <Checkbox disc={HUES[kind.id].color} checked={ticked} onChange={(e) => onTick!(e.target.checked)} />
        ) : (
          <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
            <span className={`size-3 rounded-full ${HUES[kind.id].line}`} />
          </span>
        )}
        <span className="min-w-0 flex-1 text-sm break-words">
          {LABELS[kind.id]()}
          {part && (
            <span data-slot="kind-part" className="ml-1.5 text-xs font-medium text-muted-foreground tabular-nums">
              {part}
            </span>
          )}
          {note && (
            <span data-slot="kind-note" className="block text-xs text-muted-foreground">
              <Swap on={note}>{note}</Swap>
            </span>
          )}
        </span>
        <SizeText size={kind.size} />
        {action}
      </Tag>
    </li>
  )
}
