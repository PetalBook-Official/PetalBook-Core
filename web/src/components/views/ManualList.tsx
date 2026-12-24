import { useState } from 'react'
import { Link } from 'react-router'
import { FileText } from 'lucide-react'
import { useSpaceId, useTagColors } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { SecondLine } from '@/components/files/EntryRows'
import { UnsentMark } from '@/components/files/UnsentMark'
import { ExcerptText } from '@/components/files/ExcerptText'
import { PageIcon } from '@/components/icons/PageIcon'
import { TagChip } from '@/components/TagChip'
import { SortHandle, SortLive, SortMoves, sortStateClass, useSortable, type Sorting } from './sortable'
import { detailsFor, useListDetails } from '@/lib/listDetails'
import { ROW, ROW_DATE, ROW_ICON, ROW_LINK, ROW_LIST, ROW_ONE, ROW_TITLE, ROW_TWO, ROW_UNTITLED } from '@/lib/listRow'
import { cardTitleLine } from '@/lib/listView'
import { arrangeBy } from '@/lib/manualOrder'
import { usePageStyle } from '@/lib/icons/useStyles'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { Rows } from '@/components/ui/motion'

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
      <Rows
        still={sorting.dragging !== null}
        aria-label={t.list.manual.list}
        data-slot="manual-list"
        className={cards ? 'grid grid-cols-1 gap-3 @xl/main:grid-cols-2 @min-[62rem]/main:grid-cols-3' : ROW_LIST}
      >
        {shown.map((p) => (
          <Item key={p.id} page={p} cards={cards} sorting={sorting} urls={urls} showFolder={showFolder} />
        ))}
      </Rows>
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
  const space = useSpaceId()
  const style = usePageStyle()(page)
  const colors = useTagColors()
  const [details] = useListDetails()
  const name = page.label || t.list.blankPage
  const icon = (
    <PageIcon icon={style.icon} color={style.color} fallback={<FileText />} className="size-[18px] shrink-0" />
  )
  if (!cards) {
    const two = detailsFor(showFolder).some((d) => details.has(d))
    const place = showFolder && !details.has('folder') ? page.folder : ''
    return (
      <li
        {...sorting.itemProps(page.id)}
        data-slot="manual-item"
        className={`group/sort ${ROW} ${two ? ROW_TWO : ROW_ONE} ${sortStateClass}`}
      >
        <SortHandle sorting={sorting} id={page.id} name={name} />
        <Link to={urls.page(page.id)} draggable={false} className={ROW_LINK}>
          <span className={ROW_ICON}>{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={page.untitled ? ROW_UNTITLED : ROW_TITLE}>{name}</span>
              <UnsentMark space={space} page={page.id} />
            </span>
            {two && <SecondLine page={page} details={details} spansFolders={showFolder} colors={colors} />}
          </span>
          {place && (
            <span title={place} className={`${ROW_DATE} hidden max-w-48 truncate @xl:block`}>
              {place}
            </span>
          )}
        </Link>
        <SortMoves sorting={sorting} id={page.id} name={name} />
      </li>
    )
  }
  const line = cardTitleLine(page)
  return (
    <li
      {...sorting.itemProps(page.id)}
      data-slot="manual-item"
      className={`group/sort relative flex gap-1 rounded-xl border bg-card p-1.5 shadow-xs transition-shadow ${sortStateClass}`}
    >
      <SortHandle sorting={sorting} id={page.id} name={name} />
      <Link
        to={urls.page(page.id)}
        draggable={false}
        className="flex min-w-0 flex-1 gap-3 rounded-lg py-2 pr-1 pl-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex h-5 items-center">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className={`truncate text-sm/5 ${page.untitled ? 'text-muted-foreground' : 'font-medium'}`}>
              {line || name}
            </div>
            <UnsentMark space={space} page={page.id} short />
          </div>
          {page.excerpt && (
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
