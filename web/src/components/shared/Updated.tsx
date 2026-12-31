// The day a shared page changed, and beside it, for somebody who may only read it, that this is so.

import { Eye } from 'lucide-react'
import { shortDate } from '@/lib/time'
import { tps } from '@/i18n/pageSharing'

export function Updated({ at, viewOnly }: { at: string; viewOnly: boolean }) {
  return (
    <p className="mt-1 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span>{tps.reader.updated(shortDate(new Date(at)))}</span>
      {viewOnly && (
        // (It may come while the page is read: the access was taken back.)
        <span data-slot="view-only" className="inline-flex items-center gap-1 pb-fade motion-reduce:animate-none">
          <Eye aria-hidden="true" className="size-3.5" />
          {tps.reader.viewOnly}
        </span>
      )}
    </p>
  )
}
