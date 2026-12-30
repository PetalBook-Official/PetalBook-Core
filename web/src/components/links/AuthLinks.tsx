import { Ellipsis } from 'lucide-react'
import { cn } from 'cn'
import type { SiteLink } from '@/api/types'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { fewLinks } from '@/lib/fewLinks'
import { linkName } from '@/lib/siteLinks'
import { tnav } from '@/i18n/nav'
import { LinkIcon } from './LinkIcon'

const SHOWN = 3
const FACE = 'max-w-48 text-muted-foreground'

// The administrators' own links at the foot of the sign-in page: a few beside each other, the others in a menu.
export function AuthLinks({ links }: { links: readonly SiteLink[] }) {
  const { first, rest } = fewLinks(links, SHOWN)
  return (
    <Rows
      as="div"
      className="flex max-w-3xl flex-wrap items-center justify-center gap-x-1 pointer-coarse:gap-y-2 px-4 pt-4 empty:hidden"
      data-slot="auth-links"
    >
      {first.map((l) => (
        <a
          key={l.id}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          title={linkName(l)}
          className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), FACE)}
        >
          <LinkIcon link={l} />
          <span className="truncate">{linkName(l)}</span>
        </a>
      ))}
      {rest.length > 0 && (
        <div key="more">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className={FACE} />}>
              <Ellipsis aria-hidden="true" />
              {tnav.moreLinks}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top" className="max-w-80 min-w-48">
              {rest.map((l) => (
                <DropdownMenuItem key={l.id} render={<a href={l.url} target="_blank" rel="noreferrer" />}>
                  <LinkIcon link={l} />
                  <span className="truncate">{linkName(l)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </Rows>
  )
}
