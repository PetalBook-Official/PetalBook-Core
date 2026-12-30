import type { ReactNode } from 'react'
import { CircleHelp, Ellipsis } from 'lucide-react'
import { cn } from 'cn'
import type { SiteLink, SiteLinkPlace } from '@/api/types'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { fewLinks } from '@/lib/fewLinks'
import { linkName } from '@/lib/siteLinks'
import { to } from '@/i18n/onboard'
import { tnav } from '@/i18n/nav'
import { LinkIcon } from './LinkIcon'
import { LinkMenuItems } from './LinkMenuItems'

// Named links beside each other before the others wait behind one more.
const NAMES_SHOWN = 3
// The buttons one row holds in the narrowest window (320px), with those that stand there already.
const ROW_HOLDS = 6
const NAMED = 'max-w-48 text-muted-foreground'

const entry = (l: SiteLink) => ({ key: l.id, link: l, label: linkName(l), href: l.url })
const newTab = (href: string) => (href.startsWith('mailto:') ? undefined : '_blank')

// The foot of a page before the app: the links with a name in lines, under them one row of buttons, with what the page
// puts there first (`lead`: language and theme) and then the links that are an icon alone. That row never becomes two.
export function SiteFoot({
  links,
  place,
  lead = [],
  contact,
  iconClass,
}: {
  // The links as the reader was told them; those of `place` are drawn.
  links: readonly SiteLink[]
  place: SiteLinkPlace
  lead?: ReactNode[]
  // Stands for the help center while the site has none: the address of the administrators.
  contact?: string
  // The size of the buttons the page puts in `lead`, for those of the links beside them.
  iconClass?: string
}) {
  const here = links.filter((l) => l.places[place])
  const names = fewLinks(
    here.filter((l) => l.places[place] !== 'icon'),
    NAMES_SHOWN,
  )
  const icons = here.filter((l) => l.places[place] === 'icon')
  const fallback = contact && !links.some((l) => l.kind === 'help') ? contact : ''
  const { first, rest } = fewLinks(icons, ROW_HOLDS - lead.length - (fallback ? 1 : 0) - 1)
  if (lead.length === 0 && here.length === 0 && !fallback) return null
  return (
    <div data-slot="site-foot" className="flex flex-col items-center">
      <Rows
        as="div"
        className="flex max-w-3xl flex-wrap items-center justify-center gap-x-1 px-4 pt-4 empty:hidden pointer-coarse:gap-x-3 pointer-coarse:gap-y-2"
        data-slot="auth-links"
      >
        {names.first.map((l) => (
          <a
            key={l.id}
            href={l.url}
            target={newTab(l.url)}
            rel="noreferrer"
            title={linkName(l)}
            className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), NAMED)}
          >
            <LinkIcon link={l} />
            <span className="truncate">{linkName(l)}</span>
          </a>
        ))}
        {names.rest.length > 0 && (
          <div key="more">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className={NAMED} />}>
                <Ellipsis aria-hidden="true" />
                {tnav.moreLinks}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" className="max-w-80 min-w-48">
                <LinkMenuItems links={names.rest.map(entry)} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </Rows>
      {/* (Rows: a link fades in when its address is known, and the others move over for it.) */}
      <Rows
        as="div"
        className="flex items-center justify-center gap-1 px-4 pt-2 pb-6 pointer-coarse:gap-3"
        data-slot="site-foot-icons"
      >
        {lead}
        {fallback && (
          <IconLink key="contact" href={fallback} name={to.help.label} icon={<CircleHelp />} className={iconClass} />
        )}
        {first.map((l) => (
          <IconLink key={l.id} href={l.url} name={linkName(l)} icon={<LinkIcon link={l} />} className={iconClass} />
        ))}
        {rest.length > 0 && (
          <div key="more">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className={iconClass}
                    aria-label={tnav.moreLinks}
                    title={tnav.moreLinks}
                  />
                }
              >
                <Ellipsis aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="max-w-80 min-w-48">
                <LinkMenuItems links={rest.map(entry)} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </Rows>
    </div>
  )
}

// A link that is an icon alone, made as the buttons beside it; its name is what it is called and its tooltip.
function IconLink({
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
