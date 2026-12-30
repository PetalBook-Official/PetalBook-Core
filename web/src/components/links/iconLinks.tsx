import { useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { cn } from 'cn'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { fewLinks } from '@/lib/fewLinks'
import { useItemsWhileClosed } from '@/lib/known'
import { tnav } from '@/i18n/nav'
import { LinkIcon } from './LinkIcon'
import { LinkMenuItems } from './LinkMenuItems'
import type { LinkEntry } from './useSiteLinks'

export const newTab = (href: string) => (href.startsWith('mailto:') ? undefined : '_blank')

// A link that is an icon alone, made as an icon button; its name is what it is called and its tooltip.
export function IconLink({
  href,
  name,
  icon,
  className,
}: {
  href: string
  name: string
  icon: ReactNode
  className?: string
}) {
  return (
    <a
      href={href}
      target={newTab(href)}
      rel="noreferrer"
      aria-label={name}
      title={name}
      className={cn(buttonVariants({ variant: 'ghost', size: 'icon', className }))}
    >
      {icon}
    </a>
  )
}

/**
 * Links as a row of icon buttons, at the foot of a page or of the sidebar: `most` of them, or one more where that is all
 * of them, and the others behind a button at the end. The buttons themselves, to stand among those of the row.
 */
export function iconLinks(links: readonly LinkEntry[], most: number, className?: string): ReactNode[] {
  const { first, rest } = fewLinks(links, most)
  return [
    ...first.map(({ key, link, label, href }) => (
      <IconLink key={key} href={href} name={label} icon={<LinkIcon link={link} />} className={className} />
    )),
    ...(rest.length > 0 ? [<More key="more" links={rest} className={className} />] : []),
  ]
}

function More({ links, className }: { links: readonly LinkEntry[]; className?: string }) {
  // Nothing comes into the menu while it is open.
  const [open, setOpen] = useState(false)
  const held = useItemsWhileClosed(open, [...links])
  return (
    <div>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className={className}
              aria-label={tnav.moreLinks}
              title={tnav.moreLinks}
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="max-w-80 min-w-48">
          <LinkMenuItems links={held} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
