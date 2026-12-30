// The places of a list whose items make way for one that is carried: measured once, when it is picked up; after that only
// numbers are worked with, and only the items that change their place are given a transform. A column, a row or a grid,
// by how the items stand.
import { EASE, motionOk, MS } from './motion'

export interface Spot {
  x: number
  y: number
}
interface Size {
  w: number
  h: number
}

export class SortLine {
  readonly items: readonly HTMLElement[]
  readonly from: number
  private readonly list: HTMLElement
  private readonly guest: Size
  // Where each item stands, from the start of what the list holds, however far that is scrolled.
  readonly boxes: (Spot & Size)[]
  readonly axis: 'x' | 'y' | 'grid'
  private readonly gap: number
  private readonly shown: (Spot | null)[]
  private to: number
  private readonly tops: Spot[]

  // `from`: which of the items is carried, or -1 for one of another list, of the size `guest`.
  constructor(list: HTMLElement, items: readonly HTMLElement[], from: number, guest: Size = { w: 0, h: 0 }) {
    this.list = list
    this.items = items
    this.from = from
    this.guest = guest
    const o = this.origin()
    this.boxes = items.map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left - o.x, y: r.top - o.y, w: r.width, h: r.height }
    })
    const [a, b] = this.boxes
    const same = (k: 'x' | 'y') => this.boxes.every((r) => Math.abs(r[k] - a![k]) < 1)
    this.axis = !a || same('x') ? 'y' : same('y') ? 'x' : 'grid'
    this.gap = !a || !b ? 8 : this.axis === 'x' ? b.x - a.x - a.w : this.axis === 'y' ? b.y - a.y - a.h : 0
    this.shown = items.map(() => null)
    this.to = from < 0 ? items.length : from
    this.tops = this.places()
  }

  origin(): Spot {
    const r = this.list.getBoundingClientRect()
    return { x: r.left - this.list.scrollLeft, y: r.top - this.list.scrollTop }
  }

  get size(): Size {
    return this.from < 0 ? this.guest : this.boxes[this.from]!
  }

  // Where the last of them ends.
  get end(): Spot {
    const last = this.boxes[this.boxes.length - 1]
    return last ? { x: last.x + last.w, y: last.y + last.h } : { x: 0, y: 0 }
  }

  // Where the carried one would stand at each place it can take.
  private places(): Spot[] {
    if (this.axis === 'grid' && this.from >= 0) return this.boxes.map(({ x, y }) => ({ x, y }))
    const k = this.axis === 'x' ? 'x' : 'y'
    const long = this.axis === 'x' ? 'w' : 'h'
    const start = this.boxes[0] ?? { x: 0, y: 0 }
    let at = start[k]
    const out = [{ x: start.x, y: start.y, [k]: at }]
    this.boxes.forEach((r, i) => {
      if (i === this.from) return
      at += r[long] + this.gap
      out.push({ x: start.x, y: start.y, [k]: at })
    })
    return out
  }

  // The place nearest to where the carried one is.
  near(at: Spot): number {
    let best = 0
    let least = Infinity
    this.tops.forEach((s, i) => {
      const [x, y] = [this.axis === 'y' ? 0 : s.x - at.x, this.axis === 'x' ? 0 : s.y - at.y]
      const far = x * x + y * y
      if (far < least) [best, least] = [i, far]
    })
    return best
  }

  place(to: number): Spot {
    return this.tops[to] ?? this.end
  }

  // The others make way for it at `to` (null: as if it were not there, for one of another list).
  show(to: number | null) {
    const next = to ?? this.items.length
    if (next === this.to) return
    this.to = next
    const { from, axis } = this
    const by = (axis === 'x' ? this.size.w : this.size.h) + this.gap
    this.items.forEach((_, i) => {
      if (i === from) return
      // Its place among the others, and then among all.
      const rank = from >= 0 && i > from ? i - 1 : i
      const at = rank >= next ? rank + 1 : rank
      if (axis === 'grid' && from >= 0) {
        const [s, r] = [this.boxes[at]!, this.boxes[i]!]
        return this.move(i, at === i ? null : { x: s.x - r.x, y: s.y - r.y })
      }
      const steps = from < 0 ? at - i : Math.sign(at - i)
      this.move(i, steps === 0 ? null : axis === 'x' ? { x: steps * by, y: 0 } : { x: 0, y: steps * by })
    })
  }

  private move(i: number, to: Spot | null) {
    const was = this.shown[i]
    if (was?.x === to?.x && was?.y === to?.y) return
    this.shown[i] = to
    const { style } = this.items[i]!
    style.transition = motionOk() ? `transform ${MS.base}ms ${EASE.move}` : 'none'
    style.transform = to ? `translate3d(${to.x}px, ${to.y}px, 0)` : ''
  }

  // Everything as the page has it.
  clear() {
    for (const { style } of this.items) {
      style.transform = ''
      style.transition = ''
    }
    this.shown.fill(null)
    this.to = this.from < 0 ? this.items.length : this.from
  }
}
