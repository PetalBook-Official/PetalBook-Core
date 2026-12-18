// The arithmetic behind a table's columns, kept apart from the component so it can be tested without a browser:
// where a dragged column lands, which neighbour a keyboard move swaps with, and how a width changes while a column's
// edge is dragged. Widths are pixels per column; the flexible column takes up the slack.

// Takes `id` out of `order` and puts it before or after `ref`. A column that is not in the list, or is `ref` itself,
// leaves the order as it was. Ids in `pinned` stay where they are: they cannot be moved, nor be the reference.
export function moveColumn(
  order: readonly string[],
  id: string,
  ref: string,
  side: 'before' | 'after',
  pinned: readonly string[] = [],
): string[] {
  if (id === ref || !order.includes(id) || !order.includes(ref)) return [...order]
  if (pinned.includes(id) || pinned.includes(ref)) return [...order]
  // The movable ones are moved among themselves; the pinned keep their own places.
  const free = order.filter((c) => !pinned.includes(c))
  const rest = free.filter((c) => c !== id)
  const at = rest.indexOf(ref) + (side === 'after' ? 1 : 0)
  rest.splice(at, 0, id)
  let k = 0
  return order.map((c) => (pinned.includes(c) ? c : rest[k++]))
}

// One step by keyboard: `id` swaps places with the next column to its left or right among those `shown` (the order
// holds the hidden ones too, which stay out of the way). At either end nothing moves.
export function stepColumn(
  order: readonly string[],
  shown: readonly string[],
  id: string,
  by: -1 | 1,
  pinned: readonly string[] = [],
): string[] {
  const i = shown.indexOf(id)
  const next = shown[i + by]
  if (i < 0 || next === undefined) return [...order]
  return moveColumn(order, id, next, by < 0 ? 'before' : 'after', pinned)
}

// Where a dragged column would drop, as a gap among the shown ones: 0 is before the first, n after the last. `mids`
// are the horizontal middles of the shown headers; the gap is the first whose middle is right of the pointer.
export function dropGap(mids: readonly number[], x: number): number {
  const i = mids.findIndex((m) => x < m)
  return i < 0 ? mids.length : i
}

// The full order after dropping `id` into gap `gap` of the `shown` columns (see dropGap).
export function dropColumn(
  order: readonly string[],
  shown: readonly string[],
  id: string,
  gap: number,
  pinned: readonly string[] = [],
): string[] {
  if (shown.length === 0) return [...order]
  if (gap >= shown.length) return moveColumn(order, id, shown[shown.length - 1], 'after', pinned)
  return moveColumn(order, id, shown[Math.max(0, gap)], 'before', pinned)
}

// The room the shares are of: the table's width less the columns that have a width of their own.
export const roomOf = (tableWidth: number, fixed: number) => Math.max(0, tableWidth - fixed)

// The widest a column is dragged to, in pixels (never below its least width).
export const DRAG_MAX = 640
export const widthMax = (min: number) => Math.max(min, DRAG_MAX)

// A width held between a column's least and its most, in whole pixels.
export const clampWidth = (w: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(Math.max(min, max), w)))

// Widths saved as shares of the table (numbers under 1) become pixels at the room the table has now; pixels are kept.
// Shares cannot be told without a room (a table never measured), and are left out.
export function migrateWidths(saved: Record<string, number>, room: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, v] of Object.entries(saved)) {
    if (v >= 1) out[id] = v
    else if (room > 0) out[id] = Math.round(v * room)
  }
  return out
}

// A column as the layout sees it: `content` is the widest of its header and its cells on this page, in pixels with the
// cell's padding (0 when not measured), `min` its least width, `autoMax` the most its content gives it before it is
// cut with an ellipsis, `flex` whether it is the table's flexible column, `saved` the width the person gave it.
export interface LayoutColumn {
  id: string
  content: number
  min: number
  autoMax: number
  flex?: boolean
  saved?: number
}

// The width of every column, in whole pixels. A column the person sized has that width (within its least and most);
// the others are as wide as their content (within the same, and cut at `autoMax`). The flexible column takes what is
// left of `room`, never less than its least width, unless the person sized it too. When the others do not leave the
// flexible column its least width, those not sized by the person give up what they have over their least width, in
// proportion; what still does not fit makes the table wider than the room, and it scrolls in its own box.
export function layoutWidths(
  cols: readonly LayoutColumn[],
  room: number,
): { widths: Record<string, number>; max: Record<string, number>; total: number } {
  const widths: Record<string, number> = {}
  const max: Record<string, number> = {}
  const start = (c: LayoutColumn) => Math.ceil(Math.min(Math.max(c.content, c.min), Math.max(c.autoMax, c.min)))
  for (const c of cols) {
    max[c.id] = c.flex ? Math.max(c.min, DRAG_MAX, room) : widthMax(c.min)
    widths[c.id] = c.saved !== undefined ? clampWidth(c.saved, c.min, max[c.id]) : start(c)
  }
  const flex = cols.find((c) => c.flex)
  if (flex && flex.saved === undefined) {
    const others = cols.filter((c) => c !== flex)
    const used = others.reduce((n, c) => n + widths[c.id], 0)
    const excess = room > 0 ? used + flex.min - room : 0
    const loose = others.filter((c) => c.saved === undefined)
    const spare = loose.reduce((n, c) => n + Math.max(0, widths[c.id] - c.min), 0)
    if (excess > 0 && spare > 0) {
      const give = Math.min(excess, spare)
      for (const c of loose) {
        const over = Math.max(0, widths[c.id] - c.min)
        widths[c.id] -= Math.min(over, Math.ceil((give * over) / spare))
      }
    }
    const left = others.reduce((n, c) => n + widths[c.id], 0)
    widths[flex.id] = Math.max(flex.min, Math.floor(room - left))
  }
  return { widths, max, total: cols.reduce((n, c) => n + widths[c.id], 0) }
}

// The least width of each column: what it declares, unless the box is narrow and those together do not fit the room,
// when each may go down to its narrow least width (never above its declared one).
export function leastWidths(
  cols: readonly { id: string; min: number; narrowMin: number }[],
  room: number,
  narrow: boolean,
): Record<string, number> {
  const fits = cols.reduce((n, c) => n + c.min, 0) <= room
  // The narrow least widths are for fitting without a scroll: when even they do not fit, the table scrolls anyway and
  // nothing is cut below its declared least width.
  const narrowFits = cols.reduce((n, c) => n + Math.min(c.min, c.narrowMin), 0) <= room
  const out: Record<string, number> = {}
  for (const c of cols) out[c.id] = narrow && !fits && narrowFits ? Math.min(c.min, c.narrowMin) : c.min
  return out
}
