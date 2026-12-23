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
}) {
  return (
    <li
      className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 transition-colors hover:bg-muted/40 ${CARD_EDGE}`}
      data-session={id}
    >
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 text-sm font-medium break-words" title={title || undefined}>
            {name}
          </span>
          {badges}
        </div>
        <div className="text-xs break-words text-muted-foreground">{detail}</div>
      </div>
      <Button type="button" variant="outline" aria-label={endFor} onClick={onEnd}>
        <LogOut aria-hidden="true" />
        {endLabel}
      </Button>
    </li>
  )
}
