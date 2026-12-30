import { useId } from 'react'
import { Pin } from 'lucide-react'
import { useSpacePermissions } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { ROW_LIST } from '@/lib/listRow'
import type { FileItem } from '@/lib/folders'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { PageCard, pageItem, type EntryState } from './Entries'
import { EntryRows } from './EntryRows'
import { usePinList } from './usePinList'
import { Rows } from '@/components/ui/motion'
import { SortLive } from '@/components/ui/sortable'

// The pages a folder shows first, ahead of its listing, in the order the folder's editors gave them. Anyone who can
// write puts them in order: by dragging a row to its place, by Alt and an arrow on it, or from its menu
// (components/ui/sortable). A row that is dragged out of the section is moved to the folder it is let go on.
export function PinnedSection({
  folder,
  pinned,
  rev,
  cards,
  urls,
  stateOf,
  narrow = false,
}: {
  folder: string
  pinned: readonly PageSummary[]
  rev: string
  cards: boolean
  urls: SpaceUrls
  stateOf: (item: FileItem) => EntryState
  // A phone, or a narrow column: a tap picks a row while something is selected.
  narrow?: boolean
}) {
  const { write } = useSpacePermissions()
  const sorting = usePinList(folder, pinned, rev, write)
  const byId = new Map(pinned.map((p) => [p.id, p]))
  const heading = useId()
  return (
    <section data-slot="pinned-section" aria-labelledby={heading} className="mb-6">
      <h2 id={heading} className="mb-1 flex items-center gap-1.5 px-2 text-xs/4 font-medium text-muted-foreground">
        <Pin className="size-3.5" aria-hidden="true" />
        {t.pins.heading}
      </h2>
      <Rows
        still={sorting.still}
        aria-label={t.pins.section}
        className={
          cards
            ? 'grid grid-cols-1 gap-x-3 @md/main:grid-cols-2 @min-[46rem]/main:grid-cols-3 @min-[62rem]/main:grid-cols-4'
            : ROW_LIST
        }
      >
        {sorting.ids.flatMap((id) => {
          const p = byId.get(id)
          if (!p) return []
          return (
            <li key={id} data-pin={id} className={`min-w-0 ${cards ? 'flex flex-col' : ''}`} {...sorting.itemProps(id)}>
              {/* The row or card is its own list item, in a list of its own. */}
              {cards ? (
                <ul className="min-w-0 flex-1">
                  <PageCard page={p} urls={urls} state={stateOf(pageItem(p))} marked={false} />
                </ul>
              ) : (
                <EntryRows
                  rows={[{ kind: 'page', page: p }]}
                  spansFolders={false}
                  stateOf={() => stateOf(pageItem(p))}
                  tapPicks={narrow}
                  pins={false}
                />
              )}
            </li>
          )
        })}
      </Rows>
      <SortLive sorting={sorting} />
    </section>
  )
}
