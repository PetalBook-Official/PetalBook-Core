// The rows of a list on a narrow screen (a phone, or a column too narrow for a table): one anatomy for a page and a
// folder in whatever list they are (a folder's, Recent, a tag, a search), set out by lib/narrowRow.
//
//   [icon]  Title                                        date   [★] [⋯]
//           Subtitle (when the page has one)
//           folder · tag tag +2
//
// The whole row opens it. The "⋯" button, and a long press, open the menu that holds every action, favorite among
// them; the star before the button is only there for a page or folder that is a favorite, so that the state shows
// without a second button on every row. While something is selected the icon is a checkbox and a tap on the row
// selects. Rows are separated by hairlines, 56px at least (44 on a touch screen), and every control is 44px.
//
// A list may have hundreds of rows, so a row does as little as it can. What every row needs alike (the permissions,
// the favorites, the tags' colors, where a row leads) is read once by the list; the menu is the list's one menu
// (FileContextMenu), opened on the row it was asked for. Which chips fit is worked out without reading any row's
// layout: the chips' widths are their texts' widths (lib/textWidth, measured once per text and font) plus what a chip
// adds to its text, and the room is the same for every row of the list. Both are read once from one invisible probe
// row, again when the list changes width or a font loads (one ResizeObserver, on the list). A row is drawn again only
// when what it shows changes: a change of width that moves no row's "+n" draws nothing.

import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, type NavigateFunction } from 'react-router'
import { FileText, Folder as FolderIcon, Star } from 'lucide-react'
import { favoriteKey, useCanFavorite, useFavorites, useSpacePermissions, useTagColors, useUrls } from '@/api/hooks'
import type { TagColor } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { TagPill } from '@/components/TagChip'
import { useFolderStyle, usePageStyle } from '@/lib/icons/useStyles'
import { PinMark } from './PinMark'
import { PublicMark } from './PublicMark'
import { narrowRow, rowFit, type NarrowChip, type NarrowRowModel, type RowMetrics } from '@/lib/narrowRow'
import { rowKey, type TableRow } from '@/lib/folderTable'
import { fontOf, forgetTextWidths, textWidth } from '@/lib/textWidth'
import { absoluteTime, relativeTime } from '@/lib/time'
import type { SpaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { useDropTargetAs } from './useDropTarget'
import { ENTRY_ATTR, MoreButton, useHasEntryMenu } from './FileContextMenu'
import { useFileOps, type FileOps } from './FileOps'
import { useEntryPeek } from '@/components/peek/PeekProvider'
import { entryClick, folderItem, pageItem, useDragSourceAs, type EntryState } from './Entries'

// The classes of the parts whose sizes the fitting depends on: the probe row is drawn with the same ones.
// A touch screen's row is 44 px: 6 px of padding around lines of 20, 16 and 16, 2 apart. A row of one line is centered.
const LINK = 'flex min-w-0 flex-1 items-start gap-3 py-2.5 pr-2 pl-3 pointer-coarse:py-row-y'
const ICON =
  'mt-0.5 flex size-6 shrink-0 items-center justify-center text-muted-foreground pointer-coarse:mt-0 pointer-coarse:h-5'
const META = 'mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground pointer-coarse:mt-0.5'
const FOLDER = 'inline-flex max-w-[45%] min-w-0 shrink-0 items-center gap-1'
const SHOWN = 'flex min-w-0 items-center gap-1'
const TAG = 'shrink-0 max-w-full pointer-coarse:py-0 pointer-coarse:leading-4'
const SOURCE =
  'inline-block max-w-full min-w-0 shrink-0 truncate rounded-full border px-2 py-0.5 text-xs leading-tight pointer-coarse:py-0 pointer-coarse:leading-4'
const MORE = 'shrink-0 text-xs text-muted-foreground tabular-nums'
const STAR = 'flex size-6 shrink-0 items-center justify-center self-center'
const MENU = 'size-11 shrink-0 self-center'

// What every row of a list shares, read once by the list. It changes only when one of these does (not with the
// selection, nor with the width), so a change of the list draws only the rows whose own props changed.
interface Shared {
  urls: SpaceUrls
  write: boolean
  // Selecting: for moving and deleting, so `write` or `erase` (a space read only over a quota still deletes).
  select: boolean
  colors: ReadonlyMap<string, TagColor>
  ops: FileOps | null
  navigate: NavigateFunction
  // The latest state of each row (selection, what a drag takes), read when the row is acted on, never in a render.
  live: RefObject<(row: TableRow) => EntryState>
}
const SharedCtx = createContext<Shared | null>(null)

// A row's model, kept per page (or folder) while it is the same object: the list and the row both ask for it.
const models = new WeakMap<object, { spans: boolean; m: NarrowRowModel }>()
function modelOf(row: TableRow, spansFolders: boolean): NarrowRowModel {
  const key = row.kind === 'page' ? row.page : row.folder
  const kept = models.get(key)
  if (kept && kept.spans === spansFolders) return kept.m
  const m = narrowRow(row, spansFolders)
  models.set(key, { spans: spansFolders, m })
  return m
}

function Chip({ chip, color, cap }: { chip: NarrowChip; color?: TagColor; cap?: number }) {
  // A chip never shrinks: it has its natural width, or, the one very long chip shown alone, the width it is capped to,
  // cut with an ellipsis.
  const style = cap !== undefined ? { maxWidth: cap } : undefined
  return chip.kind === 'tag' ? (
    <TagPill tag={chip.text} color={color} className={TAG} style={style} />
  ) : (
    <span data-slot="source-chip" title={chip.text} style={style} className={SOURCE}>
      {chip.text}
    </span>
  )
}

// The small line under a page's title: its folder (where the list spans folders) and its tags and sources, as many as
// fit (`shown`, worked out by the list) with "+n" for the rest, on one line that never wraps or runs over.
const MetaLine = memo(function MetaLine({
  m,
  shown,
  cap,
  colors,
}: {
  m: NarrowRowModel
  shown: number
  cap?: number
  colors: ReadonlyMap<string, TagColor>
}) {
  const k = Math.min(shown, m.chips.length)
  const rest = m.chips.length - k
  return (
    <span data-slot="row-meta" className={META}>
      {m.note && <span className="truncate">{m.note}</span>}
      {m.folder && (
        <span data-slot="row-folder" className={FOLDER} title={m.folder}>
          <FolderIcon className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{m.folder}</span>
        </span>
      )}
      {m.chips.length > 0 && (
        <span data-slot="row-chips" className="flex min-w-0 flex-1 flex-nowrap items-center overflow-hidden">
          {/* What is seen: the chips that fit and "+n". A screen reader hears the whole list instead (below). */}
          <span aria-hidden="true" data-slot="row-chips-shown" className={SHOWN}>
            {m.chips.slice(0, k).map((c, i) => (
              <Chip
                key={`${c.kind}:${c.text}`}
                chip={c}
                color={c.kind === 'tag' ? colors.get(c.text) : undefined}
                cap={i === 0 ? cap : undefined}
              />
            ))}
            {rest > 0 && (
              <span data-slot="row-more" className={MORE}>
                +{rest}
              </span>
            )}
          </span>
          <span data-slot="row-chips-text" className="sr-only">
            {t.list.rowChips(
              t.fmt.list(m.chips.filter((c) => c.kind === 'tag').map((c) => c.text)),
              t.fmt.list(m.chips.filter((c) => c.kind === 'source').map((c) => c.text)),
            )}
          </span>
        </span>
      )}
    </span>
  )
})

// A favorite's mark: the state, not a button (the menu toggles it). The list knows which rows are favorites, and only
// for someone who can have them: not in a view as someone, nor in a space they are not a member of.
const FavoriteMark = () => (
  <span data-slot="favorite-mark" role="img" aria-label={t.fav.add} className={STAR}>
    <Star className="size-4 fill-amber-400 text-amber-500" aria-hidden="true" />
  </span>
)

// The parts of a row that do not depend on what fits: a change of width that moves its "+n" draws only its meta line.
const RowIcon = memo(function RowIcon({
  kind,
  icon,
  color,
  hidden,
  alone,
}: {
  kind: 'page' | 'folder'
  icon?: string
  color?: string
  hidden: boolean
  // The row has its title's line only.
  alone: boolean
}) {
  return (
    <span className={`${ICON} ${alone ? 'pointer-coarse:self-center' : ''} ${hidden ? 'invisible' : ''}`}>
      <PageIcon
        icon={icon}
        color={color}
        fallback={
          kind === 'page' ? (
            <FileText className="size-[18px]" />
          ) : (
            <FolderIcon className="size-[18px] fill-current/15" />
          )
        }
        className="size-[18px]"
      />
    </span>
  )
})

const RowHead = memo(function RowHead({ m }: { m: NarrowRowModel }) {
  return (
    <>
      <span className="flex items-baseline gap-2">
        {m.pinned && <PinMark className="self-center" />}
        {m.public && <PublicMark className="self-center" />}
        <span
          className={`min-w-0 flex-1 truncate text-[0.95rem] pointer-coarse:text-[0.9375rem] pointer-coarse:leading-5 ${m.untitled ? 'text-muted-foreground' : 'font-medium'}`}
        >
          {m.title}
        </span>
        {m.date && (
          <time
            dateTime={m.date}
            title={m.date.length > 10 ? absoluteTime(m.date) : m.date}
            className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {m.date.length > 10 ? relativeTime(m.date) : m.date}
          </time>
        )}
      </span>
      {m.subtitle && (
        <span className="block truncate text-sm text-muted-foreground pointer-coarse:mt-0.5 pointer-coarse:text-[0.8125rem] pointer-coarse:leading-4">
          {m.subtitle}
        </span>
      )}
    </>
  )
})

const RowMenu = memo(function RowMenu({ label }: { label: string }) {
  return <MoreButton label={label} className={`${MENU} opacity-100`} />
})

interface RowProps {
  row: TableRow
  spansFolders: boolean
  selected: boolean
  selecting: boolean
  favorite: boolean
  icon?: string
  color?: string
  shown: number
  cap?: number
}

function NarrowRowView({
  row,
  spansFolders,
  selected,
  selecting: anySelected,
  favorite,
  icon,
  color,
  shown,
  cap,
}: RowProps) {
  const shared = useContext(SharedCtx)!
  const { urls, write, select, colors, ops, navigate, live } = shared
  const m = modelOf(row, spansFolders)
  const hasMeta = !!(m.folder || m.note || m.chips.length > 0)
  const drag = useDragSourceAs(write, () => {
    const state = live.current(row)
    return state.selected ? state.dragItems() : [row.kind === 'page' ? pageItem(row.page) : folderItem(row.folder)]
  })
  const drop = useDropTargetAs(
    write && row.kind === 'folder',
    row.kind === 'folder' ? row.folder.path : '\u0000',
    ops?.index,
    (items, target) => void ops?.moveTo(items, target),
  )
  const to = row.kind === 'page' ? urls.page(row.page.id) : urls.folder(row.folder.path)
  const peek = useEntryPeek(row.kind === 'page' ? row.page.id : undefined)
  const selecting = select && anySelected
  const over = row.kind === 'folder' && drop.over
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // The click rule of every list's rows (entryClick): ctrl/⌘-click selects, as on a wide row; a new tab is the
    // middle click's or the menu's "Open in new tab".
    if (selecting && !(e.shiftKey || e.metaKey || e.ctrlKey)) {
      // A tap while something is selected picks the row instead of opening it.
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
  // content-visibility: a row off the screen is not laid out or painted until it nears it (find in page still finds
  // it); its height is taken as the last one it had, 72px before it was ever drawn.
  return (
    <li
      {...{ [ENTRY_ATTR]: rowKey(row) }}
      data-slot="narrow-row"
      data-kind={m.kind}
      {...(row.kind === 'folder' ? drop.props : {})}
      className={`group/entry relative flex min-h-14 items-stretch transition-colors [contain-intrinsic-size:auto_4.5rem] pointer-coarse:min-h-row pointer-coarse:[contain-intrinsic-size:auto_3.25rem] [content-visibility:auto] ${over ? 'bg-primary/15 ring-2 ring-primary/40 ring-inset' : selected ? 'bg-primary/10' : ''} ${drag.dragging ? 'opacity-50' : ''}`}
    >
      <a
        href={to}
        {...drag.props}
        onClick={onClick}
        className={`${LINK} outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset`}
      >
        <RowIcon kind={row.kind} icon={icon} color={color} hidden={selecting} alone={!m.subtitle && !hasMeta} />
        <span className={`min-w-0 flex-1 ${!m.subtitle && !hasMeta ? 'pointer-coarse:self-center' : ''}`}>
          <RowHead m={m} />
          {hasMeta && <MetaLine m={m} shown={shown} cap={cap} colors={colors} />}
        </span>
      </a>
      {favorite && <FavoriteMark />}
      <RowMenu label={m.title} />
      {selecting && (
        <button
          type="button"
          role="checkbox"
          data-slot="row-check"
          aria-checked={selected}
          aria-label={t.manage.selectItem(m.title)}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            live.current(row).pick({ shift: e.shiftKey })
          }}
          className="absolute inset-y-0 left-0 flex w-12 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span
            className={`flex size-5 items-center justify-center rounded border ${selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}`}
          >
            {selected && (
              <svg
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                aria-hidden="true"
              >
                <path d="M3 8.5l3.2 3L13 4.5" />
              </svg>
            )}
          </span>
        </button>
      )}
    </li>
  )
}

// A row is drawn again only when something it shows changed. The list makes new row objects for the same page; the
// page (or folder) itself is what counts.
const sameEntity = (a: TableRow, b: TableRow) =>
  a.kind === 'page' ? b.kind === 'page' && a.page === b.page : b.kind === 'folder' && a.folder === b.folder
const NarrowRow = memo(
  NarrowRowView,
  (a, b) =>
    sameEntity(a.row, b.row) &&
    a.spansFolders === b.spansFolders &&
    a.selected === b.selected &&
    a.selecting === b.selecting &&
    a.favorite === b.favorite &&
    a.icon === b.icon &&
    a.color === b.color &&
    a.shown === b.shown &&
    a.cap === b.cap,
)

// The text the probe's chips hold: what a chip adds to its text is the chip's width less this text's.
const PROBE = 'Mm'

// One row's parts, invisible and out of the flow, at the width of the list: the room a meta line has, and what the
// folder, each kind of chip and "+n" add to their texts. The fitting of every row is worked out from it.
function Probe({ probe, menu }: { probe: RefObject<HTMLDivElement | null>; menu: boolean }) {
  return (
    <div
      ref={probe}
      aria-hidden="true"
      data-slot="row-probe"
      className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden"
    >
      <div className="flex items-stretch">
        <span className={LINK}>
          <span className={ICON} />
          <span className="min-w-0 flex-1">
            <span data-probe="meta" className={`${META} relative`}>
              <span data-probe="folder" className={FOLDER}>
                <FolderIcon className="size-3 shrink-0" />
                <span data-probe="folder-text" className="truncate">
                  {PROBE}
                </span>
              </span>
              <span data-probe="chips" className={`${SHOWN} absolute top-0 left-0 w-max`}>
                <TagPill tag={PROBE} color={undefined} className={TAG} />
                <TagPill tag={PROBE} color="gray" className={TAG} />
                <span className={SOURCE}>{PROBE}</span>
                <span className={MORE}>+0</span>
                <span className={MORE}>+00</span>
              </span>
            </span>
          </span>
        </span>
        <span data-probe="star" className={STAR} />
        {menu && <span className={MENU} />}
      </div>
    </div>
  )
}

function readMetrics(probe: HTMLElement): RowMetrics | null {
  const q = (name: string) => probe.querySelector(`[data-probe="${name}"]`)!
  const width = (el: Element) => el.getBoundingClientRect().width
  const meta = q('meta')
  const [tag, colored, source, more1, more2] = Array.from(q('chips').children)
  const tagFont = fontOf(tag.firstElementChild ?? tag)
  const sourceFont = fontOf(source)
  const folderFont = fontOf(q('folder-text'))
  const text = textWidth(PROBE, tagFont)
  const sourceText = textWidth(PROBE, sourceFont)
  const folderText = textWidth(PROBE, folderFont)
  const cut = textWidth('M…', tagFont)
  // Nothing can measure a text here (jsdom): every row shows all its chips.
  if (text === null || sourceText === null || folderText === null || cut === null) return null
  const star = width(q('star'))
  const digit = width(more2) - width(more1)
  const extra = { tag: width(tag) - text, colored: width(colored) - text, source: width(source) - sourceText }
  return {
    line: width(meta) + star,
    star,
    gap: parseFloat(getComputedStyle(q('chips')).columnGap) || 0,
    lineGap: parseFloat(getComputedStyle(meta).columnGap) || 0,
    ...extra,
    folder: width(q('folder')) - folderText,
    plus: width(more1) - digit,
    digit,
    minCap: Math.max(extra.tag, extra.source) + cut,
    tagFont,
    sourceFont,
    folderFont,
  }
}

const sameMetrics = (a: RowMetrics | null | undefined, b: RowMetrics | null) =>
  a === b || (!!a && !!b && (Object.keys(b) as (keyof RowMetrics)[]).every((k) => a[k] === b[k]))

/** The `<ul>` of narrow rows. `spansFolders` is whether the list holds pages of several folders (it then names each
 *  page's folder). */
export function NarrowList({
  rows,
  spansFolders,
  stateOf,
}: {
  rows: TableRow[]
  spansFolders: boolean
  stateOf: (row: TableRow) => EntryState
}) {
  const urls = useUrls()
  const { write, erase: select } = useSpacePermissions()
  const colors = useTagColors()
  const ops = useFileOps()
  const navigate = useNavigate()
  const canFavorite = useCanFavorite()
  // Asked for only where the person can have favorites (not in a view as someone).
  const favorites = useFavorites(canFavorite).data
  const favs = useMemo(
    () => new Set(canFavorite ? (favorites?.items ?? []).map(favoriteKey) : []),
    [favorites, canFavorite],
  )
  const pageStyle = usePageStyle()
  const folderStyle = useFolderStyle()
  const menu = useHasEntryMenu()

  const live = useRef(stateOf)
  useLayoutEffect(() => {
    live.current = stateOf
  })
  const shared = useMemo<Shared>(
    () => ({ urls, write, select, colors, ops, navigate, live }),
    [urls, write, select, colors, ops, navigate],
  )

  // The metrics of the list's rows: undefined until the probe has been read (the rows are drawn after, before the
  // list is painted, so the first frame is already right), null where no text can be measured (every chip shows).
  const box = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState<RowMetrics | null | undefined>(undefined)
  // Counts the fonts that finished loading: the widths kept before were of the fallback.
  const [, setFonts] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    const p = probe.current
    if (!el || !p) return
    const read = () => {
      const next = readMetrics(p)
      setMetrics((prev) => (sameMetrics(prev, next) ? prev : next))
    }
    read()
    let live = true
    let width = el.clientWidth
    // One observer for the whole list. Only a change of width matters (a row drawn changes the height); the rows are
    // fitted again before the browser paints.
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (el.clientWidth === width) return
            width = el.clientWidth
            flushSync(read)
          })
    ro?.observe(el)
    const loaded = () => {
      if (!live) return
      forgetTextWidths()
      setFonts((n) => n + 1)
      read()
    }
    // Not every engine has document.fonts (jsdom has not).
    const set = typeof document !== 'undefined' ? document.fonts : undefined
    set?.addEventListener?.('loadingdone', loaded)
    void set?.ready.then(loaded)
    // A theme or palette may change the font (and its size) without changing the list's width.
    const themes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(read)
    themes?.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-palette'] })
    return () => {
      live = false
      ro?.disconnect()
      themes?.disconnect()
      set?.removeEventListener?.('loadingdone', loaded)
    }
  }, [menu])

  const colored = (tag: string) => colors.has(tag)
  return (
    <div ref={box} data-slot="narrow-list" className="relative">
      <Probe probe={probe} menu={menu} />
      {metrics !== undefined && (
        <SharedCtx.Provider value={shared}>
          <ul className="divide-y divide-border/60" data-slot="phone-rows">
            {rows.map((r) => {
              const state = stateOf(r)
              const favorite = favs.has(
                favoriteKey(
                  r.kind === 'page' ? { kind: 'page', target: r.page.id } : { kind: 'folder', target: r.folder.path },
                ),
              )
              const style = r.kind === 'page' ? pageStyle(r.page) : folderStyle(r.folder.path)
              const fit = rowFit(modelOf(r, spansFolders), metrics, colored, favorite, textWidth)
              return (
                <NarrowRow
                  key={rowKey(r)}
                  row={r}
                  spansFolders={spansFolders}
                  selected={state.selected}
                  selecting={state.selecting}
                  favorite={favorite}
                  icon={style.icon}
                  color={style.color}
                  shown={fit.shown}
                  cap={fit.cap}
                />
              )
            })}
          </ul>
        </SharedCtx.Provider>
      )}
    </div>
  )
}
