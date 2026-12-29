// What another app shared that is not saved, above the quick note: each row opens the box with them.

import { ChevronRight, Clock, Share } from 'lucide-react'
import { useShared } from '@/components/layout/sharedContext'
import { Reveal, Rows } from '@/components/ui/motion'
import { tsi } from '@/i18n/sharedIn'

export function HomeShared() {
  const shared = useShared()
  const rows = shared
    ? [
        { key: 'unsaved', ids: shared.unsaved, label: tsi.unsaved(shared.unsaved.length), Icon: Share },
        { key: 'waiting', ids: shared.waiting, label: tsi.waiting(shared.waiting.length), Icon: Clock },
      ].filter((row) => row.ids.length > 0)
    : []
  return (
    <Reveal open={rows.length > 0}>
      <Rows className="flex min-w-0 flex-col gap-2" data-slot="home-shared">
        {rows.map(({ key, ids, label, Icon }) => (
          <li key={key} className="min-w-0">
            <button
              type="button"
              onClick={() => shared?.open(ids)}
              className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-left text-[0.9375rem]/5 outline-none transition-colors duration-fast hover:bg-muted active:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <Icon aria-hidden="true" className="size-[1.125rem] shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">{label}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </Rows>
    </Reveal>
  )
}
