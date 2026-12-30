import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { hearsOfKeyboard, pageHeight } from '@/lib/keyboardMove'
import { viewTop } from '@/lib/keepPlace'
import { useEdgePadding } from '@/lib/windowEdges'

// The room around what opens from a button: popovers and menus (ui/popover, ui/dropdown-menu, ui/context-menu).

// What floats over the page on a touch screen (bars.css): a capsule, a circle, a document's name.
const FLOATING = '.bar-group, .bar-capsule, .bar-button, [data-slot="bar-page-title"]'
// From a floating capsule or circle, and from any other button.
const FLOAT_GAP = 10
const GAP = 6
// The height of what floats in a bar.
const ROW = 44

const says = (query: string) => typeof matchMedia === 'function' && matchMedia(query).matches
const touch = () => says('(pointer: coarse)')

// How far from its trigger a popup stands. A button inside a capsule is shorter than the capsule, and it is the capsule
// the eye sees: what is inside it is added.
export function gapFrom(trigger: Element | null, side: string): number {
  if (!trigger || !touch()) return GAP
  const host = trigger.closest(FLOATING)
  // A bare icon in the row of a top bar (the save state beside a path) stands level with the capsules of that row.
  if (!host && !trigger.closest('header[data-fold]')) return GAP
  const own = trigger.getBoundingClientRect()
  const out = host?.getBoundingClientRect()
  const inside = !out
    ? (ROW - own.height) / 2
    : side === 'bottom'
      ? out.bottom - own.bottom
      : side === 'top'
        ? own.top - out.top
        : 0
  return FLOAT_GAP + Math.max(0, inside) + (side === 'bottom' ? editBarUnder(trigger, own.bottom + inside) : 0)
}

// ---- what opens from the top bar ----

const topBar = (trigger: Element) => trigger.closest('header[data-fold], header.bar-strip')

// How much further down the edit bar reaches, where it stands under the top bar's row (`row`: the row's foot).
function editBarUnder(trigger: Element, row: number): number {
  if (!topBar(trigger)) return 0
  let more = 0
  for (const tools of document.querySelectorAll('.bar-capsule')) {
    const at = tools.getBoundingClientRect()
    if (at.height && at.top >= row - 1 && at.top < row + ROW) more = Math.max(more, at.bottom - row)
  }
  return more
}

// Under this, what is left below the bar is no place for a menu: it comes from the bottom instead.
const LEAST = 160

// Sets on the positioner of a popup the height there is for it (--bar-room, edges.css), where its trigger is in the top
// bar: it then stands under the bar, never beside or over it, and scrolls inside.
export function fitUnderBar(positioner: HTMLElement, trigger: Element | null) {
  if (!trigger || !topBar(trigger)) return
  const fit = () => {
    const root = getComputedStyle(document.documentElement)
    const view = window.visualViewport
    const keyboard = parseFloat(root.getPropertyValue('--keyboard')) || 0
    const foot = Math.min(view ? viewTop() + view.height : Infinity, window.innerHeight - keyboard)
    const safe = safeAreas()
    const under = trigger.getBoundingClientRect().bottom + gapFrom(trigger, 'bottom')
    const room = foot - under - Math.max(8, safe.bottom)
    positioner.toggleAttribute('data-bar-sheet', room < LEAST)
    const height = room < LEAST ? foot - safe.top - 16 : room
    positioner.style.setProperty('--bar-room', `${Math.floor(height)}px`)
    positioner.setAttribute('data-bar-room', room < 2 * LEAST ? 'tight' : '')
  }
  fit()
  window.addEventListener('resize', fit)
  window.visualViewport?.addEventListener('resize', fit)
  return () => {
    window.removeEventListener('resize', fit)
    window.visualViewport?.removeEventListener('resize', fit)
  }
}

// Over a keyboard a popup that has no room beside its button lies partly behind the keyboard, or out of the top: it is moved
// into what is in view, over its button if need be. (Its height is the stylesheet's then, edges.css.) It goes there with the
// keyboard (index.css).
export function fitOverKeyboard(positioner: HTMLElement) {
  const root = document.documentElement
  const fit = () => {
    let by = 0
    if (root.hasAttribute('data-keyboard') && !positioner.hasAttribute('data-bar-sheet')) {
      const keyboard = parseFloat(root.style.getPropertyValue('--keyboard')) || 0
      const page = Math.max(root.clientHeight, window.innerHeight)
      const moved = parseFloat(getComputedStyle(positioner).translate?.split(' ')[1] ?? '') || 0
      const at = positioner.getBoundingClientRect()
      const top = Math.max(8, safeAreas().top) + viewTop()
      const bottom = page - keyboard + viewTop() - 8
      by = Math.min(0, bottom - (at.bottom - moved))
      by = Math.round(Math.max(by, top - (at.top - moved)))
    }
    const translate = by ? `0px ${by}px` : ''
    if (positioner.style.translate !== translate) positioner.style.translate = translate
  }
  fit()
  const marks = new MutationObserver(fit)
  marks.observe(root, { attributes: true, attributeFilter: ['data-keyboard', 'style'] })
  marks.observe(positioner, { attributes: true, attributeFilter: ['style', 'data-bar-sheet'] })
  const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
  sized?.observe(positioner)
  return () => {
    marks.disconnect()
    sized?.disconnect()
  }
}

// The capsule of the title, where a button stands in it on a touch screen: what opens from the button stands by the
// capsule, so that its place does not move with what else the capsule holds.
export const capsuleOf = (button: Element | null): Element | null =>
  (touch() ? button?.closest('[data-slot="bar-page-title"]') : null) ?? button

type Room = { top: number; right: number; bottom: number; left: number }

const NONE: Room = { top: 0, right: 0, bottom: 0, left: 0 }

// The safe areas in px (--safe-*, edges.css), read from an element that is padded by them.
// (They do not change with the keyboard: what is drawn for that takes them as they were, or the browser would work out the
// styles of the whole page for the answer, and again for what is then drawn.)
let probe: HTMLElement | undefined
let known: { safe: Room; height: number } | undefined
function safeAreas(): Room {
  if (typeof document === 'undefined' || !touch()) return NONE
  if (!probe?.isConnected) {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText =
      'position:fixed;visibility:hidden;width:0;height:0;pointer-events:none;' +
      'padding:var(--safe-top,0px) var(--safe-right,0px) var(--safe-bottom,0px) var(--safe-left,0px)'
    document.documentElement.append(probe)
  } else if (known && hearsOfKeyboard() && known.height === pageHeight()) return known.safe
  const said = getComputedStyle(probe)
  const px = (value: string) => parseFloat(value) || 0
  const safe = {
    top: px(said.paddingTop),
    right: px(said.paddingRight),
    bottom: px(said.paddingBottom),
    left: px(said.paddingLeft),
  }
  known = { safe, height: pageHeight() }
  return safe
}

// How far popups keep from the window's edges: from its sides as far as the floating bars do (--bar-side, bars.css),
// and, as the bars, more where an edge has a safe area or a shell says what is over it (`shell`, lib/windowEdges).
export function edgeRoom(shell?: Room, safe: Room = safeAreas()): Room {
  const side = !touch() ? 8 : says('(pointer: coarse) and (width >= 360px)') ? 16 : 12
  return {
    top: Math.max(8, safe.top, shell?.top ?? 0),
    bottom: Math.max(8, safe.bottom, shell?.bottom ?? 0),
    left: Math.max(side, safe.left, shell?.left ?? 0),
    right: Math.max(side, safe.right, shell?.right ?? 0),
  }
}
export const useEdgeRoom = () => edgeRoom(useEdgePadding())

// The positioner's ref.
export function useUnderBar(from: () => Element | null) {
  const latest = useRef(from)
  useLayoutEffect(() => void (latest.current = from))
  return useCallback((positioner: HTMLDivElement | null) => {
    if (!positioner) return
    const undo = [fitUnderBar(positioner, latest.current()), fitOverKeyboard(positioner)]
    return () => undo.forEach((stop) => stop?.())
  }, [])
}

// How a popup is placed. A button in a bar that stays while the page scrolls keeps its popup with it: placed on the page,
// the popup would go along with the page and be fetched back after each step, which is seen as a jump. (Not over a
// keyboard: there a phone moves what is fixed by itself.)
export function placedBy(trigger: Element | null): 'fixed' | 'absolute' {
  if (document.documentElement.hasAttribute('data-keyboard')) return 'absolute'
  for (let el = trigger; el; el = el.parentElement) {
    const { position } = getComputedStyle(el)
    if (position === 'fixed' || position === 'sticky') return 'fixed'
  }
  return 'absolute'
}

// The button a popup belongs to: its root holds the place, the trigger fills it, the content measures from it.
type Held = { get: () => Element | null; set: (element: Element | null) => void }
export const TriggerContext = createContext<Held | null>(null)

export function useTriggerPlace(): Held {
  const [held] = useState<Held>(() => {
    let at: Element | null = null
    return { get: () => at, set: (element) => void (at = element) }
  })
  return held
}

function give<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

// The trigger's ref: the caller's own, and the place.
export function useTriggerRef<T extends Element>(theirs: Ref<T> | undefined) {
  const held = useContext(TriggerContext)
  return useCallback(
    (element: T | null) => {
      held?.set(element)
      give(theirs, element)
    },
    [held, theirs],
  )
}
