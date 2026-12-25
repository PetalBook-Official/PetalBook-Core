import { useRef } from 'react'
import { Link } from 'react-router'
import { scrollFadeClass, useScrollCurrentIntoView, useScrollFade } from '@/components/ui/scroll-fade'
import { goLevel } from '@/lib/pageMotion'
import { tc } from '@/i18n/console'

// The pages of a section (or of a tenant) along the top of an administration page: a horizontal strip that scrolls
// without a scrollbar and fades at the edges that have more.
export function AdminTabs({
  tabs,
  active,
  label = tc.tabsLabel,
  replace,
}: {
  tabs: { key: string; label: string; to: string; preload?: () => void }[]
  active: string | undefined
  label?: string
  // The links replace the entry of the history instead of adding one (tabs inside a page, not pages of their own).
  replace?: boolean
}) {
  const fadeRef = useRef<HTMLElement>(null)
  useScrollFade(fadeRef)
  useScrollCurrentIntoView(fadeRef)
  return (
    <nav ref={fadeRef} aria-label={label} className={`${scrollFadeClass} -mx-4 px-4 md:mx-0 md:px-0`}>
      <ul className="flex min-w-max gap-1 border-b md:min-w-0 md:flex-wrap">
        {tabs.map((x) => (
          <li key={x.key}>
            <Link
              to={x.to}
              replace={replace}
              // One tab is as deep as another.
              onClick={goLevel}
              onPointerEnter={x.preload}
              onPointerDown={x.preload}
              onFocus={x.preload}
              aria-current={x.key === active ? 'page' : undefined}
              className={`relative flex h-11 items-center px-3 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${x.key === active ? 'font-medium text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {x.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
