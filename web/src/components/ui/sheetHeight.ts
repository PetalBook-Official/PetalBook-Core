import { useCallback, useRef, type Ref } from 'react'
import { EASE, flow, motionOk, MS, ROOM, typing } from '@/lib/motion'
import { beginsDrawn } from '@/lib/drawn'
import { withKeyboard } from '@/lib/keyboardMove'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { give } from '@/lib/backing'
import { comesUp, FEET, HEIGHT, holdsDown, rises, sunk } from '@/lib/rise'

// A sheet stands on the bottom of the window, so when what is in it grows, or the keyboard comes, its top jumps. This puts
// it back where it was, by `transform`, and lets it go from there to its place (docs/design/motion.md, "Sheets"). The
// sheet is laid out once, at its new height, and nothing in it is measured or drawn again on the way.
//
// - The way it comes and goes is another property (`translate`, sheets.css): the two add up, so what comes late, while
//   the sheet is still on its way in, changes nothing of where its top is.
// - The foot stands: it stays at the bottom while the sheet grows over it, and is neither carried off nor brought back.
// - A sheet that gets lower is above the window's edge for the moment. What would show under it is filled with the ground
//   that is at its lower edge: under a foot that stands, that foot's own.

// What grows out of its button. On a phone it does that in more time than elsewhere (motion.css), and is seen from the start.
const GROWS = '[data-slot="dropdown-menu-content"], [data-slot="popover-content"], [data-slot="context-menu-content"]'
const PHONE = '(width < 48rem)'

interface Size {
  width: number
  // Its height, and that of what it shows: without the edge it keeps clear (the keyboard, the home indicator).
  height: number
  inner: number
}
const sizeOf = (el: HTMLElement): Size => ({ width: el.offsetWidth, height: el.offsetHeight, inner: el.clientHeight })

// How far down a motion of this file has it at the moment.
function lowered(el: Element): number {
  const { transform } = getComputedStyle(el)
  return transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0
}

// Something in it changes its height step by step already (a message that opens, ui/motion): the sheet goes with that.
const opens = (el: Element) =>
  el.getAnimations?.({ subtree: true }).some((a) => a.id === ROOM && a.playState === 'running') ?? false

const clear = (color: string) => !color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)'

// Shadows of the sheet's own shape, which reach `by` pixels further down and leave no gap on the way.
function fill(by: number, height: number, ground: string): string {
  const at: number[] = []
  for (let y = Math.max(1, height); y < by; y += height) at.push(y)
  return [...at, by].map((y) => `0 ${y}px 0 0 ${ground}`).join(', ')
}

/** Follows the height of a sheet. Returns how to stop. */
export function followHeight(el: HTMLElement): () => void {
  if (typeof ResizeObserver !== 'function') return () => {}
  let was: Size | undefined
  let running: Animation[] = []
  let undo: (() => void)[] = []
  const rest = () => {
    for (const a of running) a.cancel()
    for (const f of undo) f()
    running = []
    undo = []
  }
  const put = (on: HTMLElement, name: string, value: string) => {
    const own = on.style.getPropertyValue(name)
    on.style.setProperty(name, value)
    undo.push(() => (own ? on.style.setProperty(name, own) : on.style.removeProperty(name)))
  }

  const look = () => {
    const now = sizeOf(el)
    const before = was
    was = now
    if (!before || (before.height === now.height && before.inner === now.inner && before.width === now.width)) return
    // Turned, folded, or not on the screen: there is nothing to go on from.
    if (before.width !== now.width || !before.height || !now.height) return rest()
    // One that is closing has one motion, its way down.
    if (el.hasAttribute('data-ending-style') || !rises(el) || !motionOk() || opens(el)) return
    // What follows the words as they are typed is at its new height at once. (The keyboard is not typing: it changes what
    // the sheet keeps clear.)
    const cleared = now.height - now.inner !== before.height - before.inner
    if (typing() && !cleared) return rest()
    const grown = now.height - before.height
    const shown = now.inner - before.inner
    // On its way in or out it is a part of its height further down, and that part has grown too.
    const from = lowered(el) + grown * (1 - sunk(el).part)
    const box = el.getBoundingClientRect()
    const bottom = box.bottom - (now.height - el.clientTop - now.inner)
    const fits = el.scrollHeight <= el.clientHeight + 1
    const atEdge = [...el.querySelectorAll<HTMLElement>(FEET)].flatMap((foot) => {
      const at = lowered(foot)
      const stands = Math.abs(foot.getBoundingClientRect().bottom - at - bottom) < 2
      return stands ? [{ foot, start: at - shown }] : []
    })
    // Further down than the sheet is only where the sheet need not cut off what is in it.
    const feet = atEdge.filter(({ start }) => Math.abs(start) > 0.5 && (start < 0 || fits))
    rest()
    if (Math.abs(from) <= 0.5) return
    const { backgroundColor, boxShadow } = getComputedStyle(el)
    // A foot without a ground of its own has the sheet's.
    const groundOf = (foot?: HTMLElement) => {
      const own = foot ? getComputedStyle(foot).backgroundColor : ''
      return clear(own) ? backgroundColor : own
    }
    // What the sheet keeps clear under its foot (the home indicator).
    const kept = now.height - el.clientTop - now.inner
    if (from < 0) {
      // Where the foot stands it brings the ground below it along (below); else it is the sheet's lower edge.
      const under = fill(Math.ceil(-from), now.height, feet.length ? backgroundColor : groundOf(atEdge[0]?.foot))
      put(el, 'box-shadow', boxShadow && boxShadow !== 'none' ? `${under}, ${boxShadow}` : under)
      if (feet.some((f) => f.start > 0)) put(el, 'overflow', 'visible')
    }
    // With the keyboard it stands on that, and goes when and as that does.
    const timing = (cleared && withKeyboard()) || { ms: MS.grow, ease: EASE.move }
    const down = (y: number) => [{ transform: `translateY(${y}px)` }, { transform: 'translateY(0px)' }]
    running = [
      flow(el, down(from), timing),
      ...feet.map(({ foot, start }) => {
        // What it goes over is not to be seen through it, nor between it and the window's edge.
        const ground = groundOf(foot)
        put(foot, 'background-color', ground)
        if (kept > 0.5) put(foot, 'box-shadow', `0 ${kept}px 0 0 ${ground}`)
        return flow(foot, down(start), timing)
      }),
    ]
    for (const a of running) a.id = HEIGHT
    const mine = running
    mine[0]!.onfinish = () => running === mine && rest()
  }

  const watch = new ResizeObserver(look)
  watch.observe(el, { box: 'border-box' })
  return () => {
    watch.disconnect()
    rest()
  }
}

/** The ref of a sheet, along with a ref it has already. */
export function useSheetHeight(also?: Ref<HTMLElement>) {
  const stop = useRef<(() => void) | undefined>(undefined)
  return useCallback(
    (node: HTMLElement | null) => {
      // (What it was before it goes is what a copy of it goes on from: first the other ref, and then this ends.)
      give(also, node)
      stop.current?.()
      if (node && !exitGhostSwitch.off) comesUp(node)
      const height = node ? followHeight(node) : undefined
      const motion =
        !node || !motionOk()
          ? undefined
          : rises(node)
            ? holdsDown(node)
            : node.matches(GROWS) && window.matchMedia(PHONE).matches
              ? beginsDrawn(node)
              : undefined
      stop.current = () => {
        height?.()
        motion?.()
      }
    },
    [also],
  )
}
