import type { ReactNode } from 'react'
import { LogOut } from 'lucide-react'
import type { Client } from '@/api/types'
import { Button } from '@/components/ui/button'
import { clientName, deviceOf } from '@/lib/clientInfo'
import { CARD_EDGE } from '@/lib/density'

// What a sign-in is called: its client's name, else what its user agent says.
export const sessionName = (s: { client?: Client | null; userAgent: string }, unknown: string) =>
  clientName(s.client) || deviceOf(s.userAgent) || unknown

// One sign-in in a list of them: the person's own, and a person's page of the administration.
export function SessionRow({
  id,
  name,
  title,
  badges,
  detail,
  endLabel,
  endFor,
  onEnd,
  compact = false,
}: {
  id: string
  name: string
  // The user agent, for who has to know more than the name says.
  title?: string
  badges?: ReactNode
  detail: ReactNode
  endLabel: string
  endFor: string
  onEnd: () => void
  // The button stays beside the words however narrow the row, and on a narrow screen is its icon alone.
  compact?: boolean
}) {
  return (
    <li
      className={`flex min-w-0 ${compact ? '' : 'flex-wrap'} items-center gap-x-4 gap-y-2 px-4 py-2.5 transition-colors hover:bg-muted/40 ${CARD_EDGE}`}
      data-session={id}
    >
      <div className={`min-w-0 flex-1 ${compact ? '' : 'basis-56'}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 truncate text-sm font-medium" title={title || name}>
            {name}
          </span>
          {badges}
        </div>
        <div className="text-xs break-words text-muted-foreground">{detail}</div>
      </div>
      <Button type="button" variant="outline" className="shrink-0" aria-label={endFor} onClick={onEnd}>
        <LogOut aria-hidden="true" />
        <span className={compact ? 'max-md:sr-only' : ''}>{endLabel}</span>
      </Button>
    </li>
  )
}
