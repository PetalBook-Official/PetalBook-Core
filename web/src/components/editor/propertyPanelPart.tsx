import { Skeleton } from '@/components/ui/skeleton'
import { chunk } from '@/lib/chunk'

// The properties of a page's type: a chunk of its own, asked for only by a page that has a type.
export const PropertyPanel = chunk(() => import('@/components/editor/PropertyPanel'))

// The shape of the properties while their code is read: the panel's own, which it keeps while the types are read.
export const PANEL_WAITING = (
  <div className="rounded-lg border bg-muted/20 px-3 py-2.5">
    <div className="grid gap-1.5">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-full" />
      <Skeleton className="h-7 w-2/3" />
    </div>
  </div>
)
