import type { RefusedPage } from '@/api/types'
import { tbk } from '@/i18n/bulk'
import { ScrollDown } from '@/components/ui/scroll-down'

// The pages a change of several was refused for, each with why: nothing was changed.
export function RefusedPages({ pages, nameOf }: { pages: RefusedPage[]; nameOf: (id: string) => string }) {
  return (
    <div role="alert" data-slot="refused-pages" className="grid gap-1.5 rounded-lg border border-destructive/40 p-2.5">
      <p className="text-sm font-medium text-destructive">{tbk.refused(pages.length)}</p>
      <ScrollDown as="ul" both className="grid max-h-40 gap-1 text-sm">
        {pages.map((p) => (
          <li key={p.id} className="min-w-0">
            <span className="font-medium break-words">{nameOf(p.id)}</span>
            <span className="text-muted-foreground"> — {p.reason}</span>
          </li>
        ))}
      </ScrollDown>
      {pages.length >= 50 && <p className="text-xs text-muted-foreground">{tbk.refusedCapped(pages.length)}</p>}
    </div>
  )
}
