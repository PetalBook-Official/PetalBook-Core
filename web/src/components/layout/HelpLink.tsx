import { CircleHelp } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { to } from '@/i18n/onboard'
import { cn } from '@/lib/utils'

// A "?" that leads out of the app to help, next to the language and theme buttons and made as they are. A link, since it
// opens a page (or, for a mail address, the mail program, which needs no tab of its own).
export function HelpLink({ href, className }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target={href.startsWith('mailto:') ? undefined : '_blank'}
      rel="noreferrer"
      aria-label={to.help.label}
      className={cn(buttonVariants({ variant: 'ghost', size: 'icon', className }))}
    >
      <CircleHelp className="size-4" />
    </a>
  )
}
