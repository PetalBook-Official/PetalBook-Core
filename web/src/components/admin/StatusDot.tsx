import type { ReactNode } from 'react'
import type { StatusTone } from './StatusBadge'

// A state as a dot and its word, for the rows of a list (active, invited, suspended…): the colour is the status token's
// and the word always says it, so the colour is never the only cue. A badge is for a state that must stand out.
const DOT: Record<StatusTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-muted-foreground/50',
}

export function StatusDot({
  tone,
  children,
  className = '',
  wrap = false,
}: {
  tone: StatusTone
  children: ReactNode
  className?: string
  // Let a long word wrap instead of being cut with an ellipsis.
  wrap?: boolean
}) {
  return (
    <span data-slot="status-dot" data-tone={tone} className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} />
      <span className={`min-w-0 ${wrap ? 'break-words' : 'truncate'}`}>{children}</span>
    </span>
  )
}
