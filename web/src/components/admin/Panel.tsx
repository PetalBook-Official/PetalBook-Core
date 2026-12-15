import type { ComponentProps } from 'react'

// The frame every panel of the console shares: a bordered, rounded card on the card surface. A block that stands on the
// page by itself (a chart, a list of figures, a card of an overview) is one; the pages never draw their own border.
export const PANEL = 'min-w-0 rounded-lg border bg-card text-card-foreground'

export function Panel({ className = '', ...rest }: ComponentProps<'section'>) {
  return <section data-panel="" className={`${PANEL} ${className}`} {...rest} />
}
