import type { ReactNode } from 'react'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { Panel } from '../Panel'

// A block of the home, in the style of the other administration pages: a bordered card with a small header row (the
// title, an optional "?" and, at the right, a link) over the body. The body is a named container, so what is inside
// follows the width of the card and not that of the page.
export function HomeCard({
  id,
  slot,
  title,
  help,
  action,
  flush,
  children,
}: {
  id: string
  slot: string
  title: string
  help?: ReactNode
  action?: ReactNode
  // The body has no padding of its own, for a card whose first block is a list that runs edge to edge: its parts bring
  // their own, so no empty band stands between the header and the list.
  flush?: boolean
  children: ReactNode
}) {
  return (
    <Panel aria-labelledby={id} data-slot={slot} className="overflow-hidden">
      <header className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-4 py-1">
        <h2 id={id} className="min-w-0 text-sm font-semibold">
          {title}
        </h2>
        {help && <HelpPopover>{help}</HelpPopover>}
        {action && <div className="ml-auto flex min-w-0 items-center">{action}</div>}
      </header>
      <div className={`@container/body grid min-w-0 ${flush ? '' : 'gap-4 p-4'}`}>{children}</div>
    </Panel>
  )
}

// The link at the right of a card's header.
export const cardLinkClass =
  'inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 md:min-h-9'
