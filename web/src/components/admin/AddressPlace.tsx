import type { AuditPlace, PlaceSource as Source } from '@/api/types'
import { attribution, placeParts, placeText, type Attribution } from '@/lib/ipPlace'
import { cn } from 'cn'

// An address and where it is, on one line: the list stays calm, so the place is muted and cut where it is long (the whole
// of it is in the title, and in the drawer). The city and region are cut before the country. The outer line has the row's
// text size, so that the small texts share the baseline of the other cells.
export function AddressPlace({ ip, place }: { ip: string; place?: AuditPlace }) {
  const where = place ? placeText(place) : ''
  const parts = place ? placeParts(place) : null
  return (
    <span className="block min-w-0 text-sm leading-5" data-slot="address-place">
      <span className="inline-flex max-w-full items-baseline gap-2">
        <span className="font-mono text-xs whitespace-nowrap">{ip}</span>
        {parts && where && (
          <span className="flex max-w-56 min-w-0 text-xs text-muted-foreground" title={where} data-slot="place">
            <span className="min-w-0 truncate">{parts.head}</span>
            {parts.country && <span className="max-w-full shrink-0 truncate">, {parts.country}</span>}
          </span>
        )}
      </span>
    </span>
  )
}

// The line the source of the places asks for, shown near them.
export function PlaceSource({
  source,
  credit,
  className,
}: {
  source: Source | null | undefined
  credit?: string
  className?: string
}) {
  return <AttributionLine line={attribution(source, credit)} className={className} slot="place-source" />
}

// A line a source asks for, with its link where it has one; a line an administrator wrote has none.
export function AttributionLine({
  line,
  className,
  slot,
}: {
  line: Attribution | null
  className?: string
  slot: string
}) {
  if (!line) return null
  const [before, after] = line.href ? line.text.split(line.link) : [line.text, '']
  return (
    <p className={cn('text-xs break-words text-muted-foreground', className)} data-slot={slot}>
      {before}
      {line.href && (
        <a
          href={line.href}
          target="_blank"
          rel="noopener noreferrer"
          className="touch-hit-y rounded-sm underline underline-offset-4 outline-none [overflow-wrap:anywhere] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {line.link}
        </a>
      )}
      {after}
    </p>
  )
}
