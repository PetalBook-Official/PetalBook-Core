import {
  cloneElement,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Link } from 'react-router'
import { scrollFadeTouchClass, useScrollFade } from '@/components/ui/scroll-fade'
import { ToolbarSlot } from '@/components/ui/list-toolbar'
import { usePhone } from '@/lib/usePhone'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ListFilter,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { NativeSelect } from '@/components/ui/native-select'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { tc } from '@/i18n/console'
import {
  clampWidth,
  dropColumn,
  dropGap,
  layoutWidths,
  leastWidths,
  migrateWidths,
  stepColumn,
} from '@/lib/columnLayout'
import { orderIds, PAGE_SIZES, useTablePrefs, type Density } from '@/lib/tablePrefs'
import { CARD_EDGE } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'

// A table of rows the server pages by cursor, for lists that grow to hundreds and thousands. What it does, so a list
// does not have to:
//  - the columns an administrator shows, hides and orders (by dragging a header, or Alt and an arrow on it), their widths
//    (pixels, each between its least width and 640), the density and the page size, all kept in this browser only;
//  - until a width is set, each column is as wide as its content on the page shown (one measure of the visible cells
//    after the rows or the columns change), up to a cap, the flexible column (`flex`) taking the room that is left;
//  - dragging a column's right edge changes that column only (Arrow keys on it by 16px, Shift 64px): the flexible
//    column gives or takes the difference while it lies after the edge, and past its least width the table scrolls in
//    its own box; a double click on the edge, or Enter on it, fits the column to its widest cell;
//  - columns of lower importance leave first when the table is narrow (`priority`), and what still does not fit
//    scrolls inside the table's own box, never the page;
//  - sorting by a header the server can sort by, a tick for each row, a row's common actions at its right end;
//  - previous and next, with the page size.
// The data and the page are the caller's: it asks the server, and tells the table which rows it has.

export interface Column<T> {
  id: string
  header: string
  cell: (row: T) => ReactNode
  // The least width, in pixels (default 96): the table never squeezes the column further, it scrolls.
  min?: number
  // The least width in a narrow box (under 640px) whose columns do not fit at their least widths (default 140, or
  // `min` if that is less): the column gives way to it before the table scrolls.
  narrowMin?: number
  // The most width the column takes to fit its content, in pixels (default 320): a longer text is cut there, ends in
  // an ellipsis and shows in full as a tooltip. A column of badges or dates never reaches it.
  maxAutoWidth?: number
  // 1 is kept longest; a higher number leaves earlier when the table is narrow (default 1).
  priority?: number
  // The name the server sorts by; the header is a button when it is set.
  sortKey?: string
  align?: 'left' | 'right'
  // A column that cannot be hidden.
  required?: boolean
  // The table's flexible column: it takes the room the others leave, and gives it back as they widen (default: the
  // first column shown). Name or title columns are the flexible ones.
  flex?: boolean
  // The column's least width is also what its cells need to show in full (a label with a badge beside it), as far as
  // `maxAutoWidth`. A column's least width is never less than its header needs.
  fitMin?: boolean
}

export interface DataTableSort {
  key: string
  order: 'asc' | 'desc'
}

export interface DataTableProps<T> {
  // The table's preferences in this browser (`useTablePrefs('<name>')`): the caller reads the page size from it.
  prefs: ReturnType<typeof useTablePrefs>
  columns: Column<T>[]
  rows: T[]
  rowId: (row: T) => string
  // What names a row to a screen reader (for the tick and the actions).
  rowLabel: (row: T) => string
  loading?: boolean
  // The rows shown are of the page before while the next is on its way.
  fetching?: boolean
  // What is shown is not what was asked for and nothing is on its way (it could not be read): dimmed, not busy.
  stale?: boolean
  error?: string
  onRetry?: () => void
  empty: ReactNode
  // The page: its number, whether there is a previous and a next, and how to move. Left out, the table has no pager
  // and no page size: it shows `footer` (a "load more", say) instead.
  paging?: {
    page: number
    hasPrev: boolean
    hasNext: boolean
    onPrev: () => void
    onNext: () => void
  }
  sort?: DataTableSort
  onSort?: (s: DataTableSort) => void
  // The server sorts from the largest down only: a header picks the column, and nothing turns the order round.
  descendingOnly?: boolean
  // `shift` is set when the tick of one row was clicked with Shift held: a list may then select the run from the last one.
  selection?: {
    selected: ReadonlySet<string>
    onChange: (next: Set<string>, tick?: { id: string; shift: boolean }) => void
  }
  // The bar for what is ticked: it is drawn all along, and shows itself while something is (ui/floating-bar).
  bulk?: ReactNode
  // A row's common actions (at most one or two), at its right end.
  actions?: (row: T) => ReactNode
  rowAttrs?: (row: T) => Record<string, string>
  // More classes for a row (a row is `group/row`, so a cell can show something only while the pointer is on it).
  // The sticky last column has an opaque background (rows scroll under it); it paints the row's tint, --row-tint, over it.
  rowClass?: (row: T) => string
  footer?: ReactNode
  // The columns shown when the person has set none themselves (a saved view's choice, say): ids to hide.
  defaultHidden?: string[]
  // What the height of the rows goes by, where a choice changes it: the rows go to their new places when it does.
  rowsOn?: string
  // The bar above the table (a `ListToolbar`): the table draws its columns menu at the toolbar's right end, not in
  // the last cell of its header.
  toolbar?: ReactNode
  // On a phone (under 640px) the rows are drawn as stacked cards instead of a table with columns left out: `render`
  // is what is in a card (a title line and a meta line), `href` or `onOpen` is what a tap opens (a card with neither is
  // not a link), and `actions` the card's own menu, at its right. Without `card` a phone gets the table.
  card?: {
    render: (row: T) => ReactNode
    href?: (row: T) => string
    onOpen?: (row: T) => void
    // Whether a tap on this row opens anything (default: yes, when `onOpen` is set); a row that cannot is drawn as plain text.
    canOpen?: (row: T) => boolean
    actions?: (row: T) => ReactNode
  }
}

// A cell cut short shows what it says in full as a tooltip, set when the pointer comes to it (never for every cell).
function titleIfClipped(e: ReactPointerEvent<HTMLElement>) {
  const el = e.currentTarget
  if (el.scrollWidth > el.clientWidth + 1) el.title = el.textContent ?? ''
  else el.removeAttribute('title')
}

// The whole page shows the resize cursor, and picks up no text, while an edge is held; the function it returns puts
// both back.
function holdResizeCursor() {
  const root = document.documentElement
  const kept = [root.style.cursor, root.style.userSelect]
  root.style.cursor = 'col-resize'
  root.style.userSelect = 'none'
  return () => {
    root.style.cursor = kept[0]
    root.style.userSelect = kept[1]
  }
}

const NarrowContext = createContext(false)
/** Whether the row actions are drawn in the narrow box (two icons fit there, no more). */
export const useRowActionsNarrow = () => useContext(NarrowContext)

// A row's action as a button with an icon and a label: the label goes while the table's box is narrow (it stays as
// the button's accessible name and tooltip, and the button keeps a 40px target). `render` makes it a link.
export function RowAction({
  icon,
  label,
  ariaLabel,
  render,
  onClick,
  iconOnly = false,
  disabled = false,
}: {
  icon?: ReactNode
  label: string
  ariaLabel?: string
  render?: ReactElement<Record<string, unknown>>
  onClick?: () => void
  // Always just the icon (the label stays as its name and tooltip): the row's one icon button.
  iconOnly?: boolean
  disabled?: boolean
}) {
  const narrow = useContext(NarrowContext) || iconOnly
  const name = ariaLabel ?? label
  return (
    <Button
      type={render ? undefined : 'button'}
      variant="ghost"
      size={narrow ? 'icon' : 'default'}
      className={narrow ? undefined : 'px-3'}
      title={narrow ? label : undefined}
      aria-label={narrow ? name : ariaLabel}
      render={render && cloneElement(render, { 'aria-label': name, title: narrow ? label : undefined })}
      nativeButton={render ? false : undefined}
      onClick={onClick}
      disabled={disabled || undefined}
    >
      {icon}
      {!narrow && label}
    </Button>
  )
}

// The "⋯" button that opens a row's menu of the less common actions: 32px for a mouse, 36px on a touch screen (with a
// 44px tap area around it).
export const rowMenuTrigger =
  'inline-flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-muted'

const ROW_HEIGHT: Record<Density, string> = { compact: 'h-10', comfortable: 'h-14' }
const SELECT_W = 40
const ACTIONS_W = 148
const SETTINGS_W = 48
// A box narrower than this (the table's own box, not the screen) collapses its row actions to icons.
const NARROW_BOX = 640
const NARROW_ACTIONS_W = 96
const AUTO_MAX = 320
// The padding of a cell (px-3) and of a header's sort button (px-2 with a -mx-2), in pixels, added to what is measured.
const CELL_PAD = 24
const SORT_PAD = 8
// A mouse starts a column drag after this many pixels; a finger after a press this long (milliseconds) without moving
// further than the slop, so a tap still sorts and a swipe still scrolls.
const DRAG_PX = 5
const PRESS_MS = 350
const PRESS_SLOP = 8
// The soft shade at the sticky column's left edge while rows scroll under it (never a line).
const STICKY_SHADE =
  'before:pointer-events-none before:absolute before:inset-y-0 before:right-full before:w-4 before:bg-linear-to-l before:from-foreground/[0.06] before:to-transparent before:opacity-(--sticky-shade,0) before:transition-opacity before:duration-fast'
// Its ground, only while columns pass below it: a ground that is always there cuts off the lines between the rows, which
// the table paints first, at some positions of the table.
const STICKY_GROUND =
  'after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:bg-background after:opacity-(--sticky-shade,0)'

interface HeaderDrag {
  id: string
  // The pointer, and where on the header it took hold; the header's top and width, for the ghost.
  x: number
  grabX: number
  top: number
  width: number
  label: string
  gap: number
}

export function DataTable<T>(props: DataTableProps<T>) {
  const {
    prefs: prefsApi,
    columns,
    rows,
    rowId,
    rowLabel,
    loading,
    fetching,
    stale,
    error,
    onRetry,
    empty,
    paging,
    sort,
    onSort,
    descendingOnly,
  } = props
  const { selection, bulk, actions, rowAttrs, rowClass, footer, defaultHidden, toolbar, card, rowsOn } = props
  const phone = usePhone()
  const cards = Boolean(card) && phone
  const { id: prefsId, prefs, update, reset } = prefsApi

  // The box the table scrolls in: its width decides which columns fit.
  const box = useRef<HTMLDivElement>(null)
  useScrollFade(box)
  const [boxW, setBoxW] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setBoxW(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Whether rows scroll under the sticky column (more to the right than shows): only then is it shaded.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      el.style.setProperty('--sticky-shade', max > 1 && Math.abs(el.scrollLeft) < max - 1 ? '1' : '0')
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
    // (Rows as cards have no table: the one that comes after them is watched then.)
  }, [cards])

  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns])
  const ordered = useMemo(
    () =>
      orderIds(
        columns.map((c) => c.id),
        prefs.order,
      ).map((i) => byId.get(i)!),
    [columns, prefs.order, byId],
  )
  const hiddenIds = prefs.custom || !defaultHidden ? prefs.hidden : defaultHidden
  const chosen = ordered.filter((c) => c.required || !hiddenIds.includes(c.id))
  // A box measured and narrower than NARROW_BOX has its row actions as icons; one never measured keeps them in full.
  const narrow = boxW > 0 && boxW < NARROW_BOX
  // The last column holds the row actions and, unless the page has a toolbar to put it in, the columns menu.
  const hasLast = Boolean(actions) || !toolbar
  const menuW = toolbar ? 0 : SETTINGS_W
  // A page with a toolbar keeps to the template: a row's actions are icon buttons (one for the common action, "⋯" for
  // the rest), so the column is as wide as two of them.
  const iconActions = narrow || Boolean(toolbar)
  const lastW = !hasLast ? 0 : actions ? (iconActions ? NARROW_ACTIONS_W : ACTIONS_W + menuW) : menuW
  const fixed = (selection ? SELECT_W : 0) + lastW
  const declaredMin = (c: Column<T>) => c.min ?? 96

  // What the shown columns need, in pixels, measured from the page: `fit` for a header and its cells together, `head`
  // for the header alone.
  const [measured, setMeasured] = useState<{ fit: Record<string, number>; head: Record<string, number> }>({
    fit: {},
    head: {},
  })
  // A column's least width: the one it declares, what its header needs, and for a column marked `fitMin` its cells too.
  const ownMin = (c: Column<T>) =>
    Math.max(
      declaredMin(c),
      Math.min(measured.head[c.id] ?? 0, AUTO_MAX),
      c.fitMin ? Math.min(measured.fit[c.id] ?? 0, c.maxAutoWidth ?? AUTO_MAX) : 0,
    )
  // What still fits: the least important column goes first (the last of those, when equal) until the rest fit. A
  // width of 0 is a box that was never measured (a test, a hidden tab): nothing is taken away.
  const shown = (() => {
    const list = [...chosen]
    if (boxW <= 0) return list
    const total = () => list.reduce((n, c) => n + ownMin(c), fixed)
    while (total() > boxW) {
      let worst = -1
      list.forEach((c, i) => {
        if (c.required || prefs.shown.includes(c.id) || (c.priority ?? 1) <= 1) return
        if (worst < 0 || (c.priority ?? 1) >= (list[worst].priority ?? 1)) worst = i
      })
      if (worst < 0) break
      list.splice(worst, 1)
    }
    return list
  })()
  const squeezed = cards ? 0 : chosen.length - shown.length

  // The widths while an edge is dragged: those of the columns as they were when the pointer took hold, and the
  // dragged one's following the pointer. Saved when the pointer is let go.
  const [draft, setDraft] = useState<Record<string, number> | null>(null)
  // What an edge that was let go leaves where it was: the widths of the other columns as they were during the drag
  // (the flexible one among them when it lies before the edge), so nothing moves on release. In memory only, never
  // saved; it is good for the box width, the table's preferences and the shown columns it was made with, and is dropped when
  // any of them changes, on reset and when the table is drawn again.
  const [hold, setHold] = useState<{ key: string; widths: Record<string, number> } | null>(null)
  // The least widths as they are in this box: those, or in a narrow box where they do not fit, the narrow ones.
  const least = leastWidths(
    shown.map((c) => ({ id: c.id, min: ownMin(c), narrowMin: c.narrowMin ?? Math.min(ownMin(c), 140) })),
    Math.max(0, boxW - fixed),
    narrow,
  )
  const minOf = (c: Column<T>) => least[c.id] ?? ownMin(c)
  const tableMin = shown.reduce((n, c) => n + minOf(c), fixed)
  const table = useRef<HTMLTableElement>(null)

  // What each shown column's header and cells need to show in full, in pixels. The elements marked `data-fit` are
  // given their natural width for the one read (all at once, so the browser lays out once) and put back.
  const measureFit = () => {
    const els = Array.from(table.current?.querySelectorAll<HTMLElement>('[data-fit]') ?? [])
    const kept = els.map((e) => [e.style.width, e.style.maxWidth])
    for (const e of els) {
      e.style.width = 'max-content'
      e.style.maxWidth = 'none'
    }
    const fit: Record<string, number> = {}
    const head: Record<string, number> = {}
    for (const e of els) {
      const id = e.closest<HTMLElement>('[data-column]')?.dataset.column
      if (!id) continue
      const w = Math.ceil(e.getBoundingClientRect().width) + (e.tagName === 'BUTTON' ? SORT_PAD : CELL_PAD)
      fit[id] = Math.max(fit[id] ?? 0, w)
      if (e.closest('thead')) head[id] = w
    }
    els.forEach((e, i) => {
      e.style.width = kept[i][0]
      e.style.maxWidth = kept[i][1]
    })
    return { fit, head }
  }
  // Measured once after the rows, the shown columns or the density change; never in a box that has no width.
  const measurable = boxW > 0
  const keepMeasured = (next: { fit: Record<string, number>; head: Record<string, number> }) =>
    setMeasured((prev) => {
      const same = (a: Record<string, number>, b: Record<string, number>) => {
        const ids = Object.keys(b)
        return ids.length === Object.keys(a).length && ids.every((k) => a[k] === b[k])
      }
      // What was measured of a column that is not shown now (taken away for want of room) is kept, so that it is not
      // brought back on its declared least width and taken away again.
      const fit = { ...prev.fit, ...next.fit }
      const head = { ...prev.head, ...next.head }
      return same(prev.fit, fit) && same(prev.head, head) ? prev : { fit, head }
    })
  // What the rows are, not which array holds them: a list that builds a new array each render does not measure again.
  const shownKey = shown.map((c) => c.id).join()
  const rowsKey = rows.map(rowId).join('\u0001')
  const headKey = shown.map((c) => c.header).join('\u0001')
  useLayoutEffect(() => {
    if (!measurable) return
    // Layout is read from the DOM after it is committed, before it is painted: the one place this can be known.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    keepMeasured(measureFit())
  }, [measurable, rowsKey, shownKey, headKey, prefs.density, loading, error])
  // The room the columns share, the flexible one, and the widths: those the person set (saved ones in shares are turned
  // into pixels of this room), the others as their content needs, the flexible column taking what is left.
  const boxRoom = Math.max(0, boxW - fixed)
  const flexAt = Math.max(
    0,
    shown.findIndex((c) => c.flex),
  )
  const flexId = shown[flexAt]?.id
  const savedPx = migrateWidths(prefs.widths, boxRoom)
  const holdKey = `${prefsId}|${boxW}|${shownKey}`
  // A hold made with something else is dropped (not just ignored: the old widths must not come back with the old box).
  if (hold && hold.key !== holdKey) setHold(null)
  const holdWidths = hold?.key === holdKey ? hold.widths : {}
  const layout = layoutWidths(
    shown.map((c) => ({
      id: c.id,
      content: measured.fit[c.id] ?? 0,
      min: minOf(c),
      autoMax: c.maxAutoWidth ?? AUTO_MAX,
      flex: c.id === flexId,
      saved: draft?.[c.id] ?? holdWidths[c.id] ?? savedPx[c.id],
    })),
    boxRoom,
  )
  const px = layout.widths
  // What a table narrower than its box leaves over (the flexible column was sized by hand) goes to the row actions'
  // column when there is one, so the table fills its box; without it the table is as wide as its columns.
  const slack = hasLast && boxW > 0 ? Math.max(0, boxRoom - layout.total) : 0
  // While the edge of column `i` is dragged every other column keeps the width it has, so the edge follows the pointer
  // (what would be squeezed more does not change under it). The flexible column is left to take up the difference only
  // when it lies after the edge. Nothing of this is saved: let go, the columns are as the content and the room make them.
  const held = (i: number) =>
    Object.fromEntries(shown.filter((c, j) => j !== i && !(c.id === flexId && j > i)).map((c) => [c.id, px[c.id]]))
  // What ends a drag in progress (it takes the listeners off the window), so a table that goes away mid-drag leaves none.
  const dragEnd = useRef<(() => void) | null>(null)
  useEffect(() => () => dragEnd.current?.(), [])
  // Two presses on an edge close together are a double click, counted here because a press whose default was
  // prevented does not always go on to make the browser's own `dblclick`.
  const lastPress = useRef({ at: 0, x: 0, i: -1 })
  // `w` for column `i`, within its least and most width.
  const clampedAt = (i: number, w: number) => clampWidth(w, minOf(shown[i]), layout.max[shown[i].id])
  // What is saved when the edge of column `i` is dragged, stepped or fitted: the widths set before, and this column's.
  // The others, and the flexible column unless it is this one, stay as the content and the room make them.
  const widthsWith = (i: number, w: number) => ({ ...savedPx, [shown[i].id]: clampedAt(i, w) })
  // Saves the width of column `i` and holds the others where they are.
  const commit = (i: number, w: number) => {
    update({ widths: widthsWith(i, w) })
    setHold({ key: holdKey, widths: { ...held(i), [shown[i].id]: clampedAt(i, w) } })
  }
  const startResize = (i: number, e: ReactPointerEvent) => {
    dragEnd.current?.()
    const prev = lastPress.current
    lastPress.current = { at: e.timeStamp, x: e.clientX, i }
    if (prev.i === i && e.timeStamp - prev.at < 400 && Math.abs(e.clientX - prev.x) < 6) {
      lastPress.current = { at: 0, x: 0, i: -1 }
      fitEdge(i)
      return
    }
    const clientX = e.clientX
    const pid = e.pointerId
    const col = shown[i]
    const from = px[col.id]
    const wanted = (x: number) => clampedAt(i, from + x - clientX)
    const others = held(i)
    // The whole page shows the resize cursor while the edge is held, and no text is picked up on the way.
    const release = holdResizeCursor()
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId === pid || !pid) setDraft({ ...others, [col.id]: wanted(ev.clientX) })
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', done)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', hidden)
      release()
      dragEnd.current = null
    }
    const cancel = () => {
      stop()
      setDraft(null)
    }
    // The window loses focus, or the tab is hidden, mid-drag: the pointer's release will not be seen. Nothing is saved.
    const hidden = () => {
      if (document.visibilityState === 'hidden') cancel()
    }
    const done = (ev: PointerEvent) => {
      stop()
      const w = wanted(ev.clientX)
      // A press with no movement (the first half of a double click) changes nothing.
      if (w !== from) commit(i, w)
      setDraft(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', done)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', hidden)
    dragEnd.current = stop
  }
  // A double click on an edge (or Enter on it) fits the column to its left to its widest cell, header included, as far
  // as its most width. A table that was never measured (a test, a hidden tab) has no content width: nothing changes.
  const fitEdge = (i: number) => {
    const c = shown[i]
    const want = measureFit().fit[c.id]
    if (!want) return
    commit(i, Math.max(want, minOf(c)))
  }
  // An arrow on a focused edge moves it by 16px, with Shift by 64px.
  const nudge = (i: number, e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.altKey) {
      e.preventDefault()
      fitEdge(i)
      return
    }
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step || e.altKey) return
    e.preventDefault()
    const w = clampedAt(i, px[shown[i].id] + step * (e.shiftKey ? 64 : 16))
    if (w !== px[shown[i].id]) commit(i, w)
  }

  // Moving a column: by dragging its header, or Alt and an arrow on it. The order is all the columns', hidden ones too.
  const [drag, setDrag] = useState<HeaderDrag | null>(null)
  const [moved, setMoved] = useState('')
  const refocus = useRef<string | null>(null)
  const order = ordered.map((c) => c.id)
  const shownIds = shown.map((c) => c.id)
  // The gap a dragged column would drop into, unless that leaves it where it is.
  const from = drag ? shownIds.indexOf(drag.id) : -1
  const dropAt = drag && drag.gap !== from && drag.gap !== from + 1 ? drag.gap : -1
  const headCells = () => Array.from(table.current?.querySelectorAll<HTMLElement>('thead th[data-column]') ?? [])
  const startMove = (c: Column<T>, e: ReactPointerEvent<HTMLElement>) => {
    if (shown.length < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return
    dragEnd.current?.()
    const th = e.currentTarget
    const { clientX: sx, clientY: sy, pointerId: pid } = e
    const touch = e.pointerType !== 'mouse'
    const rect = th.getBoundingClientRect()
    let active = false
    let timer = 0
    const gapAt = (x: number) =>
      dropGap(
        headCells().map((h) => h.getBoundingClientRect().left + h.offsetWidth / 2),
        x,
      )
    const begin = (x: number) => {
      active = true
      window.getSelection()?.removeAllRanges()
      setDrag({ id: c.id, x, grabX: sx - rect.left, top: rect.top, width: rect.width, label: c.header, gap: gapAt(x) })
    }
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      if (!active) {
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy)
        // A finger that moves before the press is long enough is scrolling the page; leave it be.
        if (touch) {
          if (far > PRESS_SLOP) cancel()
        } else if (far >= DRAG_PX) begin(ev.clientX)
        return
      }
      setDrag((d) => d && { ...d, x: ev.clientX, gap: gapAt(ev.clientX) })
    }
    // While a finger holds a column, the page must not scroll under it.
    const noScroll = (ev: Event) => {
      if (active && ev.cancelable) ev.preventDefault()
    }
    const noMenu = (ev: Event) => ev.preventDefault()
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') cancel()
    }
    const stop = () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', done)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('touchmove', noScroll)
      window.removeEventListener('keydown', onKey)
      th.removeEventListener('contextmenu', noMenu)
      dragEnd.current = null
    }
    const cancel = () => {
      stop()
      active = false
      setDrag(null)
    }
    const done = (ev: PointerEvent) => {
      const was = active
      const gap = gapAt(ev.clientX)
      cancel()
      if (!was) return
      // The click that ends a drag is not a click on the sort button.
      const eat = (k: Event) => {
        k.stopPropagation()
        k.preventDefault()
      }
      window.addEventListener('click', eat, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0)
      const next = dropColumn(order, shownIds, c.id, gap)
      if (next.join() !== order.join()) {
        update({ order: next })
        const at = next.filter((id) => shownIds.includes(id))
        setMoved(tc.table.moved(c.header, at.indexOf(c.id) + 1, at.length))
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', done)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', onKey)
    if (touch) {
      window.addEventListener('touchmove', noScroll, { passive: false })
      th.addEventListener('contextmenu', noMenu)
      timer = window.setTimeout(() => begin(sx), PRESS_MS)
    }
    dragEnd.current = stop
  }
  const moveByKey = (c: Column<T>, e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    const next = stepColumn(order, shownIds, c.id, e.key === 'ArrowLeft' ? -1 : 1)
    if (next.join() === order.join()) return
    refocus.current = c.id
    update({ order: next })
    const at = next.filter((id) => shownIds.includes(id))
    setMoved(tc.table.moved(c.header, at.indexOf(c.id) + 1, at.length))
  }
  // Focus stays on the header that moved.
  useLayoutEffect(() => {
    const id = refocus.current
    if (!id) return
    refocus.current = null
    const th = headCells().find((h) => h.dataset.column === id)
    ;(th?.querySelector<HTMLElement>('button') ?? th)?.focus()
  })

  const selected = selection?.selected
  const allOnPage = rows.length > 0 && rows.every((r) => selected?.has(rowId(r)))
  const shiftHeld = useRef(false)
  const toggleRow = (rid: string) => {
    if (!selection) return
    const next = new Set(selection.selected)
    if (!next.delete(rid)) next.add(rid)
    selection.onChange(next, { id: rid, shift: shiftHeld.current })
  }
  const toggleAll = () => {
    if (!selection) return
    const next = new Set(selection.selected)
    for (const r of rows) {
      if (allOnPage) next.delete(rowId(r))
      else next.add(rowId(r))
    }
    selection.onChange(next)
  }
  const sortOf = (c: Column<T>): 'ascending' | 'descending' | 'none' | undefined =>
    !c.sortKey ? undefined : sort?.key !== c.sortKey ? 'none' : sort.order === 'asc' ? 'ascending' : 'descending'
  const clickSort = (c: Column<T>) => {
    if (!c.sortKey || !onSort) return
    if (descendingOnly) {
      if (sort?.key !== c.sortKey) onSort({ key: c.sortKey, order: 'desc' })
      return
    }
    onSort({ key: c.sortKey, order: sort?.key === c.sortKey && sort.order === 'asc' ? 'desc' : 'asc' })
  }

  const colCount = shown.length + (selection ? 1 : 0) + (hasLast ? 1 : 0)
  const busy = loading && rows.length === 0

  const settingsMenu = (
    <TableSettings
      all={ordered}
      hidden={hiddenIds}
      order={ordered.map((c) => c.id)}
      density={prefs.density}
      pageSize={prefs.pageSize}
      onToggle={(id, on) => {
        setHold(null)
        update({
          hidden: on ? hiddenIds.filter((h) => h !== id) : [...hiddenIds, id],
          shown: on ? [...prefs.shown.filter((h) => h !== id), id] : prefs.shown.filter((h) => h !== id),
        })
      }}
      onOrder={(order) => update({ order })}
      onDensity={(density) => update({ density })}
      onPageSize={(n) => update({ pageSize: n })}
      onReset={() => {
        setHold(null)
        reset()
      }}
      onResetColumns={() => {
        setHold(null)
        update({ order: [], hidden: [], shown: [], widths: {}, custom: false })
      }}
      onResetWidths={() => {
        setHold(null)
        update({ widths: {}, custom: prefs.custom })
      }}
    />
  )
  const sortable = columns.filter((c) => c.sortKey)

  return (
    <div data-slot="data-table" className="min-w-0 space-y-3">
      {toolbar && <ToolbarSlot.Provider value={settingsMenu}>{toolbar}</ToolbarSlot.Provider>}
      {/* The table's box stays in the page while rows are cards (empty and hidden), so its width is measured again the
          moment the screen is wide enough for a table. */}
      <div
        ref={box}
        hidden={cards}
        className={`${scrollFadeTouchClass} [--fade-right:0px]! rounded-lg border transition-opacity duration-fast ${fetching || stale ? 'opacity-60' : ''}`}
        aria-busy={fetching || loading || undefined}
      >
        {!cards && (
          <table
            ref={table}
            className="w-full table-fixed border-collapse text-left text-sm"
            style={{ width: fixed + layout.total + slack, minWidth: tableMin }}
            data-density={prefs.density}
          >
            <colgroup>
              {selection && <col style={{ width: SELECT_W }} />}
              {shown.map((c) => (
                <col key={c.id} style={{ width: px[c.id] }} />
              ))}
              {hasLast && <col style={{ width: lastW + slack }} />}
            </colgroup>
            <thead className="group/head border-b bg-muted/40 text-xs text-muted-foreground">
              <tr className="h-9 pointer-coarse:h-10">
                {selection && (
                  <th scope="col" className="px-0 py-0">
                    {/* Not a label: on a touch screen a label with a tick is made 44px tall, and the header row would be. The
                        box around the tick is the tap area (touch-hit), and a press on it ticks. */}
                    <div
                      className="flex size-9 cursor-pointer touch-hit items-center justify-center pointer-coarse:size-10"
                      onClick={(e) => {
                        if (e.target === e.currentTarget && rows.length > 0) toggleAll()
                      }}
                    >
                      <Checkbox
                        aria-label={tc.table.selectAll}
                        checked={allOnPage}
                        disabled={rows.length === 0}
                        onChange={toggleAll}
                      />
                    </div>
                  </th>
                )}
                {shown.map((c, i) => (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={sortOf(c)}
                    data-column={c.id}
                    tabIndex={c.sortKey ? undefined : 0}
                    aria-keyshortcuts={shown.length > 1 ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                    onPointerDown={(e) => startMove(c, e)}
                    onKeyDown={(e) => moveByKey(c, e)}
                    className={`group/th relative px-3 py-0 font-medium select-none focus-visible:bg-muted/60 focus-visible:outline-none ${drag?.id === c.id ? 'opacity-40' : ''} ${c.align === 'right' ? 'text-right' : ''}`}
                  >
                    {dropAt === i && (
                      <span
                        data-slot="drop-indicator"
                        className="pointer-events-none absolute inset-y-1 left-0 z-20 w-0.5 rounded-full bg-primary"
                      />
                    )}
                    {dropAt === shown.length && i === shown.length - 1 && (
                      <span
                        data-slot="drop-indicator"
                        className="pointer-events-none absolute inset-y-1 right-0 z-20 w-0.5 rounded-full bg-primary"
                      />
                    )}
                    {c.sortKey ? (
                      <button
                        type="button"
                        onClick={() => clickSort(c)}
                        aria-label={tc.table.sortBy(c.header)}
                        data-fit
                        className="-mx-2 inline-flex h-9 pointer-coarse:h-8 pointer-coarse:touch-hit-y max-w-[calc(100%+1rem)] items-center gap-1 rounded-md px-2 outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <span className="truncate">{c.header}</span>
                        {sortOf(c) === 'ascending' ? (
                          <ArrowUp className="size-3.5 shrink-0" aria-hidden="true" />
                        ) : sortOf(c) === 'descending' ? (
                          <ArrowDown className="size-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="size-3.5 shrink-0 opacity-50" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span data-fit className="block truncate">
                        {c.header}
                      </span>
                    )}
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={tc.table.resize(c.header)}
                      aria-valuenow={px[c.id]}
                      aria-valuemin={minOf(c)}
                      aria-valuemax={layout.max[c.id]}
                      tabIndex={0}
                      onPointerDown={(e) => {
                        // Not a drag of the header, and not a text selection.
                        e.preventDefault()
                        e.stopPropagation()
                        startResize(i, e)
                      }}
                      onDoubleClick={() => fitEdge(i)}
                      onKeyDown={(e) => nudge(i, e)}
                      className={`group/grip absolute top-0 z-20 flex h-full cursor-col-resize touch-none items-center justify-center outline-none pointer-coarse:w-8 pointer-coarse:justify-end ${i === shown.length - 1 && !hasLast ? 'right-0 w-3' : '-right-2 w-4 pointer-coarse:-right-0.5'}`}
                    >
                      <span className="h-5 w-0.5 rounded-full bg-muted-foreground/30 opacity-0 transition-opacity duration-fast group-focus-within/head:opacity-100 group-hover/head:opacity-100 group-hover/grip:bg-primary group-focus-visible/grip:bg-primary" />
                    </span>
                  </th>
                ))}
                {hasLast && (
                  <th
                    scope="col"
                    className={`sticky right-0 z-10 ${STICKY_GROUND} after:bg-[linear-gradient(color-mix(in_oklab,var(--color-muted)_40%,transparent),color-mix(in_oklab,var(--color-muted)_40%,transparent))] px-1 py-0 text-right ${STICKY_SHADE}`}
                  >
                    <span className="sr-only">{tc.table.actions}</span>
                    {!toolbar && settingsMenu}
                  </th>
                )}
              </tr>
            </thead>
            <Rows as="tbody" on={rowsOn} className="divide-y divide-border/60">
              {busy &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} className={ROW_HEIGHT[prefs.density]} aria-hidden="true">
                    <td colSpan={colCount} className="px-3">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  </tr>
                ))}
              {!busy && error && (
                <tr>
                  <td colSpan={colCount} className="px-3 py-10 text-center text-sm text-muted-foreground">
                    <p>{error}</p>
                    {onRetry && (
                      <Button type="button" variant="outline" className="mt-3" onClick={onRetry}>
                        {tc.table.retry}
                      </Button>
                    )}
                  </td>
                </tr>
              )}
              {!busy && !error && rows.length === 0 && (
                <tr>
                  <td colSpan={colCount} className="px-3 py-10 text-center text-sm text-muted-foreground">
                    {empty}
                  </td>
                </tr>
              )}
              {!busy &&
                !error &&
                rows.map((row) => {
                  const rid = rowId(row)
                  return (
                    <tr
                      key={rid}
                      {...rowAttrs?.(row)}
                      data-row={rid}
                      aria-selected={selected?.has(rid) || undefined}
                      className={`group/row ${ROW_HEIGHT[prefs.density]} transition-colors hover:bg-muted/40 hover:[--row-tint:color-mix(in_oklab,var(--color-muted)_40%,transparent)] ${selected?.has(rid) ? 'bg-primary/5 [--row-tint:color-mix(in_oklab,var(--color-primary)_5%,transparent)]' : ''} ${rowClass?.(row) ?? ''}`}
                    >
                      {selection && (
                        <td className="px-0">
                          <label className="flex size-10 cursor-pointer touch-hit items-center justify-center">
                            <Checkbox
                              aria-label={tc.table.selectRow(rowLabel(row))}
                              checked={selected?.has(rid) ?? false}
                              onClick={(e) => (shiftHeld.current = e.shiftKey)}
                              onChange={() => toggleRow(rid)}
                            />
                          </label>
                        </td>
                      )}
                      {shown.map((c, i) =>
                        i === 0 ? (
                          <th
                            key={c.id}
                            scope="row"
                            data-column={c.id}
                            className={`min-w-0 px-3 py-2.5 font-normal ${c.align === 'right' ? 'text-right' : ''}`}
                          >
                            <div data-fit className="min-w-0 truncate" onPointerEnter={titleIfClipped}>
                              {c.cell(row)}
                            </div>
                          </th>
                        ) : (
                          <td
                            key={c.id}
                            data-column={c.id}
                            className={`min-w-0 px-3 py-2.5 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                          >
                            <div data-fit className="min-w-0 truncate" onPointerEnter={titleIfClipped}>
                              {c.cell(row)}
                            </div>
                          </td>
                        ),
                      )}
                      {hasLast && (
                        <td
                          className={`sticky right-0 ${STICKY_GROUND} after:bg-[linear-gradient(var(--row-tint,transparent),var(--row-tint,transparent))] px-1 text-right ${STICKY_SHADE}`}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <NarrowContext.Provider value={iconActions}>{actions?.(row)}</NarrowContext.Provider>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
            </Rows>
          </table>
        )}
      </div>
      {cards && card && (
        <div data-slot="data-cards" aria-busy={fetching || loading || undefined} className="min-w-0 space-y-2">
          {/* A phone: "select all" and the sort on one line; where the words leave the sort no room, a line each, with the
              box of "select all" over the boxes of the rows (`mr-auto`: the line runs from the right). */}
          <div
            data-slot="card-head"
            className="space-y-2 phone:flex phone:flex-row-reverse phone:flex-wrap phone:items-center phone:justify-between phone:gap-2 phone:space-y-0 empty:hidden"
          >
            {sortable.length > 0 && onSort && sort && (
              <div className="flex items-center gap-2 phone:min-w-40 phone:flex-1" data-slot="card-sort">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground phone:justify-end">
                  <span className="shrink-0 phone:sr-only">{tc.table.sort}</span>
                  <NativeSelect value={sort.key} onChange={(e) => onSort({ key: e.target.value, order: sort.order })}>
                    {sortable.map((c) => (
                      <option key={c.id} value={c.sortKey}>
                        {c.header}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                {!descendingOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0 px-0"
                    aria-label={sort.order === 'asc' ? tc.table.sortAscending : tc.table.sortDescending}
                    onClick={() => onSort({ key: sort.key, order: sort.order === 'asc' ? 'desc' : 'asc' })}
                  >
                    {sort.order === 'asc' ? (
                      <ArrowUp className="size-4" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                )}
              </div>
            )}
            {selection && rows.length > 0 && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 text-sm text-muted-foreground max-md:pl-[1.0625rem] phone:mr-auto">
                <Checkbox checked={allOnPage} onChange={toggleAll} />
                {tc.table.selectAll}
              </label>
            )}
          </div>
          <Rows
            className={`divide-y divide-border/60 overflow-hidden rounded-lg border transition-opacity duration-fast ${fetching || stale ? 'opacity-60' : ''}`}
          >
            {busy &&
              Array.from({ length: 5 }, (_, i) => (
                <li key={i} aria-hidden="true" className="px-3 py-4">
                  <Skeleton className="h-4 w-full" />
                </li>
              ))}
            {!busy && error && (
              <li className="px-3 py-10 text-center text-sm text-muted-foreground">
                <p>{error}</p>
                {onRetry && (
                  <Button type="button" variant="outline" className="mt-3" onClick={onRetry}>
                    {tc.table.retry}
                  </Button>
                )}
              </li>
            )}
            {!busy && !error && rows.length === 0 && (
              <li className="px-3 py-10 text-center text-sm text-muted-foreground">{empty}</li>
            )}
            {!busy &&
              !error &&
              rows.map((row) => {
                const rid = rowId(row)
                const href = card.href?.(row)
                const opens = card.onOpen !== undefined && (card.canOpen?.(row) ?? true)
                const body = (
                  <>
                    <div className="min-w-0 flex-1">{card.render(row)}</div>
                    {(href || opens) && (
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                  </>
                )
                // In large text (a phone at the normal size has 18rem) the box and the menu leave the words no room: they stand
                // on a line of their own then, over the words.
                const beside = Boolean(selection || card.actions)
                const face = `flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-3 text-left outline-none focus-visible:bg-muted/60 pointer-coarse:min-h-row ${CARD_EDGE} ${selection ? 'pl-0 max-md:pl-0' : ''} ${card.actions ? 'max-md:pr-2' : ''} ${beside ? '@max-[17rem]:order-last @max-[17rem]:basis-full @max-[17rem]:pl-4!' : ''}`
                return (
                  <li
                    key={rid}
                    {...rowAttrs?.(row)}
                    data-row={rid}
                    aria-selected={selected?.has(rid) || undefined}
                    className={`flex items-center transition-colors ${beside ? '@max-[17rem]:flex-wrap @max-[17rem]:justify-between' : ''} ${selected?.has(rid) ? 'bg-primary/5' : ''} ${rowClass?.(row) ?? ''}`}
                  >
                    {selection && (
                      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center max-md:w-12.5">
                        <Checkbox
                          aria-label={tc.table.selectRow(rowLabel(row))}
                          checked={selected?.has(rid) ?? false}
                          onChange={() => toggleRow(rid)}
                        />
                      </label>
                    )}
                    {href ? (
                      <Link to={href} className={face}>
                        {body}
                      </Link>
                    ) : opens ? (
                      <button type="button" onClick={() => card.onOpen?.(row)} className={face}>
                        {body}
                      </button>
                    ) : (
                      <div className={face}>{body}</div>
                    )}
                    {card.actions && (
                      <div className="flex shrink-0 items-center pr-1 max-md:pr-1.5 max-md:empty:pl-0.5 max-md:has-[>[data-slot=switch]]:pr-4">
                        <NarrowContext.Provider value>{card.actions(row)}</NarrowContext.Provider>
                      </div>
                    )}
                  </li>
                )
              })}
          </Rows>
        </div>
      )}
      <div role="status" className="sr-only">
        {moved}
      </div>
      {drag && (
        <div
          data-slot="column-ghost"
          aria-hidden="true"
          className="pointer-events-none fixed z-50 truncate rounded-md border bg-background/95 px-3 py-2 text-xs font-medium text-foreground shadow-lg"
          style={{ left: drag.x - drag.grabX, top: drag.top, width: drag.width }}
        >
          {drag.label}
        </div>
      )}
      {squeezed > 0 && (
        <p className="text-xs text-muted-foreground" data-slot="columns-hidden">
          {tc.table.hiddenNarrow(squeezed)}
        </p>
      )}
      {footer}
      {paging && (
        <div className="flex flex-wrap items-center justify-between gap-3" data-slot="table-footer">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            {tc.table.pageSize}
            <span className="w-20">
              <NativeSelect
                value={String(prefs.pageSize)}
                onChange={(e) => update({ pageSize: Number(e.target.value) })}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {tc.table.page(paging.page)}
            </span>
            <Button type="button" variant="outline" disabled={!paging.hasPrev} onClick={paging.onPrev}>
              <ChevronLeft className="size-4" aria-hidden="true" />
              {tc.table.previous}
            </Button>
            <Button type="button" variant="outline" disabled={!paging.hasNext} onClick={paging.onNext}>
              {tc.table.next}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
      {/* Last, so that it can stay at the bottom of the screen while the rows scroll (it is `sticky`). */}
      {/* Drawn with nothing ticked as well: the bar shows itself, and goes with its motion. */}
      {selection && bulk}
    </div>
  )
}

// The menu at the table's far right: which columns, in which order, how tall a row, how many to a page, and back to
// how it was. A ghost icon: no border or fill until the pointer or the keyboard is on it.
function TableSettings<T>({
  all,
  hidden,
  order,
  density,
  pageSize,
  onToggle,
  onOrder,
  onDensity,
  onPageSize,
  onReset,
  onResetColumns,
  onResetWidths,
}: {
  all: Column<T>[]
  hidden: string[]
  order: string[]
  density: Density
  pageSize: number
  onToggle: (id: string, on: boolean) => void
  onOrder: (o: string[]) => void
  onDensity: (d: Density) => void
  onPageSize: (n: number) => void
  onReset: () => void
  onResetColumns: () => void
  onResetWidths: () => void
}) {
  const move = (i: number, by: -1 | 1) => {
    const next = [...order]
    const j = i + by
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    onOrder(next)
  }
  // Closes on Escape and on a click outside (the popover does that); focus returns to the button.
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={tc.table.settings}
        data-slot="table-settings"
        className="inline-flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-muted"
      >
        <ListFilter className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-3">
        {/* One column that may be narrower than a long name, which is then cut. */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
          <h3 className="text-sm font-medium">{tc.table.columns}</h3>
          <p className="text-xs text-muted-foreground">{tc.table.columnsHelp}</p>
          <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-0.5">
            {all.map((c, i) => (
              <li key={c.id} className="flex items-center gap-1">
                <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-sm">
                  <Checkbox
                    checked={c.required || !hidden.includes(c.id)}
                    disabled={c.required}
                    onChange={(e) => onToggle(c.id, e.target.checked)}
                  />
                  <span className="truncate">{c.header}</span>
                </label>
                <button
                  type="button"
                  aria-label={tc.table.moveUp(c.header)}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="inline-flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-30"
                >
                  <ChevronUp className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={tc.table.moveDown(c.header)}
                  disabled={i === all.length - 1}
                  onClick={() => move(i, 1)}
                  className="inline-flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-30"
                >
                  <ChevronDown className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" className="mt-1" onClick={onResetColumns}>
            {tc.table.resetColumns}
          </Button>
          <Button type="button" variant="outline" onClick={onResetWidths}>
            {tc.table.resetWidths}
          </Button>
        </div>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">{tc.table.density}</legend>
          <div className="flex gap-1">
            {(['compact', 'comfortable'] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={density === d}
                onClick={() => onDensity(d)}
                className={`h-8 pointer-coarse:h-9 flex-1 rounded-md border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${density === d ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}
              >
                {tc.table[d]}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="grid gap-1 text-sm font-medium">
          {tc.table.pageSize}
          <NativeSelect value={String(pageSize)} onChange={(e) => onPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button type="button" variant="outline" onClick={onReset}>
          {tc.table.reset}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
