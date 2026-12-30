import { type ReactNode } from 'react'
import { Link } from 'react-router'
import { FileText, Folder as FolderIcon, Star } from 'lucide-react'
import { useCanFavorite, useSpaceId, useSpacePermissions, useUrls } from '@/api/hooks'
import type { PageSummary, PageType } from '@/api/types'
import { DataTable, useRowActionsNarrow, type Column } from '@/components/ui/data-table'
import { PageIcon } from '@/components/icons/PageIcon'
import { TagChip } from '@/components/TagChip'
import { useToggleFavorite } from '@/components/favorites/StarButton'
import { useTablePrefs } from '@/lib/tablePrefs'
import { fromHeaderSort, rowKey, toHeaderSort, type TableRow } from '@/lib/folderTable'
import { useFolderStyle, usePageStyle } from '@/lib/icons/useStyles'
import { absoluteTime, relativeTime } from '@/lib/time'
import { DROP_GROUND, useDropTarget } from './useDropTarget'
import { ExcerptText } from './ExcerptText'
import { MoreButton } from './FileContextMenu'
import { OpenBesideButton, peekClick, useEntryPeek } from '@/components/peek/PeekProvider'
import { EntryRows } from './EntryRows'
import { useListDetails } from '@/lib/listDetails'
import { ENTRY_ATTR } from './FileContextMenu'
import { useFileOps } from './FileOps'
import { PinMark } from './PinMark'
import { PublicMark } from './PublicMark'
import { UnsentMark } from './UnsentMark'
import { useDragSource, type EntryState } from './Entries'
import { folderItem, pageItem } from './Entries'
import { t } from '@/i18n'

// A chip row for a list of texts (the sources), quiet and one line.
function Chips({ values }: { values: readonly string[] }) {
  if (values.length === 0) return null
  return (
    <span className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
      {values.map((v) => (
        <span
          key={v}
          className="inline-flex max-w-32 shrink-0 items-center truncate rounded-full border bg-secondary/60 px-2 py-0.5 text-xs leading-tight text-secondary-foreground"
        >
          {v}
        </span>
      ))}
    </span>
  )
}

const TagsCell = ({ tags }: { tags?: string[] }) => (
  <span className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
    {tags?.map((tag) => (
      <TagChip key={tag} tag={tag} className="shrink-0" />
    ))}
  </span>
)

const dateCell = (iso?: string) =>
  iso ? (
    <time
      dateTime={iso}
      title={iso.length > 10 ? absoluteTime(iso) : iso}
      className="tabular-nums text-muted-foreground"
    >
      {iso.length > 10 ? relativeTime(iso) : iso}
    </time>
  ) : null

// The star at a row's right end: it fades in while the pointer (or the keyboard) is on the row, takes about 150 ms to do
// so, and on a touch screen, which has no hover, is always there but quiet. A favorite stays lit.
export function RowStar({ row }: { row: TableRow }) {
  const allowed = useCanFavorite()
  const ref =
    row.kind === 'page'
      ? ({ kind: 'page', target: row.page.id } as const)
      : ({ kind: 'folder', target: row.folder.path } as const)
  const { on, toggle, busy } = useToggleFavorite(allowed ? ref : null)
  if (!allowed) return null
  const name = row.kind === 'page' ? row.page.label : row.folder.name
  const label = on ? t.ftable.unstar(name) : t.ftable.star(name)
  return (
    <button
      type="button"
      data-slot="row-star"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={busy}
      onClick={toggle}
      className={`flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md outline-none transition-opacity duration-fast hover:bg-muted focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 group-focus-within/row:opacity-100 group-hover/row:opacity-100 ${on ? 'opacity-100' : 'opacity-0 pointer-coarse:opacity-40'}`}
    >
      <Star className={`size-4 ${on ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground'}`} />
    </button>
  )
}

// "Open beside" among a row's actions, where the table has room for a third (not in its narrow box).
function TableOpenBeside({ id, label }: { id: string; label: string }) {
  const narrow = useRowActionsNarrow()
  if (narrow) return null
  return <OpenBesideButton id={id} label={label} hit={false} className="size-8 pointer-coarse:size-9 touch-hit" />
}

// The title cell: the icon and the title, with the number of pages of a folder beside its name, muted. Dragging it moves the
// item; a folder takes what is dropped on it.
function TitleCell({ row, state }: { row: TableRow; state: EntryState }) {
  const space = useSpaceId()
  const urls = useUrls()
  const ops = useFileOps()
  const folderStyle = useFolderStyle()
  const pageStyle = usePageStyle()
  const item = row.kind === 'page' ? pageItem(row.page) : folderItem(row.folder)
  const drag = useDragSource({ ...state, dragItems: () => (state.selected ? state.dragItems() : [item]) })
  const drop = useDropTarget(
    row.kind === 'folder' ? row.folder.path : '\u0000',
    ops?.index,
    (items, target) => void ops?.moveTo(items, target),
  )
  const style = row.kind === 'page' ? pageStyle(row.page) : folderStyle(row.folder.path)
  const name = row.kind === 'page' ? row.page.label || t.list.blankPage : row.folder.name
  const to = row.kind === 'page' ? urls.page(row.page.id) : urls.folder(row.folder.path)
  // A plain click on a page opens it in the side peek when the reader chose so (see entryClick); everything else
  // here is the browser's, as it was.
  const peek = useEntryPeek(row.kind === 'page' ? row.page.id : undefined)
  // The start of the text is there when the person asked for it (lib/listDetails), so the rows are one line otherwise.
  const [details] = useListDetails()
  const sub =
    details.has('text') && row.kind === 'page' && !row.page.untitled ? row.page.subtitle || row.page.excerpt : ''
  return (
    <Link
      to={to}
      onClick={(e) => peekClick(e, peek)}
      {...drag.props}
      {...(row.kind === 'folder' ? drop.props : {})}
      className={`flex min-w-0 items-center gap-2.5 rounded-md py-1 outline-none in-data-[slot=carried]:px-2 focus-visible:ring-2 focus-visible:ring-ring/50 ${drop.over && row.kind === 'folder' ? DROP_GROUND : ''} ${drag.dragging ? 'opacity-50' : ''}`}
    >
      <PageIcon
        icon={style.icon}
        color={style.color}
        fallback={
          row.kind === 'page' ? (
            <FileText className="size-[18px] text-muted-foreground" />
          ) : (
            <FolderIcon className="size-[18px] fill-current/15 text-muted-foreground" />
          )
        }
        className="size-[18px]"
      />
      <span className="min-w-0 flex-1">
        <span
          className={`flex items-center gap-1.5 text-sm/5 ${row.kind === 'page' && row.page.untitled ? 'text-muted-foreground' : 'font-medium'}`}
        >
          <span className="truncate">{name}</span>
          {row.kind === 'folder' && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              {t.ftable.pages(row.folder.total)}
            </span>
          )}
          {row.kind === 'page' && row.page.pinned && <PinMark />}
          {row.kind === 'page' && row.page.public && <PublicMark />}
          {row.kind === 'page' && <UnsentMark space={space} page={row.page.id} short />}
        </span>
        {sub && (
          <span className="block truncate text-xs/4 text-muted-foreground transition-opacity duration-fast motion-reduce:transition-none starting:opacity-0">
            <ExcerptText text={sub} />
          </span>
        )}
      </span>
    </Link>
  )
}

export interface FolderTableProps {
  folderPath: string
  rows: TableRow[]
  type?: PageType
  sort: string
  onSort: (sort: string) => void
  sortDisabled?: boolean
  stateOf: (row: TableRow) => EntryState
  selected: ReadonlySet<string>
  onSelect: (next: Set<string>, tick?: { id: string; shift: boolean }) => void
  loading: boolean
  error?: string
  onRetry?: () => void
  hasNext: boolean
  loadingMore: boolean
  onLoadMore: () => void
  empty: ReactNode
  // Columns the saved view hides, until the person chooses their own.
  defaultHidden?: string[]
}

// The folder as a table, like the list view of a file manager: a row for each subfolder and page with its title, a
// line of its text if asked for, the subtitle, tags, sources and dates, and the columns of its type's fields. What shows, in which
// order and how wide is the person's own, kept in this browser (see prefsStore); a click on a header sorts.
export function FolderTable(props: FolderTableProps) {
  const prefs = useTablePrefs(`files:${props.folderPath}`)
  const [details] = useListDetails()
  // Selecting is for moving and deleting: `erase` (the write permission, also while the space is read only over a quota).
  const { erase } = useSpacePermissions()
  const c = t.ftable.columns
  const fields = (props.type?.fields ?? []).filter((f) => f.kind !== 'other' && f.kind !== 'longtext')
  const columns: Column<TableRow>[] = [
    {
      id: 'title',
      header: c.title,
      required: true,
      min: 220,
      sortKey: 'title',
      cell: (r) => <TitleCell row={r} state={props.stateOf(r)} />,
    },
    {
      id: 'updated',
      header: c.updated,
      min: 110,
      priority: 2,
      sortKey: 'updated',
      cell: (r) => dateCell(r.kind === 'page' ? r.page.updated : r.folder.updated),
    },
    {
      id: 'tags',
      header: c.tags,
      min: 140,
      priority: 3,
      cell: (r) => (r.kind === 'page' ? <TagsCell tags={r.page.tags} /> : null),
    },
    {
      id: 'source',
      header: c.source,
      min: 130,
      priority: 4,
      sortKey: 'prop:source',
      cell: (r) => (r.kind === 'page' ? <Chips values={r.page.source} /> : null),
    },
    {
      id: 'created',
      header: c.created,
      min: 110,
      priority: 5,
      sortKey: 'created',
      cell: (r) => (r.kind === 'page' ? dateCell(r.page.created) : null),
    },
    {
      id: 'subtitle',
      header: c.subtitle,
      min: 140,
      priority: 6,
      cell: (r) => (r.kind === 'page' ? <span className="text-muted-foreground">{r.page.subtitle}</span> : null),
    },
    ...fields.map((f, i): Column<TableRow> => ({
      id: `prop:${f.key}`,
      header: f.title || f.key,
      min: 120,
      priority: 7 + i,
      sortKey: `prop:${f.key}`,
      cell: (r) => (r.kind === 'page' ? <PropValue page={r.page} k={f.key} /> : null),
    })),
  ]
  return (
    <DataTable
      prefs={prefs}
      columns={columns}
      rows={props.rows}
      rowId={rowKey}
      rowLabel={(r) => (r.kind === 'page' ? r.page.label : r.folder.name)}
      loading={props.loading}
      error={props.error}
      onRetry={props.onRetry}
      empty={props.empty}
      sort={toHeaderSort(props.sort)}
      onSort={(s) => !props.sortDisabled && props.onSort(fromHeaderSort(s))}
      // Selecting is for moving and deleting: without `write` there is nothing to do with it.
      selection={erase ? { selected: props.selected, onChange: props.onSelect } : undefined}
      rowAttrs={(r) => ({ [ENTRY_ATTR]: rowKey(r) })}
      rowClass={() => 'group/entry'}
      actions={(r) => (
        <>
          <RowStar row={r} />
          {r.kind === 'page' && <TableOpenBeside id={r.page.id} label={r.page.label} />}
          <MoreButton
            label={r.kind === 'page' ? r.page.label : r.folder.name}
            className="size-8 pointer-coarse:size-9"
          />
        </>
      )}
      defaultHidden={props.defaultHidden}
      rowsOn={String(details.has('text'))}
      footer={
        <div className="flex flex-col items-center gap-2 py-3">
          {props.hasNext && (
            <button
              type="button"
              disabled={props.loadingMore}
              onClick={props.onLoadMore}
              className="h-8 rounded-lg border px-4 text-sm hover:bg-muted disabled:opacity-60 pointer-coarse:h-9 touch-hit"
            >
              {t.ftable.loadMore}
            </button>
          )}
        </div>
      }
    />
  )
}

// A property of the page as the table shows it: text, a list of chips, a yes or no.
function PropValue({ page, k }: { page: PageSummary; k: string }) {
  const v = page.props?.[k]
  if (v === undefined || v === null || v === '') return null
  if (Array.isArray(v)) return <Chips values={v.map(String)} />
  if (typeof v === 'boolean') return <span>{v ? '✓' : ''}</span>
  return <span>{String(v)}</span>
}

// On a phone there is no room for columns: a row is the one every list of pages has (EntryRows). Sort and filter
// are behind one button above (see FilterBar).
export function PhoneRows({
  rows,
  stateOf,
  hasNext,
  loadingMore,
  onLoadMore,
}: {
  rows: TableRow[]
  stateOf: (row: TableRow) => EntryState
  hasNext: boolean
  loadingMore: boolean
  onLoadMore: () => void
}) {
  return (
    <>
      <EntryRows rows={rows} spansFolders={false} stateOf={stateOf} tapPicks />
      {hasNext && (
        <div className="flex justify-center py-4">
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="h-8 rounded-lg border px-4 text-sm hover:bg-muted disabled:opacity-60 pointer-coarse:h-9 touch-hit"
          >
            {t.ftable.loadMore}
          </button>
        </div>
      )}
    </>
  )
}
