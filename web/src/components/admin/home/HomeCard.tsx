import type { ReactNode } from 'react'
import { CircleCheck } from 'lucide-react'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { Panel } from '../Panel'

// A block of the home, in the style of the other administration pages: a bordered card with a small header row (the
// title, an optional "?" and, at the right, a link) over the body. The body is a named container, so what is inside
// follows the width of the card and not that of the page, and it takes the height that a taller card beside it gives.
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
    <Panel aria-labelledby={id} data-slot={slot} className="flex flex-col overflow-hidden">
      <header className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-4 py-1">
        <h2 id={id} className="min-w-0 text-sm font-semibold">
          {title}
        </h2>
        {help && <HelpPopover>{help}</HelpPopover>}
        {action && <div className="ml-auto flex min-w-0 items-center">{action}</div>}
      </header>
      <div className={`@container/body grid min-w-0 flex-1 ${flush ? '' : 'gap-4 p-4'}`}>{children}</div>
    </Panel>
  )
}

// A block that has nothing to tell: one line across the page in place of a card, so that no empty card stands beside a
// full one.
export function QuietCard({
  id,
  slot,
  title,
  text,
  help,
  action,
}: {
  id: string
  slot: string
  // Of the block, for who does not see the page: the line says the rest.
  title: string
  text: string
  help?: ReactNode
  action?: ReactNode
}) {
  return (
    <Panel
      aria-labelledby={id}
      data-slot={slot}
      data-quiet=""
      className="flex min-h-12 flex-wrap items-center gap-x-2 px-4 py-1"
    >
      <h2 id={id} className="sr-only">
        {title}
      </h2>
      <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
        <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
        <span className="min-w-0 break-words">{text}</span>
      </p>
      {help && <HelpPopover>{help}</HelpPopover>}
      {action && <div className="ml-auto flex min-w-0 items-center">{action}</div>}
    </Panel>
  )
}

// The rows of the home's lists: the name at the left and its facts at the right, or under it where the card is narrow.
// Every list has at most as many, so that two cards side by side are equally full.
export const LIST_ROWS = 5
export const homeList = 'grid min-w-0 content-start gap-0.5 p-2'
export const homeRow =
  'flex min-h-11 min-w-0 flex-col justify-center gap-x-4 rounded-md px-2 py-1.5 text-sm @min-[26rem]/body:flex-row @min-[26rem]/body:items-center @min-[26rem]/body:justify-between pointer-fine:md:min-h-9'
// The facts: at the right, their share of the row kept beside a long name.
export const homeFacts =
  'min-w-0 text-xs break-words text-muted-foreground tabular-nums @min-[26rem]/body:max-w-[60%] @min-[26rem]/body:shrink-0 @min-[26rem]/body:text-right'

// The link at the right of a card's header.
export const cardLinkClass =
  'inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 md:min-h-9'
