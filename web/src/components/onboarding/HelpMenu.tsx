import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { to } from '@/i18n/onboard'
import { useHelpItems } from './useHelpItems'

// The help menu: where the tour is opened again, and the steps of connecting one's own repository.
export function HelpMenu() {
  const items = useHelpItems()
  if (items.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={to.help.label} title={to.help.label} />}
      >
        <CircleHelp className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-56">
        {items.map(({ key, label, Icon, run }) => (
          <DropdownMenuItem key={key} onClick={run}>
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
