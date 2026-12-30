import type { ReactNode } from 'react'
import { CircleHelp, Ellipsis } from 'lucide-react'
import { cn } from 'cn'
import type { SiteLink, SiteLinkPlace } from '@/api/types'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { fewLinks } from '@/lib/fewLinks'
import { linkHref, linkName } from '@/lib/siteLinks'
import { useAuthTenant } from '@/pages/auth/authTenant'
import { to } from '@/i18n/onboard'
import { tnav } from '@/i18n/nav'
import { LinkIcon } from './LinkIcon'
import { LinkMenuItems } from './LinkMenuItems'
import { IconLink, iconLinks, newTab } from './iconLinks'

// Named links beside each other before the others wait behind one more.
const NAMES_SHOWN = 3
// The buttons one row holds in the narrowest window (320px), with those that stand there already.
const ROW_HOLDS = 6
const NAMED = 'max-w-48 text-muted-foreground'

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
  // (The content rules without an address are the app's own page, of the organization the page is for.)
  const tenant = useAuthTenant()
  const entry = (l: SiteLink) => ({ key: l.id, link: l, label: linkName(l), href: linkHref(l, tenant) })
  const here = links.filter((l) => l.places[place])
  const names = fewLinks(
    here.filter((l) => l.places[place] !== 'icon'),
    NAMES_SHOWN,
  )
  const icons = here.filter((l) => l.places[place] === 'icon')
  const fallback = contact && !links.some((l) => l.kind === 'help') ? contact : ''
  if (lead.length === 0 && here.length === 0 && !fallback) return null
  return (
    <div data-slot="site-foot" className="flex flex-col items-center">
      <Rows
        as="div"
        className="flex max-w-3xl flex-wrap items-center justify-center gap-x-1 px-4 pt-4 empty:hidden pointer-coarse:gap-x-3 pointer-coarse:gap-y-2"
        data-slot="auth-links"
      >
        {names.first.map(entry).map(({ key, link: l, href }) => (
          <a
            key={key}
            href={href}
            target={newTab(href)}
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
        {iconLinks(icons.map(entry), ROW_HOLDS - lead.length - (fallback ? 1 : 0) - 1, iconClass)}
      </Rows>
    </div>
  )
}
