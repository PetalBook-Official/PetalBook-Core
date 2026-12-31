// How a row above the app (components/layout/TopRow) takes its room and gives it back: an announcement, and that there is
// no connection. The room is the stylesheet's, by an attribute of <html> (edges.css). What is read, and the line being
// written, stay where they are on the screen wherever the page can be scrolled along; else everything goes down with it.
// The row comes from over the window's edge (or from under the row above it) and goes back there, in one motion with what
// it moves: each part of the page from where it stood to where it belongs.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { scrollerOf, viewOf } from '@/lib/keepPlace'
import { EASE, flow, MS, motionOk } from '@/lib/motion'
import { addTitleBanner } from '@/lib/titleBar'
import { typedIn } from '@/lib/typedIn'

export type RowAttr = 'data-announcing' | 'data-offline'
// More than any row takes on a phone or a desktop with one line in it.
const ROW_MOST = 56
// Kept between the line being written and what covers the top of the page.
const LINE_ROOM = 8

const root = () => document.documentElement

// What stands in the flow under the row, and so moves when the row comes or goes. What is fixed to the bottom does not.
const BELOW =
  '[data-slot="sidebar-inset"] > *, [data-slot="sidebar-container"] > *, [data-slot="reader"] > *, ' +
  '[data-slot="auth-shell"], [data-slot="view-as-ended"], [data-slot="tenant-verify"]'

// A wrapper that draws no box of its own cannot be moved: what is in it is. So too what begins at the window's top with the
// page's bar in it (the editor's shell), which stands still while what is under the bar goes down, and a box that scrolls,
// whose text may be held in its place. What is fixed to the window stays.
const BAR = '.bar-strip'
export function below(from: Iterable<Element> = document.querySelectorAll(BELOW)): Element[] {
  return [...from].flatMap((el) => {
    const { display, position, overflowY } = getComputedStyle(el)
    if (position === 'fixed') return []
    const open = display === 'contents' || overflowY === 'auto' || overflowY === 'scroll'
    return open || (!el.matches(BAR) && el.querySelector(BAR)) ? below(el.children) : [el]
  })
}
// The bars that stand still as the page scrolls: they move also where what is read does not.
const BARS = '.bar-strip, [data-slot="reader"] > header, [data-slot="sidebar-container"] > *'
// A row that stands under this one, or takes its place: it moves too, by a way of its own.
const otherRow = (bar: HTMLElement | null) =>
  [...document.querySelectorAll<HTMLElement>('[data-top-row]')].find((el) => el !== bar)
const middleOf = (el: Element) => {
  const { top, bottom } = (el.querySelector('[data-top-row-text]') ?? el).getBoundingClientRect()
  return (top + bottom) / 2
}

// Where the page begins, in px: the end of its bar, or of the room for one. (A bar that floats stands a little lower at the
// top of the window than under a row, so the row's own height would not do.)
function pageTop(): number {
  for (const bar of document.querySelectorAll('.bar-strip, [data-slot="reader"] > header')) {
    const { height, bottom } = bar.getBoundingClientRect()
    if (height > 0) return bottom
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:var(--topbar-h)'
  document.body.appendChild(probe)
  const { height } = probe.getBoundingClientRect()
  probe.remove()
  return height
}

// The line being written, and what it stands in.
function lineNow(): { el: Element; top: number } | null {
  const on = document.activeElement
  if (!typedIn(on)) return null
  const { focusNode: node, focusOffset: at } = document.getSelection() ?? {}
  if (!on.isContentEditable || !node || !on.contains(node)) return { el: on, top: on.getBoundingClientRect().top }
  const el = node instanceof Element ? node : node.parentElement!
  const range = document.createRange()
  range.setStart(node, at ?? 0)
  const rect = range.getClientRects?.()[0] ?? el.getBoundingClientRect()
  return { el, top: rect.top }
}

// What scrolls the page there: the window (null), or a box that is most of it (a page in a phone app, a source's pane).
function pageScroller(el: Element): HTMLElement | null {
  const box = scrollerOf(el)
  return box && box.clientHeight > root().clientHeight / 2 ? box : null
}
const scrolledBy = (box: HTMLElement | null) => (box ? box.scrollTop : window.scrollY)

// Whether the line being written can be held where it is as `room` is taken from the top of the page, or given back.
function lineHolds({ el, top }: { el: Element; top: number }, take: boolean, room: number): boolean {
  const box = pageScroller(el)
  return take ? top - room >= viewOf(box).top + LINE_ROOM : scrolledBy(box) >= room
}
// Whether the row can come or go now without moving a line under somebody's hands.
export function lineStays(take: boolean, bar?: HTMLElement | null): boolean {
  const line = lineNow()
  return !line || lineHolds(line, take, bar?.offsetHeight || ROW_MOST)
}

interface Held {
  el: Element
  box: HTMLElement | null
}
// What is to stay in its place on the screen; null: the page stands at its top, and goes along.
function toHold(take: boolean, bar: HTMLElement | null): Held | null {
  const line = lineNow()
  const el = line?.el ?? document.elementFromPoint?.(root().clientWidth / 2, root().clientHeight / 2)
  if (!el) return null
  const box = pageScroller(el)
  const holds = line ? lineHolds(line, take, bar?.offsetHeight || ROW_MOST) : scrolledBy(box) > 0
  return holds ? { el, box } : null
}

// Changes the room, with what is held scrolled along.
let longerFor: RowAttr | null = null
function shorten(attr: RowAttr) {
  if (longerFor !== attr) return
  longerFor = null
  document.body.style.removeProperty('min-height')
}
function change(attr: RowAttr, take: boolean, held: Held | null, toggle: () => void) {
  const before = held?.el.getBoundingClientRect().top ?? 0
  toggle()
  if (held) {
    const { el, box } = held
    const by = el.getBoundingClientRect().top - before
    if (by && box) box.scrollTop += by
    else if (by) {
      // A short page has nowhere to be scrolled to: it is given the room, until the row goes.
      const to = window.scrollY + by
      const { clientHeight, scrollHeight } = root()
      if (take && to > scrollHeight - clientHeight) {
        document.body.style.minHeight = `${Math.ceil(clientHeight + to)}px`
        longerFor = attr
      }
      window.scrollBy(0, by)
    }
  }
  if (!take) shorten(attr)
}

// What moves within those by a way of its own: a row that is lower or begins further in without the row above it, a foot
// that stays at the bottom.
const PARTS =
  '.bar-strip > *, [data-slot="sidebar-head"] > *, [data-slot="sidebar-container"] :is(' +
  '[data-slot="sidebar-header"], [data-slot="sidebar-head"], [data-slot="sidebar-content"], [data-slot="sidebar-footer"])'

interface At {
  x: number
  y: number
}
// Where each stands. (A bar's lower edge: its box begins at the window's top with a row above it and without.)
function places(): Map<Element, At> {
  const out = new Map<Element, At>()
  for (const el of new Set([
    ...below(),
    ...below(document.querySelectorAll(BARS)),
    ...document.querySelectorAll(PARTS),
  ])) {
    const { left, top, bottom, width } = el.getBoundingClientRect()
    if (width > 0) out.set(el, { x: left, y: el.matches('.bar-strip, [data-slot="reader"] > header') ? bottom : top })
  }
  return out
}
// How far each has to go from where it stood, less what it is carried by something it stands in.
function ways(from: Map<Element, At>, to: Map<Element, At>): [Element, At][] {
  const whole = new Map<Element, At>()
  for (const [el, now] of to) {
    const was = from.get(el)
    if (was) whole.set(el, { x: was.x - now.x, y: was.y - now.y })
  }
  const own: [Element, At][] = []
  for (const [el, { x, y }] of whole) {
    let up = el.parentElement
    while (up && !whole.has(up)) up = up.parentElement
    const by = up ? whole.get(up)! : { x: 0, y: 0 }
    const way = { x: x - by.x, y: y - by.y }
    if (Math.abs(way.x) >= 0.5 || Math.abs(way.y) >= 0.5) own.push([el, way])
  }
  return own
}

const HOW: KeyframeAnimationOptions = { duration: MS.page, easing: EASE.page }
const FREE = ['top', 'height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'] as const

// The row that stands gets another height (`change`: a longer announcement takes the place of a short one): its lower edge
// and what is under it go there together.
export function reheight(bar: HTMLElement, change: () => void) {
  const still = !motionOk() || (bar.getAnimations?.() ?? []).some((a) => a.playState === 'running')
  if (still) return change()
  const other = otherRow(bar)
  const look = () => ({ height: bar.offsetHeight, top: pageTop(), at: other ? middleOf(other) : 0 })
  const was = look()
  change()
  const now = look()
  const by = now.top - was.top
  if (Math.abs(by) < 0.5) return
  const how = { ms: MS.base, ease: EASE.move }
  flow(bar, [{ height: `${was.height}px` }, { height: `${now.height}px` }], how)
  for (const el of below()) flow(el, { transform: `translateY(${-by}px)` }, how)
  if (other && now.at !== was.at) flow(other, { transform: `translateY(${was.at - now.at}px)` }, how)
}

// Draws a row while it is wanted and while it leaves. `atOnce`: with no motion (a keyboard that comes up moves
// everything anyway). `placed`: neither has it, as what it says came or went with the page that is drawn in this step.
export function useTopRow(
  attr: RowAttr,
  el: RefObject<HTMLElement | null>,
  want: boolean,
  atOnce: boolean,
  placed = false,
): boolean {
  const [drawn, setDrawn] = useState(false)
  if (want && !drawn) setDrawn(true)
  const taken = useRef(false)
  // What this row has moving now.
  const moving = useRef<Animation[]>([])
  const offTitle = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    if (want === taken.current || (want && !el.current)) return
    taken.current = want
    const bar = el.current
    const toggle = (on: boolean) => {
      root().toggleAttribute(attr, on)
      // In a window with no title bar of its own the row is that: in the same step, or the page would move after it was held.
      offTitle.current?.()
      offTitle.current = on && bar ? addTitleBanner(bar, attr === 'data-offline') : undefined
    }
    const stop = () => {
      moving.current.forEach((a) => a.cancel())
      moving.current = []
    }
    const other = otherRow(bar)
    const gone = () => {
      if (!taken.current) setDrawn(false)
    }
    // Both ways the page is laid out at once as it will be, and goes there from where it stood: nothing is left to be done
    // when the motion ends, which would be seen as a jerk.
    stop()
    const moves = !!bar && motionOk() && !placed && (want || !atOnce)
    const from = moves ? places() : null
    const stood = other ? middleOf(other) : 0
    const held = toHold(want, bar)
    // The row that goes keeps its shape, which was the page's to say.
    if (bar && !want) {
      const now = getComputedStyle(bar)
      const kept = FREE.map((name) => [name, now.getPropertyValue(name)] as const)
      for (const [name, value] of kept) bar.style.setProperty(name, value)
    } else if (bar) for (const name of FREE) bar.style.removeProperty(name)
    change(attr, want, held, () => {
      toggle(want)
      // The row of the connection stands under this one, or is alone from now on (it says so itself a moment later).
      const under = want || root().matches('[data-view-as], [data-scoped]')
      if (other && attr === 'data-announcing') other.dataset.topRow = under ? 'under' : ''
    })
    if (!bar || !from) return want ? undefined : gone()
    const away = { transform: `translateY(${-(bar.offsetHeight || ROW_MOST)}px)` }
    const here = { transform: 'none' }
    moving.current.push(bar.animate(want ? [away, here] : [here, away], { ...HOW, fill: want ? 'none' : 'forwards' }))
    for (const [x, by] of ways(from, places()))
      moving.current.push(x.animate([{ transform: `translate(${by.x}px, ${by.y}px)` }, here], HOW))
    const lower = other ? stood - middleOf(other) : 0
    if (other && lower) moving.current.push(other.animate([{ transform: `translateY(${lower}px)` }, here], HOW))
    if (want) return
    const id = window.setTimeout(gone, MS.page)
    return () => window.clearTimeout(id)
  }, [attr, el, want, drawn, atOnce, placed])
  useLayoutEffect(
    () => () => {
      root().removeAttribute(attr)
      shorten(attr)
      offTitle.current?.()
      offTitle.current = undefined
      taken.current = false
    },
    [attr],
  )
  return drawn
}
