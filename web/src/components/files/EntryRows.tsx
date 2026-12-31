// The rows of a list of pages and folders, the same at every width and in every list (Recent, a folder's, a tag, a search,
// the pinned ones):
//
//   [icon]  Title [★]                         folder   date   [⋯]
//           (what the person chose to see, on one line)
//
// The look is lib/listRow's: one height for every row of a list, no rule between them. What else a row may say is the
// person's choice (lib/listDetails) and off until then. The folder of a page, in a list that spans folders, stands at the
// right where there is room. The whole row opens it; "⋯" (seen on hover or focus with a mouse, always on a touch screen)
// and a right click or a long press open the menu that holds every action. The checkbox takes the icon's place, of the same
// size, so nothing moves: under the pointer with a mouse, and on every row while something is selected.
//
// A list may have hundreds of rows, so a row does as little as it can. What every row needs alike (the permissions, the
// favorites, the tags' colors, where a row leads) is read once by the list, the menu is the list's one menu, and a row
// is drawn again only when what it shows changes. Nothing of a row's layout is read.

import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { Rows } from '@/components/ui/motion'
import { useNavigate, type NavigateFunction } from 'react-router'
import { FileText, Folder as FolderIcon, Star } from 'lucide-react'
import {
  favoriteKey,
  useCanFavorite,
  useFavorites,
  useSpaceId,
  useSpacePermissions,
  useTagColors,
  useUrls,
} from '@/api/hooks'
import type { PageSummary, TagColor } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { OpenBesideButton, useEntryPeek } from '@/components/peek/PeekProvider'
import { Highlighted } from '@/components/search/Highlighted'
import { rowKey, type TableRow } from '@/lib/folderTable'
import { useFolderStyle, usePageStyle } from '@/lib/icons/useStyles'
import { detailsFor, foundLines, secondLine, useListDetails, type Detail } from '@/lib/listDetails'
import {
  ROW,
  ROW_DATE,
  ROW_FOUND,
  ROW_ICON,
  ROW_LINK,
  ROW_LIST,
  ROW_MENU,
  ROW_ONE,
  ROW_SECOND,
  ROW_SELECTED,
  ROW_TITLE,
  ROW_TWO,
  ROW_UNTITLED,
  ROW_UNTITLED_TWO,
} from '@/lib/listRow'
import { tagDot } from '@/lib/tagColors'
import { absoluteTime, relativeTime } from '@/lib/time'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { RowCheck } from './BulkSelection'
import { entryClick, folderItem, pageItem, type EntryState } from './Entries'
import { useDragSourceAs } from './dnd'
import { ENTRY_ATTR, MoreButton } from './FileContextMenu'
import { useFileOps, type FileOps } from './FileOps'
import { DraftMark } from './DraftMark'
import { PinMark } from './PinMark'
import { PublicMark } from './PublicMark'
import { UnsentMark } from './UnsentMark'
import { DROP_GROUND, useDropTargetAs } from './useDropTarget'

// What every row of a list shares, read once by the list. It changes only when one of these does (not with the
// selection), so a change of the list draws only the rows whose own props changed.
interface Shared {
  space: string
  urls: SpaceUrls
  write: boolean
  // Selecting: for moving and deleting, so `write` or `erase` (a space read only over a quota still deletes).
  select: boolean
  // A tap picks the row while something is selected (a phone, a narrow column), instead of opening it.
  tapPicks: boolean
  colors: ReadonlyMap<string, TagColor>
  ops: FileOps | null
  navigate: NavigateFunction
  spansFolders: boolean
  // Whether a pinned page shows its pin (the pinned section says it once, for all of them).
  pins: boolean
  details: ReadonlySet<Detail>
  // Every row has room for a second line.
  two: boolean
  // What was searched: the rows then show the text that was found.
  query?: string
  // The latest state of each row (selection, what a drag takes), read when the row is acted on, never in a render.
  live: RefObject<(row: TableRow) => EntryState>
}
const SharedCtx = createContext<Shared | null>(null)

// A favorite's mark: the state, not a button (the menu toggles it).
const FavoriteMark = () => (
  <span data-slot="favorite-mark" role="img" aria-label={t.fav.add} className="flex shrink-0 items-center">
    <Star className="size-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
  </span>
)

/** What the person chose to see of a page, on one line. */
export function SecondLine({
  page,
  details,
  spansFolders,
  colors,
}: {
  page: PageSummary
  details: ReadonlySet<Detail>
  spansFolders: boolean
  colors: ReadonlyMap<string, TagColor>
}) {
  const parts = secondLine(page, details, spansFolders)
  if (parts.length === 0) return null
  return (
    <span
      data-slot="row-second"
      className={`${ROW_SECOND} block transition-opacity duration-fast motion-reduce:transition-none starting:opacity-0`}
    >
      {parts.map((p, i) => (
        <span key={`${p.kind}:${p.text}`} data-part={p.kind}>
          {i > 0 && ' · '}
          {p.kind === 'tags' && (
            <span
              aria-hidden="true"
              className="mr-1 inline-block size-1.5 rounded-full bg-muted-foreground/40 align-middle"
              style={{ background: tagDot(colors.get(p.text)) }}
            />
          )}
          {p.text}
        </span>
      ))}
    </span>
  )
}

/** What a search found of a page: its title, the text with the matches marked (two lines at most), its folder (at the
 *  right where there is room, else before the text) and its date. */
export function FoundText({ page, query, marks }: { page: PageSummary; query: string; marks?: ReactNode }) {
  const text = foundLines(page).join(' ')
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {/* A thought of one line is its own title and has no text under it: it takes the room of the two. */}
          <span className={!page.untitled ? ROW_TITLE : text ? ROW_UNTITLED : ROW_UNTITLED_TWO}>
            <Highlighted text={page.label || t.list.blankPage} query={query} />
          </span>
          <DraftMark page={page} />
          {marks}
        </span>
        {(text || page.folder) && (
          <span
            data-slot="row-found"
            className={`mt-0.5 line-clamp-2 text-xs/4 break-words text-muted-foreground ${text ? '' : '@xl:hidden'}`}
          >
            {page.folder && (
              <span className="@xl:hidden">
                {page.folder}
                {text && ' · '}
              </span>
            )}
            {text && <Highlighted text={text} query={query} />}
          </span>
        )}
      </span>
      {page.folder && <Place>{page.folder}</Place>}
      <DateOf page={page} />
    </>
  )
}

/** A page in a list that nothing was searched in: its title, its folder where there is room, and its date. */
export function PlainText({ page }: { page: PageSummary }) {
  return (
    <>
      <span className={`flex-1 ${page.untitled ? ROW_UNTITLED : ROW_TITLE}`}>{page.label || t.list.blankPage}</span>
      {page.folder && <Place>{page.folder}</Place>}
      <DateOf page={page} />
    </>
  )
}

const Place = ({ children }: { children: string }) => (
  <span data-slot="row-folder" title={children} className={`${ROW_DATE} hidden max-w-48 truncate @xl:block`}>
    {children}
  </span>
)
const DateOf = ({ page }: { page: PageSummary }) => (
  <time dateTime={page.updated} title={absoluteTime(page.updated)} className={ROW_DATE}>
    {relativeTime(page.updated)}
  </time>
)

interface RowProps {
  row: TableRow
  selected: boolean
  selecting: boolean
  favorite: boolean
  icon?: string
  color?: string
}

function EntryRowView({ row, selected, selecting: anySelected, favorite, icon, color }: RowProps) {
  const shared = useContext(SharedCtx)!
  const { space, urls, write, select, tapPicks, colors, ops, navigate, spansFolders, pins, details, two, query, live } =
    shared
  const page = row.kind === 'page' ? row.page : undefined
  const folder = row.kind === 'folder' ? row.folder : undefined
  const name = page ? page.label || t.list.blankPage : folder!.name
  const drag = useDragSourceAs(write, () => {
    const state = live.current(row)
    return state.selected ? state.dragItems() : [page ? pageItem(page) : folderItem(folder!)]
  })
  const drop = useDropTargetAs(
    write && folder !== undefined,
    folder ? folder.path : '\u0000',
    ops?.index,
    (items, target) => void ops?.moveTo(items, target),
  )
  const to = page ? urls.page(page.id) : urls.folder(folder!.path)
  const peek = useEntryPeek(page?.id)
  const selecting = select && anySelected
  const over = folder !== undefined && drop.over
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // The click rule of every list's rows (entryClick): ctrl/⌘-click selects; a new tab is the middle click's or the
    // menu's "Open in new tab".
    if (selecting && tapPicks && !(e.shiftKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      live.current(row).pick({ shift: false })
      return
    }
    entryClick(select, e, (mods) => live.current(row).pick(mods), peek)
    // What a router link does with a plain click: the browser keeps a ctrl/⌘/shift-click or a middle click.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    void navigate(to)
  }
  const place = page && spansFolders && !details.has('folder') ? page.folder : ''
  // content-visibility: a row off the screen is not laid out or painted until it nears it (find in page still finds
  // it); until then it has the height every row of its list has.
  const height =
    query !== undefined
      ? `${ROW_FOUND} [contain-intrinsic-size:auto_4.5rem]`
      : two
        ? `${ROW_TWO} [contain-intrinsic-size:auto_3rem] pointer-coarse:[contain-intrinsic-size:auto_3.5rem]`
        : `${ROW_ONE} [contain-intrinsic-size:auto_2.25rem] pointer-coarse:[contain-intrinsic-size:auto_2.75rem]`
  const marks = (
    <>
      {favorite && <FavoriteMark />}
      {pins && page?.pinned && <PinMark />}
      {page?.public && <PublicMark />}
      {page && <UnsentMark space={space} page={page.id} />}
    </>
  )
  return (
    <li
      {...{ [ENTRY_ATTR]: rowKey(row) }}
      data-slot="entry-row"
      data-kind={row.kind}
      {...(folder ? drop.props : {})}
      className={`${ROW} ${height} [content-visibility:auto] ${over ? DROP_GROUND : selected ? ROW_SELECTED : ''} ${drag.dragging ? 'opacity-50' : ''}`}
    >
      {select && (
        <RowCheck
          checked={selected}
          label={t.manage.selectItem(name)}
          onPick={(mods) => live.current(row).pick(mods)}
          className={`absolute top-1/2 left-0.5 z-10 -translate-y-1/2 transition-opacity duration-fast motion-reduce:transition-none ${selecting ? 'opacity-100' : 'opacity-0 group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 pointer-coarse:pointer-events-none group-hover/entry:pointer-events-auto'}`}
        />
      )}
      <a href={to} {...drag.props} onClick={onClick} className={ROW_LINK}>
        <span
          className={`${ROW_ICON} transition-opacity duration-fast motion-reduce:transition-none ${selecting ? 'opacity-0' : select ? 'pointer-fine:group-focus-within/entry:opacity-0 group-hover/entry:opacity-0' : ''}`}
        >
          <PageIcon
            icon={icon}
            color={color}
            fallback={page ? <FileText /> : <FolderIcon className="fill-current/15" />}
            className="size-[18px]"
          />
        </span>
        {page && query !== undefined ? (
          <FoundText page={page} query={query} marks={marks} />
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className={page?.untitled ? ROW_UNTITLED : ROW_TITLE}>{name}</span>
                {marks}
              </span>
              {page && two && <SecondLine page={page} details={details} spansFolders={spansFolders} colors={colors} />}
            </span>
            {place && <Place>{place}</Place>}
            {page ? <DateOf page={page} /> : <span className={ROW_DATE}>{t.manage.folderPages(folder!.total)}</span>}
          </>
        )}
      </a>
      {page && <OpenBesideButton id={page.id} label={name} />}
      <MoreButton label={name} className={ROW_MENU} />
    </li>
  )
}

// A row is drawn again only when something it shows changed. The list makes new row objects for the same page; the
// page (or folder) itself is what counts.
const sameEntity = (a: TableRow, b: TableRow) =>
  a.kind === 'page' ? b.kind === 'page' && a.page === b.page : b.kind === 'folder' && a.folder === b.folder
const EntryRow = memo(
  EntryRowView,
  (a, b) =>
    sameEntity(a.row, b.row) &&
    a.selected === b.selected &&
    a.selecting === b.selecting &&
    a.favorite === b.favorite &&
    a.icon === b.icon &&
    a.color === b.color,
)

/** The `<ul>` of rows. `spansFolders` is whether the list holds pages of several folders (it then names each page's
 *  folder); `tapPicks` is for a phone or a narrow column; `query` is for the results of a search. */
export function EntryRows({
  rows,
  spansFolders,
  stateOf,
  tapPicks = false,
  pins = true,
  query,
  className = '',
}: {
  rows: readonly TableRow[]
  spansFolders: boolean
  stateOf: (row: TableRow) => EntryState
  tapPicks?: boolean
  pins?: boolean
  query?: string
  className?: string
}) {
  const space = useSpaceId()
  const urls = useUrls()
  const { write, erase: select } = useSpacePermissions()
  const colors = useTagColors()
  const ops = useFileOps()
  const navigate = useNavigate()
  const canFavorite = useCanFavorite()
  const [details] = useListDetails()
  const two = query === undefined && detailsFor(spansFolders).some((d) => details.has(d))
  // Asked for only where the person can have favorites (not in a view as someone).
  const favorites = useFavorites(canFavorite).data
  const favs = useMemo(
    () => new Set(canFavorite ? (favorites?.items ?? []).map(favoriteKey) : []),
    [favorites, canFavorite],
  )
  const pageStyle = usePageStyle()
  const folderStyle = useFolderStyle()

  const live = useRef(stateOf)
  useLayoutEffect(() => {
    live.current = stateOf
  })
  const shared = useMemo<Shared>(
    () => ({
      space,
      urls,
      write,
      select,
      tapPicks,
      colors,
      ops,
      navigate,
      spansFolders,
      pins,
      details,
      two,
      query,
      live,
    }),
    [space, urls, write, select, tapPicks, colors, ops, navigate, spansFolders, pins, details, two, query],
  )
  return (
    <SharedCtx.Provider value={shared}>
      <Rows on={two ? [...details].join() : ''} className={`${ROW_LIST} ${className}`} data-slot="entry-rows">
        {rows.map((r) => {
          const state = stateOf(r)
          const style = r.kind === 'page' ? pageStyle(r.page) : folderStyle(r.folder.path)
          return (
            <EntryRow
              key={rowKey(r)}
              row={r}
              selected={state.selected}
              selecting={state.selecting}
              favorite={favs.has(
                favoriteKey(
                  r.kind === 'page' ? { kind: 'page', target: r.page.id } : { kind: 'folder', target: r.folder.path },
                ),
              )}
              icon={style.icon}
              color={style.color}
            />
          )
        })}
      </Rows>
    </SharedCtx.Provider>
  )
}
