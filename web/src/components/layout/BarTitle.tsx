import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

// The name of a page in the top bar: its icon, the one the sidebar has for it, and its name. It says which page this is;
// which space it is in is said at the head of the sidebar. `behindBack`: on a phone the bar has a way back before the
// name, and two icons side by side would read as two buttons, so the page's own is left out there.
export function BarTitle({
  icon: Icon,
  behindBack,
  children,
}: {
  icon: LucideIcon
  behindBack?: boolean
  children: ReactNode
}) {
  return (
    <>
      <Icon
        aria-hidden="true"
        data-slot="bar-icon"
        className={`size-4 shrink-0 text-muted-foreground ${behindBack ? 'max-md:hidden' : ''}`}
      />
      <h1 className="truncate text-sm font-medium">{children}</h1>
    </>
  )
}
