import { CircleHelp } from 'lucide-react'
import { useAtOpening } from '@/components/ui/atOpening'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { to } from '@/i18n/onboard'
import { adminPreload, preloadAdmin } from '@/lib/preload'
import { useHelpItems } from './useHelpItems'

// The help menu: where the tour is opened again, and the steps of connecting one's own repository.
export function HelpMenu() {
  const known = useHelpItems()
  const [items, held] = useAtOpening(known)
  if (known.length === 0) return null
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        held(open)
        if (open && known.some((i) => i.key === 'admin')) void preloadAdmin()
      }}
    >
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={to.help.label} title={to.help.label} />}
      >
        <CircleHelp className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-56">
        {items.map(({ key, label, Icon, run, href }) => (
          <DropdownMenuItem
            key={key}
            onClick={run}
            render={href ? <a href={href} target="_blank" rel="noreferrer" /> : undefined}
            {...(key === 'admin' ? adminPreload : {})}
          >
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
