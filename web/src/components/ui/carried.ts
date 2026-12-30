// What follows the pointer when something is taken out of its list, to a folder or to another column: a copy of the row or
// the card itself, over everything, on the raised ground of what is held (motion.css). Only its transform changes.
import { makeGhost } from '@/components/ui/exitGhost'
import { lower, raise } from '@/components/ui/sortable'
import { EASE, flow, motionOk, MS } from '@/lib/motion'

interface Point {
  x: number
  y: number
}

export interface Carried {
  // Where its left top corner is, in the window.
  at: () => Point
  put: (x: number, y: number) => void
  // It ends: back to where `row` is, or into the place it was let go on. `then` once it is there.
  back: (then?: () => void) => void
  into: (place?: Point) => void
}

// How wide and how tall a copy beside the pointer is at most, and where it stands from it: beside a mouse, above a finger.
const WIDE = 240
const TALL = 72
const BESIDE = { x: 14, y: 10 }
const ABOVE = 28

// `count`: how many are moved with it; more than one lie as a stack with their number. `grab`: it is held where it was
// taken hold of, in its full size; without, it is no larger than a name needs and stands beside the pointer, so that what
// is under the pointer can be read.
export function carried(
  row: HTMLElement,
  { count = 1, finger = false, grab }: { count?: number; finger?: boolean; grab?: Point },
): Carried {
  const from = row.getBoundingClientRect()
  const w = grab ? from.width : Math.min(from.width, WIDE)
  const h = grab ? from.height : Math.min(from.height, TALL)
  const slip = document.createElement('div')
  slip.dataset.slot = 'carried'
  slip.setAttribute('aria-hidden', 'true')
  slip.className = 'pointer-events-none fixed top-0 left-0 z-[100] will-change-transform'
  const face = document.createElement('div')
  face.className = `overflow-hidden rounded-lg text-sm ${from.height > h ? '[&>*]:[mask-image:linear-gradient(to_bottom,#000_2.5rem,transparent_4.5rem)]' : ''}`
  Object.assign(face.style, { width: `${w}px`, height: `${h}px` })
  const copy = makeGhost(row)
  // As it stands in the page, less its place there.
  Object.assign(copy.style, {
    width: '100%',
    margin: '0',
    listStyle: 'none',
    transform: '',
    contentVisibility: 'visible',
  })
  face.append(copy)
  // The ground is the one under the row in the page.
  raise(row)
  for (const k of ['--lifted-ground', '--lifted-own']) face.style.setProperty(k, row.style.getPropertyValue(k))
  lower(row)
  face.setAttribute('data-lifted', '')
  if (count > 1) {
    for (const n of [2, 1]) {
      const under = document.createElement('div')
      under.className = 'absolute inset-0 rounded-lg bg-background shadow-sm ring-1 ring-foreground/10'
      under.style.transform = `translate(${n * 4}px, ${n * 4}px)`
      slip.append(under)
    }
  }
  slip.append(face)
  if (count > 1) {
    const badge = document.createElement('span')
    badge.dataset.slot = 'carried-count'
    badge.className =
      'absolute -top-2 -right-2 z-40 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium tabular-nums text-primary-foreground'
    badge.textContent = String(count)
    slip.append(badge)
  }
  document.body.append(slip)

  let at: Point | null = null
  const place = (p: Point, more = '') => `translate3d(${p.x}px, ${p.y}px, 0)${more}`
  const end = (to: Keyframe, ms: number, ease: string, then?: () => void) => {
    const gone = () => {
      slip.remove()
      then?.()
    }
    if (!motionOk()) return gone()
    flow(slip, [{ transform: slip.style.transform, opacity: 1 }, to], { ms, ease, keep: true }).finished.then(
      gone,
      gone,
    )
  }
  return {
    at: () => at ?? { x: from.left, y: from.top },
    put: (x, y) => {
      const first = at === null
      if (grab) at = { x: x - grab.x + from.left, y: y - grab.y + from.top }
      else if (finger) at = { x: Math.min(Math.max(x - w / 2, 8), window.innerWidth - w - 8), y: y - h - ABOVE }
      else at = { x: x + BESIDE.x, y: y + BESIDE.y }
      slip.style.transform = place(at)
      // From its place in the page to the pointer.
      if (first && !grab && motionOk())
        flow(face, { transform: `translate(${from.left - at.x}px, ${from.top - at.y}px)` }, { ease: EASE.move })
    },
    back: (then) => {
      const r = row.isConnected ? row.getBoundingClientRect() : null
      if (r && (r.width || r.height))
        end({ transform: place({ x: r.left, y: r.top }), opacity: 1 }, MS.base, EASE.move, then)
      else end({ transform: slip.style.transform, opacity: 0 }, MS.fast, 'ease-out', then)
    },
    into: (to) => {
      if (to) end({ transform: place(to), opacity: 0 }, MS.base, EASE.move)
      else end({ transform: `${slip.style.transform} scale(0.85)`, opacity: 0 }, MS.fast, 'ease-out')
    },
  }
}
