import { Link } from 'react-router'
import { FileText } from 'lucide-react'
import { useSpaceId, useTagColors } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { SecondLine } from '@/components/files/EntryRows'
import { UnsentMark } from '@/components/files/UnsentMark'
import { ExcerptText } from '@/components/files/ExcerptText'
import { PageIcon } from '@/components/icons/PageIcon'
import { TagChip } from '@/components/TagChip'
import { detailsFor, useListDetails } from '@/lib/listDetails'
import { ROW, ROW_DATE, ROW_ICON, ROW_LINK, ROW_LIST, ROW_ONE, ROW_TITLE, ROW_TWO, ROW_UNTITLED } from '@/lib/listRow'
import { cardTitleLine } from '@/lib/listView'
import { usePageStyle } from '@/lib/icons/useStyles'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { Rows } from '@/components/ui/motion'
import { SortKeys, SortLive, useSortable, type Sorting } from '@/components/ui/sortable'

// The pages of a view that is sorted by hand, as rows or as cards, each dragged to its place (components/ui/sortable). A
// move shows at once; `commit` writes it, and what was on screen is let go of when that is settled, the listing having
// been read again.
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
  const byId = new Map(items.map((p) => [p.id, p]))
  const sorting = useSortable({
    ids: items.map((p) => p.id),
    enabled,
    nameOf: (id) => byId.get(id)?.label || t.list.blankPage,
    onChange: (seq) => (locked ? false : commit(seq)),
  })
  return (
    <>
      <Rows
        still={sorting.still}
        aria-label={t.list.manual.list}
        data-slot="manual-list"
        className={cards ? 'grid grid-cols-1 gap-3 @xl/main:grid-cols-2 @min-[62rem]/main:grid-cols-3' : ROW_LIST}
      >
        {sorting.ids.flatMap((id) => {
          const page = byId.get(id)
          return page ? (
            <Item key={id} page={page} cards={cards} sorting={sorting} urls={urls} showFolder={showFolder} />
          ) : (
            []
          )
        })}
      </Rows>
      <SortLive sorting={sorting} />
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
      <li {...sorting.itemProps(page.id)} data-slot="manual-item" className={`${ROW} ${two ? ROW_TWO : ROW_ONE}`}>
        <Link to={urls.page(page.id)} className={ROW_LINK}>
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
        <SortKeys sorting={sorting} id={page.id} />
      </li>
    )
  }
  const line = cardTitleLine(page)
  return (
    <li
      {...sorting.itemProps(page.id)}
      data-slot="manual-item"
      className="relative flex rounded-xl border bg-card p-1.5 shadow-xs"
    >
      <Link
        to={urls.page(page.id)}

        className="flex min-w-0 flex-1 gap-3 rounded-lg p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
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
      <SortKeys sorting={sorting} id={page.id} />
    </li>
  )
}
