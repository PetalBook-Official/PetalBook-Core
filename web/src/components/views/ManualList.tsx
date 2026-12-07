import { useState } from 'react'
import { Link } from 'react-router'
import { FileText } from 'lucide-react'
import type { PageSummary } from '@/api/types'
import { ExcerptText } from '@/components/files/ExcerptText'
import { PageIcon } from '@/components/icons/PageIcon'
import { TagChip } from '@/components/TagChip'
import { SortHandle, SortLive, SortMoves, sortStateClass, useSortable, type Sorting } from './sortable'
import { cardTitleLine } from '@/lib/listView'
import { arrangeBy } from '@/lib/manualOrder'
import { usePageStyle } from '@/lib/icons/useStyles'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'

// The pages of a view that is sorted by hand, as rows or as cards, each with a handle to drag it by and a "move up" and
// "move down" for the keyboard. A move shows at once; `commit` writes it (and says whether it was written), and what
// was on screen is let go of when that is settled, the listing having been read again.
export function ManualList({
  items,
  cards,
  enabled,
  locked,
  commit,
  urls,
  showFolder,
}: {
  items: PageSummary[]
  cards: boolean
  enabled: boolean
  // A write of the views is on its way: nothing is moved meanwhile.
  locked: boolean
  commit: (seq: string[]) => Promise<boolean>
  urls: SpaceUrls
  showFolder: boolean
}) {
  const [pending, setPending] = useState<string[] | null>(null)
  const shown = arrangeBy(items, pending)
  const names = new Map(shown.map((p) => [p.id, p.label || t.list.blankPage]))
  const sorting = useSortable({
    ids: shown.map((p) => p.id),
    enabled,
    nameOf: (id) => names.get(id) ?? '',
    onChange: (seq) => {
      if (locked || pending !== null) return
      setPending(seq)
      void commit(seq).finally(() => setPending(null))
    },
  })
  return (
    <>
      <ul
        aria-label={t.list.manual.list}
        data-slot="manual-list"
        className={
          cards
            ? 'grid grid-cols-1 gap-3 @xl/main:grid-cols-2 @min-[62rem]/main:grid-cols-3'
            : 'divide-y divide-border/60'
        }
      >
        {shown.map((p) => (
          <Item key={p.id} page={p} cards={cards} sorting={sorting} urls={urls} showFolder={showFolder} />
        ))}
      </ul>
      <SortLive text={sorting.said} />
    </>
  )
}

function Item({
  page,
  cards,
  sorting,
  urls,
  showFolder,
}: {
  page: PageSummary
  cards: boolean
  sorting: Sorting
  urls: SpaceUrls
  showFolder: boolean
}) {
  const style = usePageStyle()(page)
  const name = page.label || t.list.blankPage
  const line = cardTitleLine(page)
  return (
    <li
      {...sorting.itemProps(page.id)}
      data-slot="manual-item"
      className={`group/sort relative flex items-start gap-1 transition-shadow ${sortStateClass} ${cards ? 'rounded-xl border bg-card p-1.5 shadow-xs' : 'py-1'}`}
    >
      <SortHandle sorting={sorting} id={page.id} name={name} />
      <Link
        to={urls.page(page.id)}
        draggable={false}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-lg py-2 pr-1 pl-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <PageIcon
          icon={style.icon}
          color={style.color}
          fallback={<FileText className="size-[18px]" />}
          className="mt-0.5 size-[18px] shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className={`truncate text-[0.95rem] ${page.untitled ? 'text-muted-foreground' : 'font-medium'}`}>
            {cards && line ? line : name}
          </div>
          {!cards && page.subtitle && <div className="truncate text-sm text-muted-foreground">{page.subtitle}</div>}
          {cards && page.excerpt && (
            <div className="mt-1 line-clamp-2 text-xs leading-relaxed break-words text-muted-foreground">
              <ExcerptText text={page.excerpt} />
            </div>
          )}
          {((showFolder && page.folder) || (page.tags?.length ?? 0) > 0) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {showFolder && page.folder && <span className="text-xs text-muted-foreground">{page.folder}</span>}
              {page.tags?.map((tag) => (
                <TagChip key={tag} tag={tag} />
              ))}
            </div>
          )}
        </div>
      </Link>
      <SortMoves sorting={sorting} id={page.id} name={name} />
    </li>
  )
}
