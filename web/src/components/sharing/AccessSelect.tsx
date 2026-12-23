// The one choice of what everyone in the organization may do: a field that opens a short list. A choice that cannot be
// picked stays in the list and says why under its name (a native select cannot).

import { ChevronDown, Eye, Lock, PencilLine } from 'lucide-react'
import type { SharingAccess } from '@/api/types'
import { Spinner } from '@/components/common'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'

export const ACCESS_ICON = { none: Lock, read: Eye, edit: PencilLine } as const

export const accessLabel = (access: SharingAccess, org: string) => (access === 'none' ? tsh.none : tsh[access](org))

export function AccessSelect({
  value,
  org,
  choices = ['none', 'read', 'edit'],
  reason,
  onChange,
  busy = false,
  describedBy,
  label = tsh.access,
}: {
  value: SharingAccess
  org: string
  choices?: readonly SharingAccess[]
  // Why a choice cannot be picked; undefined: it can.
  reason?: (access: SharingAccess) => string | undefined
  onChange: (access: SharingAccess) => void
  busy?: boolean
  describedBy?: string
  label?: string
}) {
  const Icon = ACCESS_ICON[value]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="access-select"
        aria-label={t.fmt.labeled(label, accessLabel(value, org))}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        disabled={busy}
        className="flex min-h-9 touch-hit-y w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-2.5 py-1.5 text-left text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted/50 disabled:opacity-70 dark:bg-input/30"
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span key={value} className="pb-fade min-w-0 flex-1 break-words">
          {accessLabel(value, org)}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => v !== value && onChange(v as SharingAccess)}>
          {choices.map((a) => {
            const why = reason?.(a)
            const Mark = ACCESS_ICON[a]
            return (
              <DropdownMenuRadioItem
                key={a}
                value={a}
                closeOnClick
                disabled={why !== undefined}
                // The reason is read and seen at full strength; the choice alone is dimmed.
                className="min-h-9 items-start gap-2 py-2 data-disabled:opacity-100"
              >
                <Mark
                  aria-hidden="true"
                  className={`mt-0.5 text-muted-foreground ${why === undefined ? '' : 'opacity-50'}`}
                />
                <span className="min-w-0 flex-1 break-words">
                  <span className={why === undefined ? '' : 'opacity-50'}>{accessLabel(a, org)}</span>
                  {why !== undefined && <span className="block text-xs text-muted-foreground">{why}</span>}
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
