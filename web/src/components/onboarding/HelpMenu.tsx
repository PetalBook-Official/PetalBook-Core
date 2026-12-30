import { useState } from 'react'
import { CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { to } from '@/i18n/onboard'
import { adminPreload, preloadAdmin } from '@/lib/preload'
import { useItemsWhileClosed } from '@/lib/known'
import { LinkIcon } from '@/components/links/LinkIcon'
import { useSiteLinks } from '@/components/links/useSiteLinks'
import { useHelpItems } from './useHelpItems'

// The help menu: the help center where the site has one, where the tour is opened again, and the steps of connecting one's own repository.
export function HelpMenu() {
  const [open, setOpen] = useState(false)
  const items = useItemsWhileClosed(open, useHelpItems())
  const center = useItemsWhileClosed(
    open,
    useSiteLinks().filter((l) => l.link.kind === 'help'),
  )
  if (items.length === 0) return null
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(now) => {
        setOpen(now)
        if (now && items.some((i) => i.key === 'admin')) preloadAdmin()
      }}
    >
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={to.help.label} title={to.help.label} />}
      >
        <CircleHelp className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="max-w-80 min-w-56">
        {center.map(({ key, link, label, href }) => (
          <DropdownMenuItem key={key} render={<a href={href} target="_blank" rel="noreferrer" />}>
            <LinkIcon link={link} />
            <span className="truncate">{label}</span>
          </DropdownMenuItem>
        ))}
        {items.map(({ key, label, Icon, run }) => (
          <DropdownMenuItem key={key} onClick={run} {...(key === 'admin' ? adminPreload : {})}>
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
