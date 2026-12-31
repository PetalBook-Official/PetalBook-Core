import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  type RefObject,
} from 'react'
import { Logo } from '@/components/brand/Logo'
import { Link, NavLink, useLocation } from 'react-router'
import {
  ChevronRight,
  Folder,
  FolderOpen,
  FileText,
  FolderPlus,
  Home,
  Inbox,
  LogOut,
  MoreHorizontal,
  PenLine,
  Search,
  Settings,
  Upload,
} from 'lucide-react'
import { hashKey, useQueryClient } from '@tanstack/react-query'
import {
  keys,
  useActiveSpace,
  useFolderPreview,
  useSession,
  useSpaceId,
  useByLinkOnly,
  useSpacePermissions,
  useTagColors,
  useTags,
  useTree,
  useUrls,
} from '@/api/hooks'
import type { Page, PageSummary, TagColor } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { useFolderStyle } from '@/lib/icons/useStyles'
import { TAG_ATTR, TagColorMenu, useOpenTagColorMenu } from '@/components/TagColorMenu'
import { isTagColor } from '@/lib/tagColors'
import { tagPillClass, tagPillStyle } from '@/components/TagChip'
import { useSearchDialog } from '@/components/search/SearchDialog'
import { useOpenSettingsFront } from '@/components/settings/useSettings'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { Button } from '@/components/ui/button'
import { ENTRY_ATTR, FileContextMenu } from '@/components/files/FileContextMenu'
import { useFileOps } from '@/components/files/FileOps'
import { useDragSourceAs } from '@/components/files/dnd'
import { DROP_GROUND, useDropTarget } from '@/components/files/useDropTarget'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from '@/components/ui/sidebar'
import { Reveal, Rows, useOpening } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { boundedNodes, SIDEBAR_FOLDER_ENTRIES } from '@/lib/folderList'
import { loadOpen, pruneOpen, saveOpen, setOpen, type OpenState } from '@/lib/sidebarOpen'
import { useEditorPage, type CurrentPage } from '@/lib/currentPage'
import { buildFolderTree, ancestorsOf, isSameOrUnder, pathAfter, type FileItem, type FolderNode } from '@/lib/folders'
import { t } from '@/i18n'
import { SidebarFavorites } from '@/components/favorites/SidebarFavorites'
import { SidebarTodos } from '@/components/todos/SidebarTodos'
import { SidebarLinks } from '@/components/links/SidebarLinks'
import { useQuickCapture } from './QuickCapture'
import { SidebarToggle } from './SidebarToggle'
import { AppMenuButton } from './AppMenuButton'
import { WindowButtons } from './WindowButtons'
import { useTitleBar } from '@/lib/titleBar'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { isLocalMulti } from '@/lib/localSpaces'
import { inLocalPlace } from '@/lib/shell'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { SpaceSwitcher } from './SpaceSwitcher'
import { settingsPreload } from '@/lib/preload'
import { ThemeToggle } from './ThemeToggle'
import { UserMenu } from './UserMenu'
import { AccountPlaceButton } from '@/components/places/AccountPlaceButton'
import { UpdateCard } from '@/components/update/UpdateCard'
import { viewAsId } from '@/lib/viewAs'
import { exitViewAs } from '@/components/viewas/Banner'
import { PageBehind } from './PageBehind'
import { useDropAvailable } from '@/components/drop/DropShortcut'
import { tdr } from '@/i18n/drop'
import { tps } from '@/i18n/pageSharing'
import { onButton } from '@/i18n/menuWords'
import { PILL, PILL_GROUP } from '@/lib/density'

// A folder that would accept what is being dragged.
const DROP_CLASS = `${DROP_GROUND} text-primary`
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

// Looks like a search box and opens the search dialog (⌘K does too); typing
// happens there, with the results and the filters.
function SearchBox() {
  const { open } = useSearchDialog()
  return (
    <button
      type="button"
      aria-label={t.nav.search}
      aria-haspopup="dialog"
      onClick={open}
      className="flex h-8 w-full touch-hit-y items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-sm text-muted-foreground pointer-coarse:h-9 outline-none transition-colors hover:bg-sidebar-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Search className="size-4" />
      <span className="flex-1 text-left">{t.nav.searchPlaceholder}</span>
      <kbd className="pointer-events-none hidden rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground md:inline">
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  )
}

// The button above the search box.
function QuickNoteButton() {
  const { open, available } = useQuickCapture()
  const { write } = useSpacePermissions()
  // A note is a page: it needs `write`, which is known a moment after the sidebar is there.
  return (
    <Reveal open={write} className="shrink-0">
      <button
        type="button"
        disabled={!available}
        onClick={open}
        className="flex h-8 w-full touch-hit-y items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-sm outline-none pointer-coarse:h-9 transition-colors hover:bg-sidebar-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
      >
        <PenLine className="size-4 text-muted-foreground" />
        <span className="flex-1 text-left">{t.nav.quickNote}</span>
        <kbd className="pointer-events-none hidden rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground md:inline">
          {isMac ? '⌥⇧N' : 'Alt+Shift+N'}
        </kbd>
      </button>
    </Reveal>
  )
}

// The inbox is a folder, so this is a link to its listing. It works before the
// folder exists: the listing is then empty and says how to fill it.
function InboxLink({ inbox, activeFolder }: { inbox: string | undefined; activeFolder: string | null }) {
  const urls = useUrls()
  const ops = useFileOps()
  const { data } = useTree()
  const count = inbox === undefined ? 0 : (data?.folders.find((f) => f.path === inbox)?.pages ?? 0)
  const drop = useDropTarget(inbox ?? '', ops?.index, (items, target) => void ops?.moveTo(items, target))
  if (inbox === undefined) return null
  return (
    <SidebarMenuItem {...drop.props}>
      <SidebarMenuButton
        isActive={activeFolder === inbox}
        render={<NavLink to={urls.folder(inbox)} />}
        className={drop.over ? DROP_CLASS : undefined}
      >
        <Inbox />
        <span>{t.nav.inbox}</span>
      </SidebarMenuButton>
      {count > 0 && <SidebarMenuBadge>{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

// The keys of the rows on screen (a row says so while it is mounted), for the tab stop.
function createRowRegistry() {
  const counts = new Map<string, number>()
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((l) => l())
  return {
    add(key: string) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
      emit()
    },
    remove(key: string) {
      const n = (counts.get(key) ?? 1) - 1
      if (n <= 0) counts.delete(key)
      else counts.set(key, n)
      emit()
    },
    has: (key: string) => counts.has(key),
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => void listeners.delete(notify)
    },
  }
}
type RowRegistry = ReturnType<typeof createRowRegistry>

// A row is on screen as long as it is mounted.
function useTreeRow(ctx: TreeCtx, key: string) {
  const { rows } = ctx
  useEffect(() => {
    rows.add(key)
    return () => rows.remove(key)
  }, [rows, key])
}

// What every row of the folder tree is given.
interface TreeCtx {
  // The folder being viewed, and the page being read, which the tree keeps in view and opens.
  activeFolder: string | null
  keep: string | null
  activePage: string | null
  // The page being read, as its editor holds it (or as it was loaded): shown even when its folder's first entries
  // leave it out.
  current: CurrentPage | null
  isOpen: (p: string) => boolean
  toggle: (p: string) => void
  expand: (p: string) => void
  // The one row of the tree that is a tab stop (the others are reached with the arrow keys), and the way to move it.
  tabKey: string
  focusRow: (key: string) => void
  // The rows that are on screen, so that the tab stop is always on one of them.
  rows: RowRegistry
}

// A row is 32 px tall; on a touch screen 44 px, indented a step more so that the chevron's 44 by 44 px box is beside
// the icon (not over it).
// What is carried from the tree (components/ui/carried) leaves its indent and its chevron there.
const ROW_CLASS = 'pl-(--pad) pointer-coarse:h-11 pointer-coarse:pl-(--padc) in-data-[slot=carried]:pl-3!'
// The indents of a row, by its depth: for a mouse, and for a touch screen (where the chevron has more room).
const rowVars = (depth: number) =>
  ({
    '--pad': `${24 + depth * 12}px`,
    '--padc': `${46 + depth * 12}px`,
    '--cl': `${2 + depth * 12}px`,
    '--clc': `${depth * 12}px`,
  }) as CSSProperties

// The page being read: its address, and what its editor (else the page as it was loaded) says of it. The sidebar only
// looks; it never keeps a page alive or asks for it.
function useCurrentPage(): { id: string | null; page: CurrentPage | null } {
  const { pathname } = useLocation()
  const urls = useUrls()
  const space = useSpaceId()
  const qc = useQueryClient()
  const id = pathAfter(pathname, `${urls.base}/p`) || null
  const live = useEditorPage()
  const loaded = useSyncExternalStore(
    // Told of this page alone: a folder that opens adds its own query to the cache while it is drawn, and the tree must
    // not be drawn again from there.
    (notify) => {
      const hash = id && hashKey(keys.page(space, id))
      return qc.getQueryCache().subscribe((event) => {
        if (event.query.queryHash === hash) notify()
      })
    },
    () => (id ? qc.getQueryData<Page>(keys.page(space, id)) : undefined),
  )
  const page = useMemo((): CurrentPage | null => {
    if (!id) return null
    if (live && live.id === id) return { ...live, live: true }
    if (!loaded) return null
    const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
    const label = str(loaded.meta.title) ?? loaded.path.slice(loaded.path.lastIndexOf('/') + 1).replace(/\.md$/, '')
    return { id, folder: loaded.folder, label, icon: str(loaded.meta.icon), color: str(loaded.meta.color) }
  }, [id, live, loaded])
  return { id, page }
}

// A page of an open folder: a link, highlighted when it is the one being read.
function PageRow({
  page,
  folder,
  depth,
  level,
  active,
  ctx,
}: {
  page: Pick<PageSummary, 'id' | 'label' | 'icon' | 'color'>
  // The folder it is in.
  folder: string
  depth: number
  level: number
  active: boolean
  ctx: TreeCtx
}) {
  const urls = useUrls()
  const row = useRef<HTMLLIElement>(null)
  const key = `p:${page.id}`
  useTreeRow(ctx, key)
  const drag = useDragSourceAs(useSpacePermissions().write, () => [
    { kind: 'page', id: page.id, folder, label: page.label },
  ])
  useEffect(() => {
    if (active) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  return (
    <li ref={row} role="none" className="min-w-0">
      {/* A key of its own, so the folder above is not what a right-click here finds. */}
      <div
        className={`group/menu-item relative ${drag.dragging ? 'opacity-50' : ''}`}
        style={rowVars(depth)}
        {...{ [ENTRY_ATTR]: key }}
        {...drag.props}
      >
        <SidebarMenuButton
          isActive={active}
          render={<NavLink to={urls.page(page.id)} end />}
          title={page.label}
          className={ROW_CLASS}
          role="treeitem"
          aria-level={level}
          data-tree-row={key}
          tabIndex={ctx.tabKey === key ? 0 : -1}
          onFocus={() => ctx.focusRow(key)}
        >
          <PageIcon icon={page.icon} color={page.color} fallback={<FileText />} className="size-4" />
          <span className="truncate">{page.label}</span>
        </SidebarMenuButton>
      </div>
    </li>
  )
}

// The row that says how many entries of a folder are not shown, and goes to the folder's page.
function MoreRow({
  path,
  depth,
  level,
  count,
  ctx,
}: {
  path: string
  depth: number
  level: number
  count: number
  ctx: TreeCtx
}) {
  const urls = useUrls()
  const key = `m:${path}`
  useTreeRow(ctx, key)
  return (
    <li role="none" className="min-w-0">
      <div className="group/menu-item relative" style={rowVars(depth)}>
        {/* A plain link: it is not "the current page" when the folder's own page is open. */}
        <SidebarMenuButton
          render={<Link to={urls.folder(path)} />}
          className={`text-xs text-muted-foreground ${ROW_CLASS}`}
          role="treeitem"
          aria-level={level}
          data-tree-row={key}
          tabIndex={ctx.tabKey === key ? 0 : -1}
          onFocus={() => ctx.focusRow(key)}
        >
          <span className="truncate">{t.nav.moreItems(count)}</span>
        </SidebarMenuButton>
      </div>
    </li>
  )
}

// What is inside an open folder: its subfolders, then its pages (read now, and only now), at most
// SIDEBAR_FOLDER_ENTRIES in all, and a row to the folder's own page for the rest.
function FolderBranch({
  path,
  depth,
  level,
  pages,
  subfolders,
  ctx,
}: {
  path: string
  depth: number
  // The level of the folder, so that of what is in it is one more.
  level: number
  pages: number
  subfolders: FolderNode[]
  ctx: TreeCtx
}) {
  const kids = useMemo(() => boundedNodes(subfolders, ctx.keep, SIDEBAR_FOLDER_ENTRIES), [subfolders, ctx.keep])
  // Subfolders come first: pages only get what they leave of the entries, and nothing is read when that is none.
  const room = Math.max(0, SIDEBAR_FOLDER_ENTRIES - kids.shown.length)
  const wanted = room > 0 && pages > 0
  const preview = useFolderPreview(path, SIDEBAR_FOLDER_ENTRIES + 1, wanted)
  const cur = ctx.current
  // The page being read, in its editor, says what it is called and what its icon is before any listing does.
  const shown = (wanted ? (preview.data ?? []).slice(0, room) : []).map((p) =>
    cur?.live && cur.id === p.id ? { ...p, label: cur.label, icon: cur.icon, color: cur.color } : p,
  )
  const loading = wanted && preview.isPending
  // The page being read is always in view: after the entries, when they leave it out. It is one of the pages that
  // would have been counted as left over, so the rest is one fewer.
  const extra =
    !loading && cur && cur.folder === path && !shown.some((p) => p.id === cur.id) && pages > shown.length ? cur : null
  // Counted from the tree, so it holds while the pages are read; a failed read leaves them all to the folder's page.
  const listed = loading ? Math.min(room, pages) : shown.length + (extra ? 1 : 0)
  const more = subfolders.length - kids.shown.length + Math.max(0, pages - listed)
  return (
    <Rows role="group" className="flex min-w-0 flex-col gap-1 pt-1 pointer-coarse:gap-0 pointer-coarse:pt-0">
      {kids.shown.map((c) => (
        <FolderRow key={c.path} node={c} depth={depth + 1} level={level + 1} ctx={ctx} />
      ))}
      {shown.map((p) => (
        <PageRow
          key={p.id}
          page={p}
          folder={path}
          depth={depth + 1}
          level={level + 1}
          active={ctx.activePage === p.id}
          ctx={ctx}
        />
      ))}
      {extra && (
        <PageRow
          page={{ id: extra.id, label: extra.label, icon: extra.icon, color: extra.color }}
          folder={path}
          depth={depth + 1}
          level={level + 1}
          active
          ctx={ctx}
        />
      )}
      {/* As many as will come, each as tall as a row: the tree says how many pages the folder has. */}
      {loading &&
        Array.from({ length: Math.min(room, pages) }, (_, i) => (
          <li key={`wait-${i}`} role="none" aria-hidden="true" className="flex h-8 items-center pointer-coarse:h-11">
            <Skeleton className="mx-2 h-5 flex-1" />
          </li>
        ))}
      {more > 0 && <MoreRow path={path} depth={depth + 1} level={level + 1} count={more} ctx={ctx} />}
    </Rows>
  )
}

// A folder of the tree.
function FolderRow({ node, depth, level, ctx }: { node: FolderNode; depth: number; level: number; ctx: TreeCtx }) {
  return (
    <FolderItem
      path={node.path}
      name={node.name}
      depth={depth}
      level={level}
      pages={node.pages}
      count={node.total}
      subfolders={node.children}
      ctx={ctx}
    />
  )
}

// A folder of the tree, or the top level (path ""): a chevron that opens it, the link to its page, and the count.
function FolderItem({
  path,
  name,
  depth,
  level,
  pages,
  count,
  subfolders,
  ctx,
}: {
  path: string
  name: string
  depth: number
  level: number
  pages: number
  count: number
  subfolders: FolderNode[]
  ctx: TreeCtx
}) {
  const urls = useUrls()
  const ops = useFileOps()
  const isRoot = path === ''
  const expandable = subfolders.length > 0 || pages > 0
  const open = expandable && ctx.isOpen(path)
  const Icon = isRoot ? Home : open ? FolderOpen : Folder
  const style = useFolderStyle()(path)
  // A dragged item resting on a closed folder opens it, so it can be dropped deeper.
  const drop = useDropTarget(
    path,
    ops?.index,
    (items, target) => void ops?.moveTo(items, target),
    expandable && !open ? () => ctx.expand(path) : undefined,
  )
  // (The top level is no folder that could be moved.)
  const drag = useDragSourceAs(useSpacePermissions().write && !isRoot, () => [{ kind: 'folder', path }])
  const row = useRef<HTMLLIElement>(null)
  const active = ctx.activeFolder === path
  const key = `f:${path}`
  useTreeRow(ctx, key)
  // The folder being viewed is brought into view.
  useEffect(() => {
    if (active) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  return (
    <li ref={row} role="none" className="min-w-0">
      {/* The top level is a place to drop onto, not a folder to rename, move or delete: no entry for the menu. */}
      <div
        className={`group/menu-item relative ${drag.dragging ? 'opacity-50' : ''}`}
        style={rowVars(depth)}
        {...(isRoot ? {} : { [ENTRY_ATTR]: key })}
        {...drag.props}
        {...drop.props}
      >
        {expandable && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={open ? t.nav.collapse : t.nav.expand}
            aria-expanded={open}
            onClick={() => ctx.toggle(path)}
            data-touch-free=""
            className="absolute top-1.5 left-(--cl) z-10 flex size-5 items-center in-data-[slot=carried]:hidden justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground pointer-coarse:top-0 pointer-coarse:left-(--clc) pointer-coarse:size-11 pointer-coarse:rounded-none"
          >
            <ChevronRight
              className={`size-3.5 transition-transform duration-base ease-move ${open ? 'rotate-90' : ''}`}
            />
          </button>
        )}
        <SidebarMenuButton
          isActive={active}
          render={
            <NavLink
              to={urls.folder(path)}
              end
              // Choosing the folder that is already open opens or closes it instead of going nowhere.
              onClick={(e) => {
                if (active && expandable) {
                  e.preventDefault()
                  ctx.toggle(path)
                }
              }}
            />
          }
          title={isRoot ? undefined : name}
          className={`${drop.over ? DROP_CLASS : ''} ${ROW_CLASS}`}
          role="treeitem"
          aria-level={level}
          aria-expanded={expandable ? open : undefined}
          data-tree-row={key}
          data-tree-path={path}
          tabIndex={ctx.tabKey === key ? 0 : -1}
          onFocus={() => ctx.focusRow(key)}
        >
          <PageIcon
            icon={isRoot ? undefined : style.icon}
            color={isRoot ? undefined : style.color}
            fallback={<Icon />}
            className="size-4"
          />
          <span className="truncate">{name}</span>
        </SidebarMenuButton>
        <SidebarMenuBadge>{count}</SidebarMenuBadge>
      </div>
      <Reveal open={open}>
        <FolderBranch
          path={path}
          depth={depth}
          level={level}
          pages={pages}
          subfolders={isRoot ? [] : subfolders}
          ctx={ctx}
        />
      </Reveal>
    </li>
  )
}

// Up and Down move between the rows on screen, Right opens a folder (and then steps into it), Left closes it (and
// then steps out to the folder above), Home and End go to the first and the last; Enter follows the link.
function onTreeKey(e: KeyboardEvent<HTMLElement>, ctx: TreeCtx) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const row = (e.target as HTMLElement).closest<HTMLElement>('[data-tree-row]')
  if (!row) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-tree-row]')].filter(
    // Not those of a folder that is closing.
    (r) => !r.closest('[inert]'),
  )
  const at = rows.indexOf(row)
  const path = row.dataset.treePath
  const expanded = row.getAttribute('aria-expanded')
  const item = row.closest('li')
  const go = (target: HTMLElement | null | undefined) => {
    e.preventDefault()
    target?.focus()
  }
  switch (e.key) {
    case 'ArrowDown':
      return go(rows[at + 1])
    case 'ArrowUp':
      return go(rows[at - 1])
    case 'Home':
      return go(rows[0])
    case 'End':
      return go(rows[rows.length - 1])
    case 'ArrowRight':
      if (path === undefined || expanded === null) return
      e.preventDefault()
      if (expanded === 'false') ctx.expand(path)
      else go(item?.querySelector<HTMLElement>('[role="group"] [data-tree-row]'))
      return
    case 'ArrowLeft':
      if (path !== undefined && expanded === 'true') {
        e.preventDefault()
        ctx.toggle(path)
        return
      }
      return go(item?.parentElement?.closest('li')?.querySelector<HTMLElement>(':scope > div [data-tree-row]'))
  }
}

// The tree starts below the space itself: its top-level folders sit directly
// under the "Folders" heading, which is the link to the space's own listing.
// The inbox has its own entry above, so it is left out here.
function FolderTree({ activeFolder, inbox }: { activeFolder: string | null; inbox: string | undefined }) {
  const urls = useUrls()
  const space = useSpaceId()
  const current = useCurrentPage()
  const { data, isPending, isError } = useTree()
  const [explicit, setExplicit] = useState<OpenState>(() => loadOpen(space))
  const [rows] = useState(createRowRegistry)
  const [tabWanted, setTabKey] = useState('f:')
  // The tab stop is the row last focused while it is on screen, else the first row (the top level).
  const tabKey = useSyncExternalStore(rows.subscribe, () => (rows.has(tabWanted) ? tabWanted : 'f:'))
  // Folders closed by hand that the page being read (or the folder being viewed) would open: for as long as that is
  // what is read. Not kept: the next page opens its folders again.
  const [dismissed, setDismissed] = useState<{ at: string; paths: string[] }>({ at: '', paths: [] })
  const tree = useMemo(
    () => buildFolderTree((data?.folders ?? []).filter((f) => inbox === undefined || !isSameOrUnder(f.path, inbox))),
    [data, inbox],
  )
  // The folders the space has, to forget the ones it no longer has (when the choice is next written).
  const known = useMemo(() => (data ? new Set(['', ...data.folders.map((f) => f.path)]) : null), [data])
  const chosen = useMemo(() => (known ? pruneOpen(explicit, known) : explicit), [explicit, known])
  // The folder being viewed is opened to show its subfolders, and the folder of the page being read to show it.
  const revealed = useMemo(() => {
    const out = new Set(activeFolder ? ancestorsOf(activeFolder) : [])
    if (current.page) {
      out.add(current.page.folder)
      for (const p of ancestorsOf(current.page.folder)) out.add(p)
    }
    return out
  }, [activeFolder, current.page])
  // What the tree keeps in view: the folder being viewed, else the folder of the page being read.
  const keep = activeFolder ?? current.page?.folder ?? null
  const at = `${activeFolder ?? ''}|${current.id ?? ''}`
  const isDismissed = (path: string) => dismissed.at === at && dismissed.paths.includes(path)
  const isOpen = (path: string) => chosen.includes(path) || (revealed.has(path) && !isDismissed(path))
  const remember = (update: (prev: OpenState) => OpenState) =>
    setExplicit((prev) => {
      const next = update(known ? pruneOpen(prev, known) : prev)
      saveOpen(space, next)
      return next
    })
  const top = useMemo(() => boundedNodes(tree.nodes, keep), [tree, keep])
  const toggle = (path: string) => {
    if (isOpen(path)) {
      // Closed: forgotten, and kept shut only while what opened it is what is read.
      remember((prev) => setOpen(prev, path, false))
      if (revealed.has(path)) setDismissed({ at, paths: [...(dismissed.at === at ? dismissed.paths : []), path] })
      // What was a tab stop below it is gone.
      setTabKey(`f:${path}`)
    } else {
      remember((prev) => setOpen(prev, path, true))
      if (isDismissed(path)) setDismissed({ at, paths: dismissed.paths.filter((p) => p !== path) })
    }
  }
  const expand = (path: string) => {
    if (!isOpen(path)) toggle(path)
  }
  const ctx: TreeCtx = {
    activeFolder,
    keep,
    activePage: current.id,
    current: current.page,
    isOpen,
    toggle,
    expand,
    tabKey,
    focusRow: setTabKey,
    rows,
  }

  if (isPending)
    return (
      <div className="space-y-1.5 px-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-6 w-full" />
        ))}
      </div>
    )
  if (isError && !data) return null
  const rootPages = (data?.folders ?? []).find((f) => f.path === '')?.pages ?? 0
  return (
    <>
      <FileContextMenu
        resolve={(key): FileItem[] | null => (key.startsWith('f:') ? [{ kind: 'folder', path: key.slice(2) }] : null)}
      >
        <SidebarMenu role="tree" aria-label={t.nav.folders} onKeyDown={(e) => onTreeKey(e, ctx)}>
          {/* The top of the tree has a row of its own: it is where the pages that are in no folder are found. */}
          <FolderItem
            path=""
            name={t.nav.rootFolder}
            depth={0}
            level={1}
            pages={rootPages}
            count={rootPages}
            subfolders={[]}
            ctx={ctx}
          />
          {top.shown.map((n) => (
            <FolderRow key={n.path} node={n} depth={1} level={1} ctx={ctx} />
          ))}
        </SidebarMenu>
      </FileContextMenu>
      {/* The sidebar lists the first few; the page of all of them has a search. */}
      {top.cut && (
        <NavLink
          to={urls.allFolders()}
          className="mx-2 flex min-h-8 items-center rounded-md px-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:min-h-11 pointer-coarse:min-h-11"
        >
          {t.nav.allFoldersLink((data?.folders ?? []).filter((f) => f.path !== '').length)}
        </NavLink>
      )}
    </>
  )
}

// The heading is the way to the space's top level, and a place to drop things onto it.
function FoldersHeading({ activeFolder }: { activeFolder: string | null }) {
  const urls = useUrls()
  const ops = useFileOps()
  const drop = useDropTarget('', ops?.index, (items, target) => void ops?.moveTo(items, target))
  return (
    <SidebarGroupLabel
      render={<NavLink to={urls.folder('')} aria-current={activeFolder === '' ? 'page' : undefined} />}
      className={`mr-16 cursor-pointer hover:bg-sidebar-accent/70 hover:text-sidebar-foreground ${activeFolder === '' ? 'font-semibold text-sidebar-primary' : ''} ${drop.over ? DROP_CLASS : ''}`}
      {...drop.props}
    >
      {t.nav.folders}
    </SidebarGroupLabel>
  )
}

// The sidebar shows the tags used most; the rest are on the page of all tags.
const TAGS_SHOWN = 10

// Tags are pills in their own color: the ten used most, and a link to the page of all of them (where they can be
// searched, sorted and managed). A right-click, a long press or the "…" on a tag opens a menu to set its color,
// rename, merge or delete it.
function TagCloud({ activeTag }: { activeTag: string | null }) {
  const { data } = useTags()
  const colors = useTagColors()
  const urls = useUrls()
  const tags = useMemo(() => data?.tags ?? [], [data])
  // The listing is by count, most used first. The tag being looked at stays in view even when it is not among them.
  const shown = useMemo(() => {
    const top = tags.slice(0, TAGS_SHOWN)
    const open =
      activeTag === null || top.some((x) => x.tag === activeTag) ? undefined : tags.find((x) => x.tag === activeTag)
    return open ? [...top, open] : top
  }, [tags, activeTag])
  if (tags.length === 0) return null
  return (
    <div className="grid gap-1.5 pb-fade pointer-coarse:gap-2">
      <TagColorMenu colorOf={(tag) => colors.get(tag)} className="px-2">
        <div className={`flex flex-wrap gap-1.5 ${PILL_GROUP}`} role="list" aria-label={t.nav.tags}>
          {shown.map((tag) => (
            <TagLink
              key={tag.tag}
              tag={tag.tag}
              pages={tag.pages}
              color={tag.color}
              to={urls.tag(tag.tag)}
              active={activeTag === tag.tag}
            />
          ))}
        </div>
      </TagColorMenu>
      <NavLink
        to={urls.tags()}
        className="mx-2 flex min-h-8 items-center rounded-md px-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:min-h-11 pointer-coarse:min-h-11"
      >
        {t.nav.allTagsLink(tags.length)}
      </NavLink>
    </div>
  )
}

function TagLink({
  tag,
  pages,
  color: given,
  to,
  active,
}: {
  tag: string
  pages: number
  color: TagColor | undefined
  to: string
  active: boolean
}) {
  const openMenu = useOpenTagColorMenu()
  // A color the client does not know is drawn as none.
  const color = isTagColor(given) ? given : undefined
  return (
    <span role="listitem" {...{ [TAG_ATTR]: tag }} className="group/tag relative inline-flex max-w-full">
      <NavLink
        to={to}
        style={tagPillStyle(color)}
        className={tagPillClass(
          color,
          `${PILL} pr-2 transition-colors hover:brightness-95 dark:hover:brightness-125 ${color ? '' : 'hover:bg-sidebar-accent'} ${active ? (color ? 'ring-2 ring-brand/60' : 'border-brand/50 bg-sidebar-accent text-sidebar-accent-foreground') : ''}`,
        )}
      >
        <span className="max-w-32 truncate">{tag}</span>
        <span className="tabular-nums opacity-70">{pages}</span>
      </NavLink>
      {openMenu && (
        <button
          type="button"
          // For a mouse and the keyboard: the tap area of a touch screen would lie over the tag's own link.
          data-touch-free
          aria-label={t.tagColor.more(tag)}
          title={t.tagColor.menu(tag)}
          onClick={(e) => openMenu(e.currentTarget)}
          className="absolute top-1/2 right-0.5 hidden size-4 -translate-y-1/2 items-center justify-center rounded-full bg-popover text-foreground shadow-sm ring-1 ring-foreground/15 outline-none group-focus-within/tag:flex group-hover/tag:flex focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MoreHorizontal className="size-3" />
        </button>
      )}
    </span>
  )
}

// In a view as a person the account menu is the way out of the view.
export function ExitViewButton({ user, leave }: { user: string; leave?: (back: string) => void }) {
  return (
    <Button
      variant="ghost"
      className="min-w-0 flex-1 justify-start gap-2 px-1.5"
      onClick={() => void exitViewAs(user, leave)}
    >
      <LogOut className="size-4" aria-hidden="true" />
      <span className="truncate">{t.viewAs.exitView}</span>
    </Button>
  )
}

// The sidebar's surface. It is the administration's too: there the app's own contents are gone, the administration puts
// its sections in it (`children` is their place), and folded it keeps a rail of icons instead of leaving.
export function AppSidebar({ app = true, children }: { app?: boolean; children?: ReactNode }) {
  // How far down the app's contents were when the administration took their place: they come back there. Of one space.
  const left = useRef({ space: '', y: 0 })
  return (
    // Below the band of the notice, where that is the window's whole top row (0 otherwise).
    <Sidebar collapsible={app ? 'offcanvas' : 'icon'} className="top-(--band-h) h-[calc(100svh-var(--band-h))]">
      {app && (
        <PageBehind>
          <AppSidebarContent left={left} />
        </PageBehind>
      )}
      {children}
      {/* The administration's sidebar has it at its foot too; its folded rail has no room for it. */}
      {!app && <UpdateCard className="mt-auto px-2 pb-2 group-data-[collapsible=icon]:hidden" />}
    </Sidebar>
  )
}

function AppSidebarContent({ left }: { left: RefObject<{ space: string; y: number }> }) {
  const { pathname } = useLocation()
  const urls = useUrls()
  const session = useSession().data
  const { id, spaces, resolving } = useActiveSpace()
  const ops = useFileOps()
  const { write } = useSpacePermissions()
  const linked = useByLinkOnly()
  const openSettings = useOpenSettingsFront()
  const accounts = session?.mode === 'accounts'
  const dropAvailable = useDropAvailable()
  // The pages opened by a link: the person's own, like the drop area, and on its terms.
  const sharedAvailable = dropAvailable
  const switcher = accounts || isLocalMulti(session)
  const activeFolder = pathAfter(pathname, `${urls.base}/f`)
  const activeTag = pathAfter(pathname, `${urls.base}/t`)
  const current = spaces.find((s) => s.id === id)
  const spaceName = current?.name
  // Until it is known which space it is and what the person may do there, the rows have no address and some of them would
  // come later and push the others down: what is above the folders is drawn at once, then.
  const waiting = !current && resolving
  const treePending = useTree().isPending
  // Another space's folders and tags fade in, also when they are at hand.
  const content = useRef<HTMLDivElement>(null)
  useScrollFadeDown(content)
  useOpening(id ?? '', content)
  useLayoutEffect(() => {
    const el = content.current
    if (el && id && left.current.space === id) el.scrollTop = left.current.y
    return () => {
      if (el && id) left.current = { space: id, y: el.scrollTop }
    }
  }, [id, left, content])
  // On a phone the sidebar is a drawer with the space and its folders: the note, the search, the person and what is with
  // them are in the bar at the bottom of the screen (BottomBar) and on its page "Me".
  const { isMobile } = useSidebar()

  // Beside the page the head's first line is as tall as the top bar, so that what is in the two stands on one line. In a
  // window without a title bar, or with buttons of the system in the page's first row, it is the window's top row. With
  // controls at the left, that line is them and the window's buttons, one group from the left (WindowButtons), and the
  // switcher takes the next line: too little would be left beside them for a space's name. A drawer starts under the top
  // row. A banner takes the row; the line is as tall under it, so that its buttons stand level with the top bar's.
  const bar = useTitleBar()
  const tall = !isMobile
  const top = tall && !bar.banner
  const beside = !(top && bar.start)
  const space = (
    <div className="min-w-0 flex-1">
      {switcher ? (
        <SpaceSwitcher />
      ) : (
        <NavLink to={urls.home()} className="flex items-center gap-2 px-1 max-md:pt-0.5">
          <Logo />
          <SpaceMark icon={current?.icon} />
          <span className="truncate text-sm font-semibold">{spaceName ?? t.appName}</span>
        </NavLink>
      )}
    </div>
  )

  return (
    <>
      <SidebarHeader className={`gap-3 p-3 pb-1 ${tall ? 'pt-0' : ''}`}>
        <div
          data-slot="sidebar-head"
          className={`flex items-center gap-1 ${tall ? '-mx-3 h-(--topbar-row) shrink-0 pr-3 pb-px pl-[max(0.75rem,var(--row-l,0px))]' : ''} ${tall ? (beside ? '-mb-1.5' : '-mb-3') : ''}`}
          {...(bar.on && top ? { 'data-titlebar-row': '' } : {})}
        >
          {beside ? (
            <>
              <AppMenuButton where="sidebar" />
              {space}
              <SidebarToggle where="sidebar" />
            </>
          ) : (
            <WindowButtons where="sidebar" />
          )}
        </div>
        {!beside && <div className="flex">{space}</div>}
        {!isMobile &&
          (waiting ? (
            <>
              <Skeleton className="h-8 w-full rounded-lg pointer-coarse:h-9" />
              <Skeleton className="h-8 w-full rounded-lg pointer-coarse:h-9" />
            </>
          ) : (
            <>
              <QuickNoteButton />
              <SearchBox />
            </>
          ))}
      </SidebarHeader>
      <SidebarContent ref={content} className={`overflow-x-hidden ${scrollFadeUpDownClass}`}>
        <SidebarGroup>
          <SidebarGroupContent>
            {waiting ? (
              <div data-slot="sidebar-waiting" aria-hidden="true" className="flex flex-col gap-1 pointer-coarse:gap-0">
                {Array.from({ length: dropAvailable ? 6 : 3 }, (_, i) => (
                  <SidebarMenuSkeleton key={i} className="pointer-coarse:h-11" />
                ))}
              </div>
            ) : (
              <SidebarMenu className="pb-fade">
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={pathname === urls.home() || pathname === urls.base}
                    render={<NavLink to={urls.home()} end />}
                  >
                    <PAGE_ICONS.home />
                    <span>{t.nav.home}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <InboxLink inbox={current?.inbox || undefined} activeFolder={activeFolder} />
                <SidebarTodos />
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={pathname === urls.recent()} render={<NavLink to={urls.recent()} />}>
                    <PAGE_ICONS.recent />
                    <span>{t.nav.recent}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                {dropAvailable && (
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname === '/drop'}
                      render={<NavLink to="/drop" />}
                      title={`${tdr.nav} (${tdr.shortcut})`}
                    >
                      <PAGE_ICONS.drop />
                      <span>{tdr.nav}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )}
                {sharedAvailable && (
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive={pathname === '/shared'} render={<NavLink to="/shared" />}>
                      <PAGE_ICONS.shared />
                      <span>{tps.shared.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarFavorites />
        <SidebarGroup>
          <FoldersHeading activeFolder={activeFolder} />
          {write && (
            <>
              <SidebarGroupAction
                title={t.nav.newFolder}
                aria-label={t.nav.newFolder}
                onClick={() => ops?.newFolder(activeFolder ?? '')}
              >
                <FolderPlus />
              </SidebarGroupAction>
              {/* Next to "new folder"; brings files into the folder being viewed. */}
              {!linked && (
                <SidebarGroupAction
                  title={onButton(t.nav.import)}
                  aria-label={onButton(t.nav.import)}
                  className="right-9"
                  render={<NavLink to={urls.import(activeFolder ?? '')} />}
                >
                  <Upload />
                </SidebarGroupAction>
              )}
            </>
          )}
          {/* No scroll of its own: the sidebar has one, and the list here is bounded. */}
          <SidebarGroupContent>
            <FolderTree key={id} activeFolder={activeFolder} inbox={current?.inbox} />
          </SidebarGroupContent>
        </SidebarGroup>
        {/* Under the folders, so once their height is known. */}
        {!treePending && (
          <SidebarGroup className="pb-fade">
            <SidebarGroupLabel>
              <PAGE_ICONS.tags className="mr-1.5 size-3.5" />
              {t.nav.tags}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <TagCloud activeTag={activeTag} />
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      {!isMobile && <UpdateCard className="px-2 pb-2" />}
      {!isMobile && (
        <SidebarFooter className="flex-row items-center justify-between gap-1 border-t p-2">
          {viewAsId() !== null && session?.user ? (
            <ExitViewButton user={session.user.id} />
          ) : accounts ? (
            <UserMenu />
          ) : inLocalPlace() ? (
            <AccountPlaceButton />
          ) : null}
          <SidebarLinks
            className="ml-auto flex items-center"
            // With accounts, Settings is in the account menu; a single-user server has no such menu.
            lead={
              !accounts && (
                <Button
                  key="settings"
                  variant="ghost"
                  size="icon"
                  aria-label={t.nav.settings}
                  title={t.nav.settings}
                  onClick={openSettings}
                  {...settingsPreload}
                >
                  <Settings className="size-4" />
                </Button>
              )
            }
            end={<ThemeToggle key="theme" />}
          />
        </SidebarFooter>
      )}
    </>
  )
}
