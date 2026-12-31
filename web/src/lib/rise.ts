// The sheets from the script's side (sheets.css says how they move): whether an element is one as the window stands now,
// and where it is on its way.

import { whenDrawn } from '@/lib/drawn'

/** How much further than its own height a sheet goes down: its shadow stands above its top (--sunk, sheets.css). */
export const SUNK = 16

const styleOf = (el: Element) => (el.isConnected ? getComputedStyle(el) : null)

/** Whether it comes from the bottom of the window: a sheet, or the ground under one. */
export const rises = (el: Element) => styleOf(el)?.getPropertyValue('--rises').trim() === '1'

/** How it looks at this moment, for a copy that goes on from there; null for what is no sheet. */
export function midway(el: Element): { translate: string; opacity: string } | null {
  const style = styleOf(el)
  if (style?.getPropertyValue('--rises').trim() !== '1') return null
  return { translate: style.translate, opacity: style.opacity }
}

/** How far down it is: `part` of its own height, and that in pixels with what is added to it. */
export function sunk(el: HTMLElement): { part: number; px: number } {
  // "0px", "0px 12px", or on its way "0px calc(40% + 6.4px)".
  const down = (styleOf(el)?.translate ?? '').split(' ').slice(1).join(' ')
  const part = Number(/(-?[\d.]+)%/.exec(down)?.[1] ?? 0) / 100
  const more = Number(/(-?[\d.]+)px/.exec(down)?.[1] ?? 0)
  return { part, px: part * el.offsetHeight + more }
}

/** The motion with which a sheet goes to its new height (ui/sheetHeight), by its `id`. */
export const HEIGHT = 'pb-height'
/** What stands at the bottom of a sheet while that goes on. */
export const FEET = '[data-slot$="dialog-footer"], [data-slot="sheet-footer"], [data-slot="action-menu-footer"]'

const cssNamed = (a: Animation) => (a as Partial<CSSAnimation>).animationName
const endless = (a: Animation) => a.effect?.getComputedTiming().endTime === Infinity
const targetOf = (a: Animation) => (a.effect as KeyframeEffect | null)?.target ?? null

const up = new WeakSet<Element>()
/**
 * A sheet comes up: what is in it from the start is there in the first frame, and does not fade in by itself on the way.
 * (A placeholder, which waits before it shows, and what comes later do.)
 */
export function comesUp(el: HTMLElement) {
  if (up.has(el) || !rises(el)) return
  up.add(el)
  for (const a of el.getAnimations?.({ subtree: true }) ?? [])
    if (cssNamed(a) && targetOf(a) !== el && !endless(a) && !a.effect?.getComputedTiming().delay) a.finish()
}

/**
 * Keeps a sheet under the window's edge until it was drawn there once, and lets it go from there. Its first layout and
 * its first picture take a phone 100 ms and more, and the motion goes most of its way in that time: begun with them, the
 * sheet stood still and was then nearly at its place. (Its ground does not wait: a press is answered at once.)
 */
export function holdsDown(el: HTMLElement): () => void {
  el.style.translate = '0 var(--sunk)'
  const go = () => el.style.removeProperty('translate')
  const off = whenDrawn(go)
  return () => {
    off()
    go()
  }
}

// ---- a copy that goes on for the eye (ui/exitGhost, the editing bar) ----
// Each of these looks at the element while it is in the page, and returns what makes the copy, in the page too, look so.

const everything = (el: Element) => [el, ...el.querySelectorAll('*')]

/**
 * What moves in it. A copy would begin every fade of its content again: here what had ended has ended, and what was on its
 * way goes on from there, the height of the sheet as well.
 */
export function movesOf(el: HTMLElement): (copy: HTMLElement) => void {
  const running = (el.getAnimations?.({ subtree: true }) ?? []).filter((a) => {
    const css = cssNamed(a)
    // Its own way in or out is the copy's own, and the finger's is lib/backing's.
    const target = targetOf(a)
    if (!target) return false
    if (target === el) return a.id === HEIGHT
    return css || (!(a as Partial<CSSTransition>).transitionProperty && a.playState === 'running')
  })
  const places = running.length ? everything(el) : []
  const was = running.map((a) => ({
    at: places.indexOf(targetOf(a)!),
    id: a.id,
    name: cssNamed(a),
    time: a.currentTime,
    frames: cssNamed(a) ? [] : (a.effect as KeyframeEffect).getKeyframes(),
    timing: a.effect?.getTiming(),
  }))
  // What ui/sheetHeight has put on them for as long as that lasts.
  const { boxShadow, overflow } = el.style
  const grounds = [...el.querySelectorAll<HTMLElement>(FEET)].map(
    (foot) => [foot.style.backgroundColor, foot.style.boxShadow] as const,
  )

  return (copy) => {
    const now = everything(copy)
    if (was.some(({ id }) => id === HEIGHT)) {
      Object.assign(copy.style, { boxShadow, overflow })
      copy.querySelectorAll<HTMLElement>(FEET).forEach((foot, i) => {
        const [backgroundColor, shadow] = grounds[i] ?? ['', '']
        Object.assign(foot.style, { backgroundColor, boxShadow: shadow })
      })
    }
    for (const { at, id, name, time, frames, timing } of was) {
      const on = now[at]
      if (name || !on) continue
      const a = on.animate(frames, timing)
      a.id = id
      a.currentTime = time
    }
    for (const a of copy.getAnimations?.({ subtree: true }) ?? []) {
      const name = cssNamed(a)
      const target = targetOf(a)
      if (!name || !target || target === copy) continue
      const before = was.find((w) => w.name === name && now[w.at] === target)
      if (before) a.currentTime = before.time
      else if (!endless(a)) a.finish()
    }
  }
}

/** What follows the keyboard (edges.css). */
export const KEPT_ROOM = [
  '--keyboard',
  '--view-h',
  '--view-top',
  '--view-under',
  '--window-under',
  '--view-room',
  '--view-middle',
]

/**
 * The room it is laid out in. Closing it lets go of the field that was written in, so the keyboard goes at the same time:
 * the copy keeps its size and its place, and goes down as it stood.
 */
export function roomOf(el: HTMLElement): (copy: HTMLElement) => void {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const kept = KEPT_ROOM.map((name) => [name, style.getPropertyValue(name)] as const)
  const keyboard = root.hasAttribute('data-keyboard')
  const height = rises(el) ? el.offsetHeight : 0
  return (copy) => {
    for (const [name, value] of kept) if (value) copy.style.setProperty(name, value)
    copy.toggleAttribute('data-over-keyboard', keyboard)
    if (height) Object.assign(copy.style, { height: `${height}px`, maxHeight: 'none' })
  }
}
