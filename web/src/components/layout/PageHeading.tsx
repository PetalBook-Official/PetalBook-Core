import type { ReactNode, Ref } from 'react'
import { useIsMobile } from '@/hooks/use-mobile'

// The name of a list on a phone: large, over the list, as a folder's is. The bar says it too once this has scrolled
// under it (BarTitle, `of`). `note` is a quiet line under it, such as how many there are. From 768 px the bar has the
// name, and this is nothing. `counted`: such a line is to come, and has its room from the start, so that nothing below moves.
export function PageHeading({
  ref,
  note,
  counted,
  className = '',
  children,
}: {
  ref: Ref<HTMLHeadingElement>
  note?: ReactNode
  counted?: boolean
  className?: string
  children: ReactNode
}) {
  if (!useIsMobile()) return null
  return (
    <div data-slot="page-heading" className={`mb-3 ${className}`}>
      <h1 ref={ref} className="text-2xl font-semibold tracking-tight wrap-anywhere">
        {children}
      </h1>
      {note ? <p className="pb-fade text-xs text-muted-foreground">{note}</p> : counted && <div className="h-4" />}
    </div>
  )
}
