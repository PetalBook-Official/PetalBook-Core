import { CircleHelp } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import type { SiteLink } from '@/api/types'
import { LinkIcon } from '@/components/links/LinkIcon'
import { linkName } from '@/lib/siteLinks'
import { to } from '@/i18n/onboard'
import { cn } from '@/lib/utils'

// A "?" that leads out of the app to help, next to the language and theme buttons and made as they are. A link, since it
// opens a page (or, for a mail address, the mail program, which needs no tab of its own). The site's help center (`link`) has
// the name and the icon the administrators gave it.
export function HelpLink({ href, link, className }: { href: string; link?: SiteLink; className?: string }) {
  const name = link ? linkName(link) : to.help.label
  return (
    <a
      data-slot="help-link"
      href={href}
      target={href.startsWith('mailto:') ? undefined : '_blank'}
      rel="noreferrer"
      aria-label={name}
      title={name}
      className={cn(buttonVariants({ variant: 'ghost', size: 'icon', className }))}
    >
      {link?.icon ? <LinkIcon link={link} /> : <CircleHelp className="size-4" />}
    </a>
  )
}
