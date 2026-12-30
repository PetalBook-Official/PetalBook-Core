import { useState } from 'react'
import { CircleHelp, Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { to } from '@/i18n/onboard'
import { adminPreload, preloadAdmin } from '@/lib/preload'
import { useItemsWhileClosed } from '@/lib/known'
import { fewLinks } from '@/lib/fewLinks'
import { tnav } from '@/i18n/nav'
import { LinkMenuItems } from '@/components/links/LinkMenuItems'
import { useSiteLinks } from '@/components/links/useSiteLinks'
import { useHelpItems } from './useHelpItems'

// The site's links that stand in the menu itself; the others are behind one entry.
const LINKS_SHOWN = 5

// The help menu: the site's links that are for it (the help center among them), where the tour is opened again, and the steps of connecting one's own repository.
export function HelpMenu() {
  const [open, setOpen] = useState(false)
  const items = useItemsWhileClosed(open, useHelpItems())
  const links = fewLinks(useItemsWhileClosed(open, useSiteLinks('help')), LINKS_SHOWN)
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
        <LinkMenuItems links={links.first} />
        {links.rest.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Ellipsis />
              {tnav.moreLinks}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-w-80">
              <LinkMenuItems links={links.rest} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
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
