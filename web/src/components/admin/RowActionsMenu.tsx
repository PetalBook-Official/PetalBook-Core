import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Ellipsis } from 'lucide-react'
import { rowMenuTrigger } from '@/components/ui/data-table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tc } from '@/i18n/console'

export interface MenuAction {
  label: string
  icon?: ReactNode
  onSelect?: () => void
  // Goes to a page (a link) instead of doing something.
  href?: string
  // A one-way or destructive action: drawn in the danger color.
  danger?: boolean
  disabled?: boolean
  // A rule is drawn above it.
  separated?: boolean
  // Hidden (a permission the person does not hold).
  hidden?: boolean
}

// The "⋯" menu at the end of a list row (and of a phone's card): every action that changes or removes something goes
// here, where a click is a deliberate choice. `label` names the row for a screen reader.
export function RowActionsMenu({
  label,
  actions,
  width = 'min-w-44',
}: {
  label: string
  actions: readonly MenuAction[]
  // A wider menu, for words that would break badly at the usual width.
  width?: string
}) {
  const shown = actions.filter((a) => !a.hidden)
  if (shown.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={label} title={tc.lists.more} className={rowMenuTrigger}>
        <Ellipsis className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={width}>
        {shown.map((a, i) => (
          <div key={i}>
            {a.separated && i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem
              className={`min-h-10 ${a.danger ? 'text-danger-text' : ''}`}
              disabled={a.disabled}
              onClick={a.onSelect}
              render={a.href ? <Link to={a.href} /> : undefined}
            >
              {a.icon}
              {a.label}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
