import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  BookOpen,
  CalendarDays,
  ChartGantt,
  Columns3,
  FilePlus2,
  FolderPlus,
  LayoutGrid,
  List as ListIcon,
  MoreHorizontal,
  PenLine,
  Table2,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from 'sonner'
import { tzOffset } from '@/lib/templates'
import {
  useActiveSpace,
  useCreatePage,
  usePageList,
  useSpacePermissions,
  useTags,
  useTree,
  useTypes,
  useUrls,
  useViews,
  useViewsBusy,
} from '@/api/hooks'
import type { ListParams, PageSummary, PropFilter, SortKey, ViewScope } from '@/api/types'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { useOpening, Reveal, Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { PageEntriesSkeleton } from '@/components/skeletons'
import { ErrorState, Spinner } from '@/components/common'
import { useQuickCapture } from '@/components/layout/QuickCapture'
import { topBarButton, topBarGroup, topBarGroupItem } from '@/components/layout/topBarStyles'
import { FOLD, hideBefore, hideFrom } from '@/components/layout/topBarFold'
import { BarGroup } from '@/components/layout/BarStrip'
import { TopBar, useBarFold } from '@/components/layout/TopBar'
import { ViewBar } from '@/components/views/ViewBar'
import { ManualList } from '@/components/views/ManualList'
import { useManualOrder } from '@/components/views/useManualOrder'
import { chunk } from '@/lib/chunk'
import { MANUAL, MAX_ORDER } from '@/lib/manualOrder'
import { useWorkingCopy } from '@/components/views/useWorkingCopy'
import { BarPageTitle } from '@/components/layout/BarPageTitle'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { Breadcrumbs } from '@/components/files/Breadcrumbs'
import { FolderCard, PageCard, folderItem, pageItem, type EntryState } from '@/components/files/Entries'
import { EntryRows } from '@/components/files/EntryRows'
import { FileContextMenu } from '@/components/files/FileContextMenu'
import { PinnedSection } from '@/components/files/PinnedSection'
import { useFileOps } from '@/components/files/FileOps'
import { SelectionBar } from '@/components/files/SelectionBar'
import { type BulkSelect } from '@/components/files/BulkSelection'
import { baseName, childFolders, itemKey, parentOf, type FileItem } from '@/lib/folders'
import { CREATED, type Day } from '@/lib/dateViews'
import { loadView, saveView, viewKey, type ListViewMode } from '@/lib/listView'
import {
  arrangeRows,
  filterCount,
  filterParams,
  noFilters,
  rowKey,
  type TableFilters,
  type TableRow,
} from '@/lib/folderTable'
import { detailsFor, useListDetails, type Detail } from '@/lib/listDetails'
import { ROW_FOUND, ROW_ONE, ROW_TWO } from '@/lib/listRow'
import { prefsStore } from '@/lib/prefsStore'
import { useIsMobile } from '@/hooks/use-mobile'
import { useColumnWidth, useMainBelow, useWidthBelow } from '@/hooks/use-main-width'
import { PeekProvider } from '@/components/peek/PeekProvider'
import { PeekBeside } from '@/components/peek/PeekPanel'
import { FilterBar } from '@/components/files/FilterBar'
import { FolderTable, PhoneRows } from '@/components/files/FolderTable'
import { folderTypeName } from '@/lib/pageTypes'
import {
  DEFAULT_STATE,
  groupFieldsOf,
  sameState,
  SORT_WORDS,
  stateOfView,
  viewAtMark,
  viewIdKey,
  type ViewState,
} from '@/lib/savedViews'
import { applyClick, emptySelection, prune, type Selection } from '@/lib/selection'
import { t } from '@/i18n'
import { useDocumentTitle } from '@/lib/useDocumentTitle'

// The table view, with the virtual list it needs, is a chunk of its own: it loads when a table is first shown.
const TableView = chunk(() => import('@/components/table/TableView'))
// So are the board, continuous reading and the tools of a view: each is fetched when first shown.
const BoardView = chunk(() => import('@/components/board/BoardView'))
const ReadingView = chunk(() => import('@/components/reading/ReadingView'))
const CalendarView = chunk(() => import('@/components/calendar/CalendarView'))
const TimelineView = chunk(() => import('@/components/calendar/TimelineView'))
const ViewTools = chunk(() => import('@/components/views/ViewTools'))

// Where the listing will be, while its code is read.
const WAITING = <Skeleton className="h-40 w-full" />

export type ListSource =
  | { kind: 'recent' }
  | { kind: 'folder'; folder: string }
  | { kind: 'tag'; tag: string }
  // `filters` are what the search dialog added: title only, folder, tags, date ranges.
  | { kind: 'search'; q: string; filters?: Omit<ListParams, 'cursor' | 'limit' | 'q' | 'sort'> }

// Below this width of the page a folder's list is made of the rows of a phone (the room of a table is gone).
const PHONE_ROWS = 600

const SORTS: SortKey[] = ['-updated', 'updated', '-created', 'created', 'title', '-title']

const sourceKey = (s: ListSource) => JSON.stringify(s)

function titleOf(s: ListSource, spaceName: string): string {
  switch (s.kind) {
    case 'recent':
      return t.list.recentTitle
    case 'folder':
      return s.folder === '' ? spaceName : s.folder
    case 'tag':
      return t.list.tagTitle(s.tag)
    case 'search':
      return s.q ? t.list.searchTitle(s.q) : t.list.filteredTitle
  }
}

function emptyText(s: ListSource, write: boolean): { main: string; hint?: string } {
  switch (s.kind) {
    case 'recent':
      // "Make the first one" is not for someone who may only read.
      return { main: write ? t.list.emptyRecent : t.list.emptyRecentReadOnly }
    case 'folder':
      return { main: t.list.emptyFolder }
    case 'tag':
      return { main: t.list.emptyTag }
    case 'search':
      return s.q ? { main: t.list.emptySearch(s.q), hint: t.list.emptySearchHint } : { main: t.list.emptyFiltered }
  }
}

// The list or cards choice of one listing, remembered in the browser. The
// listing component stays mounted when the folder or tag changes, so the choice
// is read again whenever the key does.
function useViewMode(space: string, source: ListSource): [ListViewMode, (m: ListViewMode) => void] {
  const name = source.kind === 'folder' ? source.folder : source.kind === 'tag' ? source.tag : ''
  const key = viewKey(space, source.kind, name)
  const [stored, setStored] = useState(() => ({ key, mode: loadView(key) }))
  let mode = stored.mode
  if (stored.key !== key) {
    mode = loadView(key)
    setStored({ key, mode })
  }
  return [
    mode,
    (m) => {
      saveView(key, m)
      setStored({ key, mode: m })
    },
  ]
}

export function ViewSwitch({
  mode,
  onChange,
  table,
  board,
  read,
  dated = false,
  disabled,
  sort,
  create,
  newPage,
  details = [],
}: {
  mode: ListViewMode
  onChange: (m: ListViewMode) => void
  table: boolean
  board: boolean
  read: boolean
  // The calendar and the timeline: for a folder or a tag.
  dated?: boolean
  disabled?: boolean
  // The sort choices, for the menu of a bar too narrow for the sort select (which is then hidden).
  sort?: { value: string; onChange: (v: string) => void; choices: (readonly [string, string])[] }
  // The new-folder button, which the same menu holds once the bar has no room for it.
  create?: { label: string; onSelect: () => void }
  // "New page", which the top bar of a phone has no button for (its bottom bar makes a quick note).
  newPage?: { label: string; disabled: boolean; onSelect: () => void }
  // What the rows of the list can show besides the title and the date (lib/listDetails).
  details?: readonly Detail[]
}) {
  const [shown, show] = useListDetails()
  const fold = useBarFold()
  const phone = useIsMobile()
  // A phone has one button for the views from the start, with the rest beside it; on the last step the two are one menu.
  const modesFrom = phone ? FOLD.secondary : FOLD.switches
  const item = (m: ListViewMode, label: string, Icon: typeof ListIcon) => (
    <button
      key={m}
      type="button"
      aria-pressed={mode === m}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(m)}
      className={topBarGroupItem(mode === m)}
    >
      <Icon className="size-4" />
    </button>
  )
  const modes = (
    [
      ['list', t.view.list, ListIcon, true],
      ['cards', t.view.cards, LayoutGrid, true],
      ['table', t.view.table, Table2, table],
      ['board', t.view.board, Columns3, board],
      ['read', t.view.read, BookOpen, read],
      ['calendar', t.view.calendar, CalendarDays, dated],
      ['timeline', t.view.timeline, ChartGantt, dated],
    ] as const
  ).filter(([, , , on]) => on)
  const Current = modes.find(([m]) => m === mode)?.[2] ?? ListIcon
  // What the menu holds depends on how far the bar has folded (topBarFold): first the sort, then the new folder, then
  // the views themselves. Its button is there from the first step that has something for it.
  const sortIn = !!sort && fold >= FOLD.sort
  const createIn = !!create && fold >= FOLD.create
  const modesIn = fold >= modesFrom
  // With something that has no other place, the button is there however wide the bar is.
  const always = details.length > 0 || newPage !== undefined
  const first = sort ? FOLD.sort : create ? FOLD.create : modesFrom
  // The views as the lines of a menu: each with its icon, and a tick at the present one.
  const choices = (
    <DropdownMenuRadioGroup
      value={mode}
      onValueChange={(v) => {
        // The layout that is already checked stays: picking it again is not a way to switch it off.
        if (v !== mode) onChange(v as ListViewMode)
      }}
    >
      {modes.map(([m, label, Icon]) => (
        <DropdownMenuRadioItem key={m} value={m} disabled={disabled} closeOnClick>
          <Icon />
          {label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
  return (
    <>
      {phone ? (
        <DropdownMenu>
          {/* It opens while the list is busy too: its lines wait. */}
          <DropdownMenuTrigger
            aria-label={t.view.label}
            title={t.view.label}
            aria-busy={disabled || undefined}
            className={`${topBarButton} ${hideFrom[FOLD.secondary]}`}
          >
            <Current className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            {choices}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        // While the bar has room, one button per view; as it folds, one button that opens the same choices (and the
        // sort and the new folder), so the actions never run over the title.
        <div
          role="group"
          aria-label={t.view.label}
          aria-busy={disabled || undefined}
          className={`flex ${topBarGroup} ${hideFrom[FOLD.switches]}`}
        >
          {modes.map(([m, label, Icon]) => item(m, label, Icon))}
        </div>
      )}
      {/* The menu itself always opens: what in it needs the list (the views, the sort) waits while the list is busy,
          and what does not (a new folder) is there as its own button was. */}
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={modesIn ? t.view.label : t.editor.more}
          title={modesIn ? t.view.label : t.editor.more}
          className={`${topBarButton} ${always ? '' : hideBefore[first]}`}
        >
          {modesIn ? <Current className="size-4" /> : <MoreHorizontal className="size-4" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          {modesIn && choices}
          {newPage && (
            <>
              {modesIn && <DropdownMenuSeparator />}
              <DropdownMenuItem disabled={newPage.disabled} onClick={newPage.onSelect}>
                <FilePlus2 />
                {newPage.label}
              </DropdownMenuItem>
            </>
          )}
          {createIn && create && (
            <>
              {modesIn && !newPage && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={create.onSelect}>
                <FolderPlus />
                {create.label}
              </DropdownMenuItem>
            </>
          )}
          {sortIn && sort && (
            <>
              {(modesIn || createIn || newPage) && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t.list.sort}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={sort.value || 'default'}
                  onValueChange={(v) => sort.onChange(v === 'default' ? '' : v)}
                >
                  {sort.choices.map(([v, label]) => (
                    <DropdownMenuRadioItem key={v} value={v || 'default'} disabled={disabled}>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            </>
          )}
          {details.length > 0 && (
            <>
              {(modesIn || createIn || newPage || sortIn) && <DropdownMenuSeparator />}
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t.list.details.title}</DropdownMenuLabel>
                {details.map((d) => (
                  // The menu stays open: more than one can be chosen, and the list behind it follows at once.
                  <DropdownMenuCheckboxItem
                    key={d}
                    data-detail={d}
                    checked={shown.has(d)}
                    closeOnClick={false}
                    onCheckedChange={(on) => show(d, on)}
                  >
                    {t.list.details[d]}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

const normSort = (s: string) => s || '-updated'

// What is in a folder is shown like a file manager: its subfolders first, then
// its pages. The other listings (recent, a tag, a search) hold pages only.
// Remounted when the listing changes, so a selection never carries over.
export function PageListView({ source, above }: { source: ListSource; above?: ReactNode }) {
  return <Listing key={sourceKey(source)} source={source} above={above} />
}

function Listing({ source, above }: { source: ListSource; above?: ReactNode }) {
  const [params, setParams] = useSearchParams()
  // The listing's own changes to its address keep what the entry carries (a side peek's, see usePeek).
  const { state: entryState } = useLocation()
  const navigate = useNavigate()
  const create = useCreatePage()
  const urls = useUrls()
  const ops = useFileOps()
  // Over a quota `write` is off and `erase` stays: pages can still be selected, to delete them.
  const { write, erase: selectable } = useSpacePermissions()
  const [creating, setCreating] = useState(false)
  const { id: spaceId, spaces } = useActiveSpace()
  // What a folder that has no saved view remembers in the browser (the 2.1 choice): the layout of the implicit view.
  const [chosen, setImplicit] = useViewMode(spaceId ?? '', source)
  // The types are only asked for in a folder: the table and the board are views of a folder that has one.
  const types = useTypes(source.kind === 'folder')
  const typeName = source.kind === 'folder' && types.data ? folderTypeName(types.data.bindings, source.folder) : ''
  const type = typeName ? types.data?.types.find((x) => x.name === typeName) : undefined

  // --- the view being shown ---
  // A folder or a tag has saved views; the one last used here is shown, else the first. Without any, the implicit
  // view is shown: the layout remembered above and what is adjusted on the page.
  const scope: ViewScope | null =
    source.kind === 'folder' ? { folder: source.folder } : source.kind === 'tag' ? { tag: source.tag } : null
  const views = useViews(scope)
  const writingViews = useViewsBusy(scope)
  const viewsPending = scope !== null && views.isPending
  const idKey = viewIdKey(
    spaceId ?? '',
    source.kind,
    source.kind === 'folder' ? source.folder : source.kind === 'tag' ? source.tag : '',
  )
  const sortParam = params.get('sort')
  // In a folder or a tag "sort=" is a change too: the listing's default order on a view that sorts otherwise (a sort set
  // back to what the view said before a save of the person).
  const urlSort =
    sortParam !== null &&
    (SORTS.includes(sortParam as SortKey) || (scope !== null && (sortParam === '' || SORT_WORDS.test(sortParam))))
      ? sortParam
      : null
  const implicit: ViewState = { ...DEFAULT_STATE, layout: chosen }
  // The working copy of the view shown, and the tabs as they go with it (see useWorkingCopy and lib/workingCopy).
  const working = useWorkingCopy(
    scope !== null,
    idKey,
    views.data,
    { view: params.get('view'), sort: urlSort },
    writingViews,
    (list, wc) => {
      const v = list.find((x) => x.id === wc.viewKey)
      return v ? stateOfView(v) : implicit
    },
  )
  const saved = useMemo(() => working.list?.views ?? [], [working.list])
  const wc = working.wc
  // While the person's own write of the views is on its way, the tabs, the tools of the view and the sort are off.
  const busy = scope !== null && working.busy
  // The view of the working copy; when the views read cannot place it (they did not come after a write), another view
  // may be shown, without the working copy (it is never put on another view).
  const own = scope ? (saved.find((v) => v.id === wc.viewKey) ?? null) : null
  const active = scope ? (own ?? viewAtMark(saved, wc.viewKey) ?? saved[0] ?? null) : null
  const base: ViewState = active ? stateOfView(active) : implicit
  const mine = own !== null || (active === null && wc.viewKey === '')
  const patch = scope && mine ? wc.patch : {}
  const state: ViewState = scope ? { ...base, ...patch } : { ...base, sort: urlSort ?? base.sort }
  const modified = active !== null && !sameState(state, base)
  // A view sorted by hand (the pages it keeps in `order`), and how many pages the folder or tag has: over the most an
  // order holds, it cannot be ordered by hand.
  const tree = useTree()
  const tagList = useTags()
  const scopeCount =
    source.kind === 'folder'
      ? (tree.data?.folders.find((f) => f.path === source.folder)?.pages ?? null)
      : source.kind === 'tag'
        ? (tagList.data?.tags.find((x) => x.tag === source.tag)?.pages ?? null)
        : null
  const manual = useManualOrder({
    scope,
    active,
    state,
    list: working.list,
    write: write && working.list !== null,
    busy,
    begin: working.begin,
    end: working.end,
    count: scopeCount,
  })

  const setPatch = (p: Partial<ViewState>) => {
    if (mine) working.edit(p, base)
  }
  const setSort = (to: string) => {
    if (scope) return setPatch({ sort: to })
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        // What the listing already does needs no word in the address.
        if (to === base.sort || (source.kind !== 'search' && normSort(to) === normSort(base.sort))) next.delete('sort')
        else next.set('sort', to)
        return next
      },
      { replace: true, state: entryState },
    )
  }
  // The address shows the sort of the working copy, with the view it belongs to, so a reload or "back" finds it again
  // and never puts it on another view.
  const scoped = scope !== null
  const wantSort = wc.patch.sort ?? null
  const wantView = wantSort !== null && wc.viewKey !== '' ? wc.viewKey : null
  useEffect(() => {
    if (!scoped || (params.get('sort') === wantSort && params.get('view') === wantView)) return
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of [
          ['sort', wantSort],
          ['view', wantView],
        ] as const) {
          if (v === null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true, state: entryState },
    )
  }, [scoped, params, setParams, wantSort, wantView, entryState])

  // What the layouts need: the table and the board a folder with a type (the board a single-choice field of it), a tag's
  // board a field a view named, reading any folder or tag. While the types are on their way the choice is kept.
  const groupFields = groupFieldsOf(type, source.kind === 'folder' ? t.ftable.columns.source : '')
  const group = state.group || groupFields[0]?.key || ''
  const typesPending = source.kind === 'folder' && types.isPending
  const tableOk = typeName !== ''
  const boardOk = source.kind === 'folder' ? group !== '' : source.kind === 'tag' && state.group !== ''
  const readOk = scope !== null
  const mode: ListViewMode =
    state.layout === 'table' && !tableOk && !typesPending
      ? 'list'
      : state.layout === 'board' && !boardOk && !typesPending
        ? 'list'
        : (state.layout === 'read' || state.layout === 'calendar' || state.layout === 'timeline') && !readOk
          ? 'list'
          : state.layout
  const setMode = (m: ListViewMode) => {
    if (active) setPatch({ layout: m })
    else setImplicit(m)
  }
  const isTable = mode === 'table'
  // The calendar and the timeline have their own order, and their own range of days: no sort.
  const ranged = mode === 'calendar' || mode === 'timeline'
  const listLike = mode === 'list' || mode === 'cards'
  // Which parts of the sort are sent: the listing's own default needs no word.
  // `manual` needs the view that keeps the order: without one (the implicit view) it is the listing's own.
  const sortQ =
    source.kind === 'search'
      ? state.sort
      : state.sort === MANUAL
        ? manual.on
          ? MANUAL
          : ''
        : normSort(state.sort) === '-updated'
          ? ''
          : state.sort
  const filters: PropFilter[] = state.filter
  const capture = useQuickCapture()
  const isInbox = source.kind === 'folder' && source.folder === spaces.find((s) => s.id === spaceId)?.inbox
  const [rawSelection, setSelection] = useState<Selection>(emptySelection)
  const [viewRows, setViewRows] = useState<Record<string, PageSummary[]>>({})
  const publishRows = useCallback((part: string, rows: PageSummary[]) => {
    setViewRows((prev) => {
      const names = (l: PageSummary[]) => l.map((p) => `${p.id}\t${p.label}`).join('\n')
      if (names(prev[part] ?? []) === names(rows)) return prev
      const next = { ...prev }
      if (rows.length === 0) delete next[part]
      else next[part] = rows
      return next
    })
  }, [])

  const isSearch = source.kind === 'search'
  // A phone, or a page too narrow for a table beside the sidebar: the rows of a phone, and no sort select.
  const phone = useIsMobile()
  // The room the listing has: the main column, less a side peek beside it (see PeekBeside).
  const [column, setColumn] = useState<HTMLElement | null>(null)
  const columnWidth = useColumnWidth(column)
  const mainNarrow = useMainBelow(PHONE_ROWS)
  const columnNarrow = useWidthBelow(columnWidth, PHONE_ROWS)
  const narrow = mainNarrow || columnNarrow
  const mobile = phone || narrow
  // What the folder's listing is filtered by besides the saved view's filters: chips above the table.
  const [tableFilters, setTableFilters] = useState<TableFilters>(noFilters)
  const [mixed, setMixedState] = useState(() => prefsStore().read('pb.files.mixed') === true)
  const setMixed = (v: boolean) => {
    prefsStore().write('pb.files.mixed', v)
    setMixedState(v)
  }
  const isFolder = source.kind === 'folder'
  // A view sorted by hand shows its pages as plain rows (or cards) whatever the width: the rows of a table or a phone
  // have their own order and their own actions.
  const filesTable = isFolder && mode === 'list' && !mobile && !manual.on
  const filesPhone = isFolder && mode === 'list' && mobile && !manual.on
  // What the rows can show besides the title and the date. The table has columns for the rest; what a search found has
  // its text and its folder always.
  const details: readonly Detail[] =
    mode !== 'list' || isSearch ? [] : filesTable ? ['text'] : detailsFor(source.kind !== 'folder')
  const [shownDetails] = useListDetails()
  // The sort select and, in a narrow bar, the same choices in the view menu. Search defaults to relevance; everything
  // else to newest first; a view can sort by a property, which the plain choices do not name.
  const sortValue = isSearch ? state.sort : normSort(state.sort) === '-updated' ? '' : state.sort
  const onSort = (v: string) => setSort(isSearch ? v : v || '-updated')
  // "Manual" is for a view that is saved (the order is kept in it), in a folder or a tag.
  const manualOffered = active !== null || state.sort === MANUAL
  const sortChoices: (readonly [string, string])[] = [
    ['', isSearch ? t.list.sorts.relevance : t.list.sorts['-updated']],
    ...SORTS.filter((k) => isSearch || k !== '-updated').map((k) => [k, t.list.sorts[k]] as const),
    ...(manualOffered ? [[MANUAL, t.list.sorts.manual] as const] : []),
    ...(state.sort !== '' && !SORTS.includes(state.sort as SortKey) && state.sort !== MANUAL
      ? [[state.sort, t.views.customSort(state.sort.replace(/^-?(prop:)?/, ''))] as const]
      : []),
  ]
  const extra = isFolder ? filterParams(tableFilters) : {}
  const filtered = filterCount(tableFilters) > 0
  // A folder's own listing, in rows or cards, with nothing narrowing it, shows the folder's pinned pages first.
  const pinsOn = isFolder && listLike && filters.length === 0 && !filtered && !manual.on

  const query = usePageList(
    {
      ...(source.kind === 'folder' ? { folder: source.folder } : {}),
      // "最近" is every page, newest first, wherever it lives.
      ...(source.kind === 'recent' ? { folder: '', recursive: true } : {}),
      ...(source.kind === 'tag' ? { tag: [source.tag] } : {}),
      ...(source.kind === 'search' ? { ...source.filters, q: source.q } : {}),
      ...(sortQ ? { sort: sortQ as ListParams['sort'] } : {}),
      ...(manual.on && active ? { view: active.id } : {}),
      ...(filters.length || extra.filter ? { filter: [...filters, ...(extra.filter ?? [])] } : {}),
      ...(extra.tag ? { tag: extra.tag } : {}),
      ...(extra.createdFrom ? { createdFrom: extra.createdFrom } : {}),
      ...(extra.createdTo ? { createdTo: extra.createdTo } : {}),
      ...(extra.updatedFrom ? { updatedFrom: extra.updatedFrom } : {}),
      ...(extra.updatedTo ? { updatedTo: extra.updatedTo } : {}),
      ...(filesTable && type ? { props: true } : {}),
      ...(pinsOn ? { pins: 'first' as const } : {}),
    },
    listLike && !viewsPending,
    isFolder,
  )
  // Read before the status checks below narrow `query` (a failed "load more" leaves the list in place).
  const nextError = query.isFetchNextPageError ? query.error : null
  const fetchNext = query.fetchNextPage
  const pages = query.data?.pages
  const items = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages])
  // The pinned pages come with the first page of the listing, with the rev a reorder is based on.
  const pinned = useMemo(() => (pinsOn ? (pages?.[0]?.pinned ?? []) : []), [pinsOn, pages])
  const pinsRev = pages?.[0]?.pinsRev ?? ''
  const spaceName = ops?.spaceName ?? t.nav.rootFolder
  const title = titleOf(source, spaceName)
  useDocumentTitle(`${title} · ${t.appName}`)

  // Subfolders, from the tree: it lists every folder with the pages directly in it.
  // They are not listed while the pages are filtered: a folder has none of the things a filter asks about.
  const folders = useMemo(
    () => (source.kind === 'folder' && ops && !filtered ? childFolders(ops.index, source.folder) : []),
    [source, ops, filtered],
  )
  // Kept while nothing it is made of changes: the table measures its cells again only when its rows change.
  const tableRows = useMemo<TableRow[]>(
    () => (filesTable || filesPhone ? arrangeRows(folders, items, mixed, state.sort || '-updated') : []),
    [filesTable, filesPhone, folders, items, mixed, state.sort],
  )

  // Everything selectable, in the order shown (for shift-click ranges).
  const lookup = new Map<string, FileItem>()
  for (const f of folders) lookup.set(itemKey(folderItem(f)), folderItem(f))
  for (const p of pinned) lookup.set(itemKey(pageItem(p)), pageItem(p))
  for (const p of items) lookup.set(itemKey(pageItem(p)), pageItem(p))
  // The table and the board draw their own rows: they say which pages they show (in the order they show them).
  const viewPages =
    isTable || mode === 'board'
      ? Object.keys(viewRows)
          .sort()
          .flatMap((k) => viewRows[k])
      : []
  for (const p of viewPages) lookup.set(itemKey(pageItem(p)), pageItem(p))
  // Ranges (shift-click) follow what is on the screen, the pinned pages first.
  const order = [
    ...pinned.map((p) => itemKey(pageItem(p))),
    ...(filesTable || filesPhone
      ? tableRows.map(rowKey)
      : isTable || mode === 'board'
        ? viewPages.map((p) => itemKey(pageItem(p)))
        : [...lookup.keys()].filter((k) => !pinned.some((p) => itemKey(pageItem(p)) === k))),
  ]
  // The pages in the order shown, for the side peek's previous and next.
  const peekOrder = order.filter((k) => k.startsWith('p:')).map((k) => k.slice(2))
  const selection = prune(rawSelection, order)
  const selected = [...selection.keys].map((k) => lookup.get(k)).filter((i): i is FileItem => !!i)
  const clear = () => setSelection(emptySelection())

  // What the table and the board need to select pages: nothing without `write` or `erase` (or without the file operations).
  const bulk: BulkSelect | null =
    ops && selectable
      ? {
          selected: new Set([...selection.keys].filter((k) => k.startsWith('p:')).map((k) => k.slice(2))),
          pick: (id, mods) => setSelection(applyClick(order, selection, `p:${id}`, mods)),
          setMany: (ids, on) => {
            const keys = new Set(selection.keys)
            for (const id of ids) {
              if (on) keys.add(`p:${id}`)
              else keys.delete(`p:${id}`)
            }
            setSelection({ keys, anchor: selection.anchor })
          },
          publish: publishRows,
        }
      : null

  const stateOfRow = (r: TableRow): EntryState => stateOf(r.kind === 'page' ? pageItem(r.page) : folderItem(r.folder))
  const stateOf = (item: FileItem): EntryState => {
    const key = itemKey(item)
    return {
      selected: selection.keys.has(key),
      selecting: selection.keys.size > 0,
      pick: (mods) => setSelection(applyClick(order, selection, key, mods)),
      // Dragging something that is selected drags the whole selection.
      dragItems: () => (selection.keys.has(key) ? selected : [item]),
    }
  }

  // Delete or Backspace asks to delete the selection; Escape lets go of it.
  // Not while typing, while a dialog or menu has the keyboard, or in a side peek (whose keys are its page's).
  useEffect(() => {
    if (selection.keys.size === 0 || !ops || !selectable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (
        (e.target as Element | null)?.closest?.(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [data-slot="peek"]',
        )
      )
        return
      if (e.key === 'Escape') clear()
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        ops.confirmDelete(selected, clear)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // `selected` and `clear` are rebuilt on every render; what matters is the selection itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, ops, selectable])

  const newPage = async (extra?: Record<string, unknown>) => {
    setCreating(true)
    const folder = source.kind === 'folder' ? source.folder : ''
    const base = source.kind === 'tag' ? { tags: [source.tag] } : undefined
    const meta = extra ? { ...base, ...extra } : base
    // With the file operations the person may be asked for a template first; they open the page (and tell a failure).
    if (ops) {
      try {
        await ops.newPage(folder, meta)
      } finally {
        setCreating(false)
      }
      return
    }
    try {
      const page = await create.mutateAsync({ folder, ...(meta ? { meta } : {}), body: '', tz: tzOffset() })
      navigate(urls.page(page.id))
    } catch (e) {
      toast.error(t.fmt.labeled(t.list.createFailed, e instanceof Error ? e.message : ''))
      setCreating(false)
    }
  }

  // The fields of the calendar and the timeline: a view's own, else the type's first date (the calendar's default is the
  // day a page was created, a timeline's end is none). A page made from a day of a calendar gets that day in the field.
  const dateKey = state.date
  const createOnDay =
    write && scope && dateKey !== '' && dateKey !== CREATED && !creating
      ? (day: Day) => void newPage({ [dateKey]: day })
      : undefined
  const heading = useRef<HTMLHeadingElement>(null)
  const folderName =
    source.kind === 'folder' && source.folder !== '' ? baseName(source.folder) : (ops?.spaceName ?? t.nav.rootFolder)
  const icon = PAGE_ICONS[source.kind === 'recent' ? 'recent' : source.kind === 'tag' ? 'tags' : 'search']
  const empty = emptyText(source, write)
  const treeReady = source.kind !== 'folder' || !ops || ops.ready
  const nothing =
    listLike &&
    !query.isPending &&
    !query.isError &&
    items.length === 0 &&
    pinned.length === 0 &&
    folders.length === 0 &&
    treeReady

  // Another way of looking at the same pages: it fades in, under the tools, which stay.
  const listing = useOpening<HTMLDivElement>(mode)

  return (
    <PeekProvider order={peekOrder}>
      <TopBar
        up={source.kind === 'folder' && source.folder !== '' ? urls.folder(parentOf(source.folder)) : urls.home()}
        // What can be done with a selection takes the place of the listing's own controls, and back.
        actionsKey={selection.keys.size > 0 && ops && selectable ? 'selection' : 'listing'}
        actions={
          selection.keys.size > 0 && ops && selectable ? (
            <SelectionBar
              count={selection.keys.size}
              pagesOnly={selected.every((i) => i.kind === 'page')}
              onSetField={write ? () => ops.chooseSetField(selected, type, clear) : undefined}
              onTags={write ? () => ops.chooseTags(selected, clear) : undefined}
              onMove={write ? () => ops.chooseMove(selected, clear) : undefined}
              onDelete={() => ops.confirmDelete(selected, clear)}
              onClear={clear}
            />
          ) : (
            <>
              <BarGroup>
                {/* In a table the headers of the columns sort. As wide as its longest choice (a select sizes itself so
                  when its width is auto), so no choice is cut; from the first fold of the bar it is in the menu. */}
                {!isTable && !filesPhone && !ranged && (
                  <div className={`relative ${hideFrom[FOLD.sort]}`}>
                    <NativeSelect
                      wrapperClassName="w-auto"
                      className="h-9 w-auto text-[0.8rem] pointer-coarse:text-base!"
                      aria-label={t.list.sort}
                      disabled={busy}
                      value={sortValue}
                      onChange={(e) => onSort(e.target.value)}
                    >
                      {/* Search defaults to relevance; everything else to newest first. */}
                      <option value="">{isSearch ? t.list.sorts.relevance : t.list.sorts['-updated']}</option>
                      {SORTS.filter((s) => isSearch || s !== '-updated').map((s) => (
                        <option key={s} value={s}>
                          {t.list.sorts[s]}
                        </option>
                      ))}
                      {/* A view can sort by a property, which the plain choices do not name. */}
                      {manualOffered && <option value={MANUAL}>{t.list.sorts.manual}</option>}
                      {state.sort !== '' && !SORTS.includes(state.sort as SortKey) && state.sort !== MANUAL && (
                        <option value={state.sort}>{t.views.customSort(state.sort.replace(/^-?(prop:)?/, ''))}</option>
                      )}
                    </NativeSelect>
                  </div>
                )}
                <ViewSwitch
                  mode={mode}
                  onChange={setMode}
                  table={tableOk}
                  board={boardOk || typesPending}
                  read={readOk}
                  dated={readOk}
                  disabled={busy}
                  sort={
                    !isTable && !filesPhone && !ranged
                      ? { value: sortValue, onChange: onSort, choices: sortChoices }
                      : undefined
                  }
                  create={
                    write && source.kind === 'folder' && ops
                      ? { label: t.manage.newFolder, onSelect: () => ops.newFolder(source.folder) }
                      : undefined
                  }
                  newPage={
                    write && phone
                      ? { label: t.list.newPage, disabled: creating, onSelect: () => void newPage() }
                      : undefined
                  }
                  details={details}
                />
                {write && source.kind === 'folder' && ops && (
                  <Button
                    variant="ghost"
                    className={`${topBarButton} ${hideFrom[FOLD.create]}`}
                    onClick={() => ops.newFolder(source.folder)}
                    title={t.manage.newFolder}
                    aria-label={t.manage.newFolder}
                  >
                    <FolderPlus />
                  </Button>
                )}
              </BarGroup>
              {write && !phone && (
                <Button
                  size="lg"
                  onClick={() => void newPage()}
                  disabled={creating}
                  aria-label={t.list.newPage}
                  className="pointer-coarse:rounded-full fold-4:w-9 fold-4:px-0"
                >
                  {creating ? <Spinner /> : <FilePlus2 />}
                  <span className={hideFrom[FOLD.secondary]}>{creating ? t.list.creating : t.list.newPage}</span>
                </Button>
              )}
            </>
          )
        }
      >
        {/* While something is selected the count takes this place on a phone (the selection bar). */}
        <div
          className={`flex min-w-0 items-center gap-2 ${selection.keys.size > 0 && ops && selectable ? 'fold-3:hidden' : ''}`}
        >
          {source.kind === 'folder' ? (
            phone ? (
              <BarPageTitle of={heading} text={folderName} />
            ) : (
              <Breadcrumbs folder={source.folder} />
            )
          ) : (
            <BarTitle icon={icon} of={heading}>
              {title}
            </BarTitle>
          )}
        </div>
      </TopBar>

      <PeekBeside column={columnWidth} setColumn={setColumn}>
        <FileContextMenu
          className="flex w-full flex-1 flex-col"
          resolve={(key) => {
            const item = lookup.get(key)
            return item ? (selection.keys.has(key) ? selected : [item]) : null
          }}
          emptyParent={source.kind === 'folder' ? source.folder : undefined}
          onSelect={(key) => setSelection({ keys: new Set([key]), anchor: key })}
          afterAction={clear}
        >
          <div
            ref={listing}
            className={`mx-auto w-full flex-1 px-2 py-4 @xl/main:px-4 ${mode === 'cards' ? 'max-w-7xl' : isTable || filesTable || mode === 'board' || ranged ? 'max-w-[96rem]' : 'max-w-3xl'}`}
          >
            {/* A narrow window has no path and no name in the middle of its bar: the list says its name here, and the bar
              once this has gone under it. */}
            <PageHeading ref={heading} className="px-2">
              {source.kind === 'folder' ? folderName : title}
            </PageHeading>
            {above && <div className="mb-2">{above}</div>}
            {/* The view tabs (or just the button for a new view) and the Sort and filter button share one row, which
              wraps when there is no room, so a phone does not spend a row on a lone "+". */}
            <div
              key={viewsPending ? 'waiting' : 'tools'}
              data-stands="all"
              className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 pb-fade empty:hidden [&>[data-slot=filter-bar]]:mb-0 [&>[data-slot=view-bar]]:mb-0"
            >
              {scope && viewsPending && (
                <>
                  <Skeleton className="h-8 w-24 pointer-coarse:h-9" />
                  {isFolder && listLike && <Skeleton className="h-8 w-20 pointer-coarse:h-9" />}
                </>
              )}
              {scope && !viewsPending && (
                <ViewBar
                  scope={scope}
                  views={saved}
                  rev={working.list?.rev ?? ''}
                  active={active}
                  working={state}
                  modified={modified && mine}
                  write={write && working.list !== null}
                  busy={busy}
                  onPick={working.pick}
                  onBegin={working.begin}
                  onEnd={working.end}
                  onRevert={working.revert}
                />
              )}
              {isFolder && (mode === 'list' || mode === 'cards') && !viewsPending && (
                <FilterBar
                  filters={tableFilters}
                  onChange={setTableFilters}
                  type={type}
                  sort={state.sort}
                  onSort={setSort}
                  sortDisabled={busy}
                  mobile={mobile}
                  headerSort={filesTable}
                  manual={manualOffered}
                  folders={filesTable ? { mixed, onToggle: () => setMixed(!mixed) } : undefined}
                />
              )}
            </div>
            <Reveal open={views.isError}>
              <p className="mb-2 text-xs text-muted-foreground">{t.views.loadFailed}</p>
            </Reveal>
            {scope && !viewsPending && (typeName !== '' || source.kind === 'tag' || filters.length > 0 || ranged) && (
              <ViewTools
                isTag={source.kind === 'tag'}
                type={type}
                state={{ ...state, layout: mode }}
                group={group}
                onChange={setPatch}
                disabled={busy}
              />
            )}
            {/* Mounted once the views are read, so what is pinned already is simply there. */}
            {!viewsPending && (
              <Reveal open={pinned.length > 0}>
                {pinned.length > 0 && (
                  <PinnedSection
                    folder={source.kind === 'folder' ? source.folder : ''}
                    pinned={pinned}
                    rev={pinsRev}
                    cards={mode === 'cards'}
                    urls={urls}
                    stateOf={stateOf}
                    narrow={mobile}
                  />
                )}
              </Reveal>
            )}
            {!filesTable &&
              !filesPhone &&
              folders.length > 0 &&
              (mode === 'cards' ? (
                <Rows className="mb-4 grid grid-cols-1 gap-3 @md/main:grid-cols-2 @min-[46rem]/main:grid-cols-3 @min-[62rem]/main:grid-cols-4">
                  {folders.map((f) => (
                    <FolderCard key={f.path} folder={f} urls={urls} state={stateOf(folderItem(f))} />
                  ))}
                </Rows>
              ) : (
                <EntryRows
                  rows={folders.map((folder): TableRow => ({ kind: 'folder', folder }))}
                  spansFolders={false}
                  stateOf={stateOfRow}
                  tapPicks={mobile}
                  className={items.length > 0 ? 'mb-px' : ''}
                />
              ))}

            {(viewsPending && !listLike) || (typesPending && !listLike) ? (
              WAITING
            ) : isTable && source.kind === 'folder' ? (
              typeName === '' ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <TableView
                  waiting={WAITING}
                  bulk={bulk}
                  folder={source.folder}
                  typeName={typeName}
                  type={type}
                  sort={sortQ === MANUAL ? undefined : sortQ || undefined}
                  onSort={setSort}
                  sortDisabled={busy}
                  filters={filters}
                  hidden={state.hidden}
                />
              )
            ) : mode === 'board' && scope ? (
              <>
                {manual.tooMany && (
                  <p
                    role="note"
                    data-slot="manual-note"
                    className="mb-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
                  >
                    {t.list.manual.tooMany(MAX_ORDER)}
                  </p>
                )}
                <BoardView
                  waiting={WAITING}
                  bulk={bulk}
                  scope={scope}
                  type={type}
                  group={source.kind === 'folder' ? group : state.group}
                  sort={sortQ || undefined}
                  filters={filters}
                  cardFields={state.cardFields}
                  manual={manual.on && active ? { ...manual, view: active.id } : null}
                />
              </>
            ) : mode === 'calendar' && scope ? (
              <CalendarView
                waiting={WAITING}
                scope={scope}
                field={state.date}
                filters={filters}
                compact={mobile}
                onCreate={createOnDay}
              />
            ) : mode === 'timeline' && scope ? (
              <TimelineView
                waiting={WAITING}
                scope={scope}
                type={type}
                start={state.start}
                end={state.end}
                filters={filters}
                compact={mobile}
              />
            ) : mode === 'read' && scope ? (
              <ReadingView
                waiting={WAITING}
                params={{
                  ...('folder' in scope ? { folder: scope.folder } : { tag: [scope.tag] }),
                  ...(sortQ ? { sort: sortQ as ListParams['sort'] } : {}),
                  ...(manual.on && active ? { view: active.id } : {}),
                  ...(filters.length ? { filter: filters } : {}),
                }}
              />
            ) : viewsPending || query.isPending ? (
              // One shape from the first frame: what the views say comes before the pages, in the same place.
              <PageEntriesSkeleton
                height={isSearch ? ROW_FOUND : details.some((d) => shownDetails.has(d)) ? ROW_TWO : ROW_ONE}
              />
            ) : query.isError ? (
              <ErrorState
                error={query.error}
                message={t.fmt.labeled(t.list.loadFailed, query.error.message)}
                onRetry={() => void query.refetch()}
              />
            ) : nothing ? (
              <div className="flex flex-col items-center gap-3 py-20 text-center pb-fade">
                <p className="text-sm text-muted-foreground">
                  {filtered ? t.ftable.nothingMatches : isInbox ? t.inbox.empty : empty.main}
                </p>
                {filtered && (
                  <Button variant="outline" size="sm" onClick={() => setTableFilters(noFilters())}>
                    {t.ftable.clearFilters}
                  </Button>
                )}
                {empty.hint && <p className="text-xs text-muted-foreground">{empty.hint}</p>}
                {write && isInbox && (
                  <Button size="sm" onClick={capture.open} disabled={!capture.available}>
                    <PenLine />
                    {t.inbox.emptyAction}
                  </Button>
                )}
                {write && source.kind === 'folder' && !isInbox && ops && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => void newPage()} disabled={creating}>
                      <FilePlus2 />
                      {t.manage.newPage}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => ops.newFolder(source.folder)}>
                      <FolderPlus />
                      {t.manage.newFolder}
                    </Button>
                  </div>
                )}
                {write && source.kind !== 'search' && source.kind !== 'folder' && !isInbox && (
                  <Button variant="outline" size="sm" onClick={() => void newPage()} disabled={creating}>
                    <FilePlus2 />
                    {t.list.newPage}
                  </Button>
                )}
              </div>
            ) : (filesTable || filesPhone) && tableRows.length > 0 ? (
              <>
                {filesTable ? (
                  <FolderTable
                    folderPath={source.kind === 'folder' ? source.folder : ''}
                    rows={tableRows}
                    type={type}
                    sort={state.sort}
                    onSort={setSort}
                    sortDisabled={busy}
                    stateOf={stateOfRow}
                    selected={selection.keys}
                    onSelect={(next, tick) =>
                      setSelection(
                        tick?.shift
                          ? applyClick(order, selection, tick.id, { shift: true })
                          : { keys: next, anchor: tick && next.has(tick.id) ? tick.id : null },
                      )
                    }
                    loading={false}
                    hasNext={!!query.hasNextPage}
                    loadingMore={query.isFetchingNextPage}
                    onLoadMore={() => void fetchNext()}
                    empty={null}
                    defaultHidden={state.hidden}
                  />
                ) : (
                  <PhoneRows
                    rows={tableRows}
                    stateOf={stateOfRow}
                    hasNext={!!query.hasNextPage}
                    loadingMore={query.isFetchingNextPage}
                    onLoadMore={() => void fetchNext()}
                  />
                )}
                {nextError && (
                  <ErrorState error={nextError} message={nextError.message} onRetry={() => void fetchNext()} />
                )}
                <p className="py-2 text-center text-xs text-muted-foreground">
                  {query.hasNextPage ? t.list.loaded(items.length) : t.list.allLoaded(items.length)}
                </p>
              </>
            ) : items.length > 0 ? (
              <>
                {manual.tooMany && (
                  <p
                    role="note"
                    data-slot="manual-note"
                    className="mb-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
                  >
                    {t.list.manual.tooMany(MAX_ORDER)}
                  </p>
                )}
                {manual.on ? (
                  <ManualList
                    items={items}
                    cards={mode === 'cards'}
                    enabled={manual.enabled}
                    locked={manual.locked}
                    commit={manual.commit}
                    urls={urls}
                    showFolder={source.kind !== 'folder'}
                  />
                ) : mode === 'cards' ? (
                  // Columns flow top to bottom, so short and long pieces pack together.
                  <Rows className="columns-1 gap-3 @xl/main:columns-2 @min-[62rem]/main:columns-3 @min-[78rem]/main:columns-4">
                    {items.map((p) => (
                      <PageCard key={p.id} page={p} urls={urls} state={stateOf(pageItem(p))} />
                    ))}
                  </Rows>
                ) : (
                  <EntryRows
                    rows={items.map((page): TableRow => ({ kind: 'page', page }))}
                    spansFolders={source.kind !== 'folder'}
                    stateOf={stateOfRow}
                    tapPicks={mobile}
                    query={source.kind === 'search' ? source.q : undefined}
                  />
                )}
                <div className="flex flex-col items-center gap-2 py-6">
                  {query.hasNextPage ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void fetchNext()}
                      disabled={query.isFetchingNextPage}
                    >
                      {query.isFetchingNextPage ? <Spinner /> : null}
                      {query.isFetchingNextPage ? t.list.loadingMore : t.list.loadMore}
                    </Button>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {query.hasNextPage ? t.list.loaded(items.length) : t.list.allLoaded(items.length)}
                  </span>
                  {nextError && (
                    <ErrorState error={nextError} message={nextError.message} onRetry={() => void fetchNext()} />
                  )}
                </div>
              </>
            ) : null}
          </div>
        </FileContextMenu>
      </PeekBeside>
    </PeekProvider>
  )
}
