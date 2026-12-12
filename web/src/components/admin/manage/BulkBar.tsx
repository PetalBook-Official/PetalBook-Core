import { useEffect } from 'react'
import {
  ArrowRightLeft,
  Ban,
  CircleCheck,
  Download,
  HardDrive,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ConfirmAction } from '@/api/types'
import { tg } from '@/i18n/manage'
import { tapTarget } from './shared'

const ICONS: Record<ConfirmAction, LucideIcon> = {
  delete_spaces: Trash2,
  delete_users: Trash2,
  purge: Trash2,
  restore: RotateCcw,
  evict: HardDrive,
  pin: Pin,
  unpin: PinOff,
  disable_spaces: Ban,
  enable_spaces: CircleCheck,
  disable_users: Ban,
  enable_users: CircleCheck,
  export: Download,
  move_storage: ArrowRightLeft,
}

// The actions on what is ticked in a list: a bar that floats at the bottom of the screen while the rows scroll (it is
// sticky inside the list, so it never covers what is below the list), with the count, the actions and a way to clear the
// ticks. It keeps clear of the home indicator of a phone.
export function BulkBar({
  count,
  actions,
  onAction,
  onClear,
}: {
  count: number
  actions: ConfirmAction[]
  onAction: (a: ConfirmAction) => void
  onClear: () => void
}) {
  const shown = count > 0
  // While the bar is up, a toast is lifted above it (index.css): it would cover the bar's buttons on a phone.
  useEffect(() => {
    if (!shown) return
    document.documentElement.setAttribute('data-bulk-bar', '')
    return () => document.documentElement.removeAttribute('data-bulk-bar')
  }, [shown])
  if (!shown) return null
  return (
    <div
      role="toolbar"
      aria-label={tg.bulk.selected(count)}
      data-slot="bulk-bar"
      className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex w-max max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border bg-popover p-1.5 pl-3 text-popover-foreground shadow-lg ring-1 ring-foreground/5"
    >
      <span className="pr-1 text-sm font-medium" aria-live="polite">
        {tg.bulk.selected(count)}
      </span>
      {actions.map((a) => {
        const Icon = ICONS[a]
        const danger = a.startsWith('delete') || a === 'purge'
        return (
          <Button
            className={`${tapTarget} ${danger ? 'text-danger-text hover:bg-danger-soft hover:text-danger-text' : ''}`}
            key={a}
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onAction(a)}
          >
            <Icon aria-hidden="true" />
            {tg.bulk.actions[a]}
          </Button>
        )
      })}
      <Button className={tapTarget} type="button" size="sm" variant="ghost" onClick={onClear}>
        <X aria-hidden="true" />
        {tg.bulk.clear}
      </Button>
    </div>
  )
}
