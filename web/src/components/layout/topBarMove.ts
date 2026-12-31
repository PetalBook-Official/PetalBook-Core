import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { EASE, flow, motionOk, SHIFT, SIDE } from '@/lib/motion'
import { movedByWidth } from '@/components/ui/sidebar'
import { sliding } from '@/components/ui/slide'
import { underPicture } from '@/lib/pageBack'

// Back and the page's name in the bar go from where they stood to where they stand (docs/design/motion.md, "Back and the
// name in the bar"). Each page draws a bar of its own, so a transition of the stylesheet cannot do it: a bar that leaves
// says where the two were, and the one that takes its place starts them there. The same within one bar, when Back or the
// sidebar's button comes or goes. Places are told from the bar's left edge: the sidebar moving the bar does not count.

// Where each of the two starts, from the bar's left edge; null for one that is not there.
interface Stood {
  back: number | null
  name: number | null
}
const PARTS = { back: 'bar-back', name: 'bar-name' } as const

const partOf = (bar: HTMLElement, part: keyof Stood) =>
  bar.querySelector<HTMLElement>(`:scope > [data-slot="bar-title"] > [data-slot="${PARTS[part]}"]`)
function read(bar: HTMLElement): Stood {
  const start = bar.getBoundingClientRect().x
  const x = (part: keyof Stood) => {
    const el = partOf(bar, part)
    return el && (part === 'back' || el.textContent !== '') ? el.getBoundingClientRect().x - start : null
  }
  return { back: x('back'), name: x('name') }
}

// What the bar before left, and when.
let left: (Stood & { at: number }) | null = null
const GAP_MS = 100

// `state`: what of this bar places the two; `on`: whether they move at all (a phone, or a screen that is touched);
// `drawn`: the bar comes with a page that the browser has already moved.
export function useBarMove(bar: RefObject<HTMLElement | null>, state: string, on: boolean, drawn = false) {
  const stood = useRef<Stood | null>(null)
  const running = useRef<Animation[]>([])
  const may = useRef(on)
  useLayoutEffect(() => {
    may.current = on
  }, [on])

  const move = (from: Stood, how: { ms?: number; ease: string } = { ease: EASE.move }) => {
    const el = bar.current
    if (!el) return
    running.current.forEach((m) => m.cancel())
    running.current = []
    const now = (stood.current = read(el))
    if (!may.current || !motionOk() || underPicture() || sliding()) return
    for (const part of ['back', 'name'] as const) {
      const at = now[part]
      const was = from[part]
      const target = partOf(el, part)
      if (at === null || !target) continue
      let start: Keyframe | null = null
      if (was === null) start = part === 'back' ? { opacity: 0, translate: `-${SHIFT}px 0` } : { opacity: 0 }
      else if (Math.abs(was - at) > 0.5) start = { translate: `${was - at}px 0` }
      if (start) running.current.push(flow(target, start, how))
    }
  }
  const latest = useRef(move)
  useLayoutEffect(() => {
    latest.current = move
  })

  // (As it was when the bar came.)
  const came = useRef(drawn)
  // The bar comes, and goes.
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const from = left
    left = null
    if (from && performance.now() - from.at < GAP_MS && !came.current) latest.current(from)
    else stood.current = read(el)
    return () => {
      left = { ...read(el), at: performance.now() }
    }
  }, [bar])

  const before = useRef(state)
  useLayoutEffect(() => {
    if (before.current === state) return
    before.current = state
    if (stood.current) latest.current(stood.current)
  }, [state])

  // The sidebar's button comes into the bar and goes without the bar being drawn anew: with the sidebar, or at once
  // where the window's width moved that.
  useEffect(() => {
    const el = bar.current
    if (!el || typeof MutationObserver === 'undefined') return
    const seen = new MutationObserver(() => {
      if (stood.current) latest.current(movedByWidth() ? read(el) : stood.current, SIDE)
    })
    seen.observe(el, { childList: true })
    return () => seen.disconnect()
  }, [bar])

  // Called once the bar has been fitted: what stands where now. Not on the way there.
  return () => {
    if (bar.current && !running.current.some((m) => m.playState === 'running')) stood.current = read(bar.current)
  }
}
