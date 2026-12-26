import type { AuditPlace, PlaceSource as Source } from '@/api/types'
import { attribution, placeText } from '@/lib/ipPlace'
import { cn } from 'cn'

// An address and where it is, on one line: the list stays calm, so the place is muted and cut where it is long (the whole
// of it is in the title, and in the drawer).
export function AddressPlace({ ip, place }: { ip: string; place?: AuditPlace }) {
  const where = place ? placeText(place) : ''
  return (
    <span className="flex min-w-0 items-baseline gap-2 leading-5" data-slot="address-place">
      <span className="font-mono text-xs whitespace-nowrap">{ip}</span>
      {where && (
        <span className="max-w-56 min-w-0 truncate text-xs text-muted-foreground" title={where} data-slot="place">
          {where}
        </span>
      )}
    </span>
  )
}

// The line the source of the places asks for, shown near them.
export function PlaceSource({ source, className }: { source: Source | null | undefined; className?: string }) {
  const line = attribution(source)
  if (!line) return null
  const [before, after] = line.text.split(line.link)
  return (
    <p className={cn('text-xs break-words text-muted-foreground', className)} data-slot="place-source">
      {before}
      <a
        href={line.href}
        target="_blank"
        rel="noopener noreferrer"
        className="touch-hit-y rounded-sm underline underline-offset-4 outline-none [overflow-wrap:anywhere] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {line.link}
      </a>
      {after}
    </p>
  )
}
