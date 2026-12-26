// The role of a person or a group in a row, as words that open the choices: in the Share dialog and in a space's settings.

import { useState } from 'react'
import { ChevronDown, Crown, Eye, PencilLine, UserCog, UserMinus, type LucideIcon } from 'lucide-react'
import type { Permission, RoleRef, SpaceRole } from '@/api/types'
import { Spinner } from '@/components/common'
import type { useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { spaceRoleName } from '@/lib/roleNames'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { tsh } from '@/i18n/sharing'

// The same marks as in the access of a page (sharing/general); a role the organization made has one of its own.
const MARKS: Record<SpaceRole, LucideIcon> = { owner: Crown, editor: PencilLine, viewer: Eye }
export const markOf = (role: string): LucideIcon => (Object.hasOwn(MARKS, role) ? MARKS[role as SpaceRole] : UserCog)

export function RoleMenu({
  label,
  returnTo,
  role,
  roleName,
  permissions,
  picker,
  busy,
  onChange,
  onRemove,
}: {
  // Whose role it is, for a screen reader; what it is now is added.
  label: string
  // Where the focus comes back to (`data-return`).
  returnTo?: string
  role: RoleRef
  // The name the server says for a custom role held.
  roleName?: string
  permissions: readonly Permission[]
  picker: ReturnType<typeof useSpaceRoleChoices>
  // A change is on its way: nothing opens, and the focus stays.
  busy: boolean
  onChange: (role: RoleRef) => void
  // Without it the row has a menu of its own for that.
  onRemove?: () => void
}) {
  const [open, setOpen] = useState(false)
  const now = spaceRoleName(role, permissions, picker.names, roleName)
  return (
    <DropdownMenu open={open && !busy} onOpenChange={(o) => setOpen(o && !busy)}>
      <DropdownMenuTrigger
        data-slot="role-menu"
        data-return={returnTo}
        aria-label={t.fmt.labeled(label, now)}
        aria-busy={busy || undefined}
        className={`flex min-h-8 max-w-[45%] shrink-0 touch-hit-y items-center gap-1 rounded-md px-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted ${onRemove ? '-mr-2' : ''}`}
      >
        <span key={now} className="pb-fade min-w-0 truncate">
          {now}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-[min(18rem,var(--available-width))] min-w-40">
        <DropdownMenuRadioGroup value={role} onValueChange={(v: string) => v !== role && onChange(v)}>
          {picker.options.map((o) => {
            const Mark = markOf(o.value)
            return (
              <DropdownMenuRadioItem
                key={o.value}
                value={o.value}
                closeOnClick
                disabled={o.disabled && o.value !== role}
                className="min-h-8 data-disabled:opacity-100"
              >
                <Mark aria-hidden="true" className={`text-muted-foreground ${o.disabled ? 'opacity-50' : ''}`} />
                <span className="min-w-0 flex-1 break-words">
                  <span className={o.disabled ? 'opacity-50' : ''}>{o.label}</span>
                  {o.disabled && <span className="block text-xs text-muted-foreground">{tr.space.notAssignable}</span>}
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className="min-h-8" onClick={onRemove}>
              <UserMinus aria-hidden="true" />
              {tsh.removeRow}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
