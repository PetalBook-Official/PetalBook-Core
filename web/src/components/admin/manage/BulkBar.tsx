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
import { floatingBarClass, useBarPresence, useFloatingBar } from '@/components/ui/floating-bar'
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

// The actions on what is ticked in a list: a floating bar (ui/floating-bar) with the count, the actions and a way to
// clear the ticks.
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
  useFloatingBar(shown)
  // On its way out the bar still shows what it had, and nothing in it can be pressed.
  const bar = useBarPresence(shown, { count, actions })
  if (!bar.render) return null
  return (
    <div
      role="toolbar"
      aria-label={tg.bulk.selected(bar.last.count)}
      data-slot="bulk-bar"
      data-state={bar.state}
      inert={!shown}
      className={floatingBarClass}
    >
      <span className="pr-1 text-sm font-medium" aria-live="polite">
        {tg.bulk.selected(bar.last.count)}
      </span>
      {bar.last.actions.map((a) => {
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
