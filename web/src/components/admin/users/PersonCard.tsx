import type { ReactNode } from 'react'
import { useId } from 'react'
import { Panel } from '../Panel'

// A block of a person's page: the shared panel frame with a header (the title, a line under it, and the block's actions
// at the right) and the rows under it, divided by hairlines. A row of settings is a `SettingsRow` in a `div.px-4`, a row
// of a list is an `li.px-4` of a `ul.divide-y`; the card divides what stands side by side in its body.
export function PersonCard({
  title,
  description,
  action,
  id,
  children,
}: {
  title: string
  description?: string
  // What can be done to the block as a whole (edit, end all).
  action?: ReactNode
  id?: string
  children: ReactNode
}) {
  const auto = useId()
  const headingId = id ?? auto
  return (
    <Panel aria-labelledby={headingId} data-slot="person-card" className="overflow-hidden">
      <header className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2">
        <div className="min-w-0 flex-1 basis-48">
          <h3 id={headingId} className="text-sm font-semibold">
            {title}
          </h3>
          {description && <p className="mt-0.5 text-xs break-words text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </header>
      <div className="grid min-w-0 grid-cols-1 divide-y divide-border/60">{children}</div>
    </Panel>
  )
}

// A free line or block in a card's body, with the card's own padding.
export function CardBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 px-4 py-3 ${className}`}>{children}</div>
}

// The settings rows of a card.
export function CardRows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-border/60 px-4">{children}</div>
}
