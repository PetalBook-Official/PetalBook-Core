import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { LucideIcon } from 'lucide-react'
import { ROW, ROW_ONE, ROW_SECOND, ROW_TWO } from '@/lib/listRow'

// A row of "Me": an icon (or a picture), its words, and what stands at its end. It leads to an address, does something,
// or only says something: then it is no control.
const FACE = `${ROW} w-full py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50`

export function MeRow({
  Icon,
  mark,
  label,
  note,
  end,
  strong,
  current,
  to,
  href,
  onClick,
  two = !!note,
  under,
  ...props
}: {
  Icon?: LucideIcon
  mark?: ReactNode
  label: string
  // A second, smaller line.
  note?: string
  // As tall as one with such a line: every row of a list where one has it (lib/listRow).
  two?: boolean
  // Drawn under the words: a line that shows a size, not text.
  under?: ReactNode
  end?: ReactNode
  strong?: boolean
  // The one of its group that is in use.
  current?: boolean
  to?: string
  // An address outside the app, opened in a new tab.
  href?: string
  onClick?: () => void
  onFocus?: () => void
  'aria-haspopup'?: 'dialog'
  onPointerEnter?: () => void
  onPointerDown?: () => void
}) {
  const face = `${FACE} ${two ? ROW_TWO : ROW_ONE}`
  const inner = (
    <>
      {(mark || Icon) && (
        <span className="flex min-w-6 shrink-0 items-center justify-center text-muted-foreground">
          {mark ?? (Icon && <Icon aria-hidden="true" className="size-[1.125rem]" />)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[0.9375rem]/5 ${current || strong ? 'font-medium' : ''}`}>{label}</span>
        {note && <span className={`block ${ROW_SECOND}`}>{note}</span>}
        {under}
      </span>
      {end}
    </>
  )
  if (href !== undefined)
    return (
      <a href={href} target="_blank" rel="noreferrer" className={face}>
        {inner}
      </a>
    )
  if (to === undefined && !onClick)
    return (
      <div className={`relative flex min-w-0 items-center gap-2.5 px-2 py-1 ${two ? ROW_TWO : ROW_ONE}`}>{inner}</div>
    )
  return to !== undefined ? (
    <Link to={to} onClick={onClick} aria-current={current ? 'true' : undefined} className={face} {...props}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-current={current ? 'true' : undefined} className={face} {...props}>
      {inner}
    </button>
  )
}
