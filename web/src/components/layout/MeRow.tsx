import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { LucideIcon } from 'lucide-react'

// A row of "Me": an icon (or a picture), its words, and what stands at its end. It leads to an address, or does something.
const ROW =
  'relative flex min-h-row w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left outline-none transition-colors duration-150 hover:bg-muted/70 active:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50'

export function MeRow({
  Icon,
  mark,
  label,
  note,
  end,
  strong,
  current,
  to,
  onClick,
  ...props
}: {
  Icon?: LucideIcon
  mark?: ReactNode
  label: string
  // A second, smaller line.
  note?: string
  end?: ReactNode
  strong?: boolean
  // The one of its group that is in use.
  current?: boolean
  to?: string
  onClick?: () => void
  onFocus?: () => void
  onPointerEnter?: () => void
}) {
  const inner = (
    <>
      {(mark || Icon) && (
        <span className="flex min-w-6 shrink-0 items-center justify-center text-muted-foreground">
          {mark ?? (Icon && <Icon aria-hidden="true" className="size-[1.125rem]" />)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[0.9375rem]/5 ${current || strong ? 'font-medium' : ''}`}>{label}</span>
        {note && <span className="block truncate text-xs/4 text-muted-foreground">{note}</span>}
      </span>
      {end}
    </>
  )
  return to !== undefined ? (
    <Link to={to} onClick={onClick} aria-current={current ? 'true' : undefined} className={ROW} {...props}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-current={current ? 'true' : undefined} className={ROW} {...props}>
      {inner}
    </button>
  )
}
