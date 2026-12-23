import type { RefObject } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useIsMobile } from '@/hooks/use-mobile'
import { BarPageTitle } from './BarPageTitle'

// The name of a page in the top bar: its icon, the one the sidebar has for it, and its name. It says which page this is;
// which space it is in is said at the head of the sidebar. `of` is the big title the page has over its list on a phone
// (PageHeading): there the bar has the name only once that has scrolled away.
export function BarTitle({
  icon: Icon,
  of,
  children,
}: {
  icon: LucideIcon
  of?: RefObject<HTMLElement | null>
  children: string
}) {
  const phone = useIsMobile()
  if (phone && of) return <BarPageTitle of={of} text={children} />
  return (
    <>
      <Icon aria-hidden="true" data-slot="bar-icon" className="size-4 shrink-0 text-muted-foreground" />
      <h1 className="truncate text-sm font-medium">{children}</h1>
    </>
  )
}
