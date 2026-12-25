// How a row above the app (components/layout/TopRow) takes its room and gives it back: an announcement, and that there is
// no connection. The room is the stylesheet's, by an attribute of <html> (edges.css). What is read, and the line being
// written, stay where they are on the screen wherever the page can be scrolled along; else everything goes down with it.
// The row comes from over the window's edge (or from under the row above it) and goes back there, in one motion with what
// it moves: the whole page, or its bars where what is read stays.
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

// A wrapper that draws no box of its own cannot be moved: what is in it is. What is fixed to the window stays.
export function below(from: Iterable<Element> = document.querySelectorAll(BELOW)): Element[] {
  return [...from].flatMap((el) => {
    const { display, position } = getComputedStyle(el)
    if (display === 'contents') return below(el.children)
    return position === 'fixed' ? [] : [el]
  })
}
// The bars that stand still as the page scrolls: they move also where what is read does not.
const BARS = '.bar-strip, [data-slot="reader"] > header, [data-slot="sidebar-container"] > *'
const moved = (held: boolean) => below(held ? document.querySelectorAll(BARS) : undefined)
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

function shift(el: Element, by: number, entering: boolean): Animation {
  const away = `translateY(${-by}px)`
  return el.animate([{ transform: entering ? away : 'none' }, { transform: entering ? 'none' : away }], {
    duration: MS.page,
    easing: EASE.page,
    fill: entering ? 'none' : 'forwards',
  })
}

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
  for (const el of moved(false)) flow(el, { transform: `translateY(${-by}px)` }, how)
  if (other && now.at !== was.at) flow(other, { transform: `translateY(${was.at - now.at}px)` }, how)
}

// Draws a row while it is wanted and while it leaves. `atOnce`: with no motion (a keyboard that comes up moves
// everything anyway).
export function useTopRow(attr: RowAttr, el: RefObject<HTMLElement | null>, want: boolean, atOnce: boolean): boolean {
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
    const move = (x: Element, by: number) => void moving.current.push(shift(x, by, want))
    if (want) {
      stop()
      const other = otherRow(bar)
      const top = pageTop()
      const stood = other ? middleOf(other) : 0
      const held = toHold(true, bar)
      change(attr, true, held, () => toggle(true))
      if (!bar || !motionOk()) return
      bar.getAnimations().forEach((a) => a.cancel())
      move(bar, bar.offsetHeight)
      const by = pageTop() - top || bar.offsetHeight || 48
      moved(held !== null).forEach((x) => move(x, by))
      const lower = other ? middleOf(other) - stood : 0
      if (other && lower) move(other, lower)
      return
    }
    const gone = () => {
      if (taken.current) return
      // (Before anything is measured.)
      stop()
      change(attr, false, toHold(false, bar), () => toggle(false))
      setDrawn(false)
    }
    if (!bar || !motionOk() || atOnce) return gone()
    move(bar, bar.offsetHeight)
    // How far everything will go: the room is given back for the moment of a look.
    const other = otherRow(bar)
    const look = () => ({ top: pageTop(), at: other ? middleOf(other) : 0 })
    const now = look()
    root().removeAttribute(attr)
    const then = look()
    root().setAttribute(attr, '')
    moved(toHold(false, bar) !== null).forEach((x) => move(x, now.top - then.top || bar.offsetHeight))
    if (other && now.at !== then.at) move(other, now.at - then.at)
    const id = window.setTimeout(gone, MS.page)
    return () => window.clearTimeout(id)
  }, [attr, el, want, drawn, atOnce])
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
