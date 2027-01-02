// The title bar of a window that has none of its own (docs/design/apps.md §7.5): the system draws its controls over the
// page's top row. This module says so to the stylesheet (titlebar.css) in attributes of <html>, tells the shell which
// colors to draw the controls in, and lets the menu be opened with Alt. In a browser it does nothing at all.
//
// Where the controls are comes from the free area alone (env() in the stylesheet, navigator.windowControlsOverlay
// here), never from the name of the system.
//
// A tablet's window may have buttons of the system in the page's first row too, and its shell says where (`insets`,
// apps.md §7.8). The rows then clear them by the same variables (--tb-l, --tb-r) and the same state as here; the rest of
// a title bar (dragging, colors, Back and Forward) is not there.
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { motionOk } from './motion'
import { has, onAppFocus, setTitleBar, type WindowControls } from './shell'
import { rowHeight, shiftRows, whileDrawn } from './titleBarShift'

// While the window changes its size the area is told piece by piece: macOS says its buttons stand where they usually do,
// and where they really are a moment later, at every step; elsewhere the area comes before the page's new width. What
// the controls take does not change by that, so it is held, and another room counts once it has stayed this long, by
// the pictures that were drawn: around full screen macOS holds the page for half a second between the two.
const SETTLE_MS = 120

// The button that opens the menu, wherever it stands (components/layout/AppMenuButton).
export const MENU_ATTR = 'data-titlebar-menu'

// A press of Alt alone that is shorter than this opens the menu: held longer it is a modifier (Alt+drag on Linux).
const ALT_TAP_MS = 500

interface TitleBarState {
  // The window has no title bar of its own.
  on: boolean
  // Whether there are controls at the left, and at the right: also where `on` is false (setShellControls).
  start: boolean
  end: boolean
  // Whether a banner stands above the app, which then holds the window's top.
  banner: boolean
}

interface Overlay extends EventTarget {
  visible: boolean
  getTitlebarAreaRect(): { x: number; width: number }
}

const off: TitleBarState = { on: false, start: false, end: false, banner: false }
let state = off
const listeners = new Set<() => void>()
const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}

const root = () => document.documentElement
const mark = (name: string, value: boolean) => root().toggleAttribute(name, value)

function change(next: Partial<TitleBarState>) {
  const merged = { ...state, ...next }
  if ((Object.keys(merged) as (keyof TitleBarState)[]).every((k) => merged[k] === state[k])) return
  state = merged
  listeners.forEach((l) => l())
}

export const titleBarState = () => state

export const useTitleBar = () => useSyncExternalStore(subscribe, titleBarState)

// Free between the system's buttons and the first thing of the row, beyond the room the shell says.
const CONTROLS_GAP = 8

// The system's buttons in the page's first row, by a shell's `insets` (null: none). Where the window has no title bar of
// its own, the free area alone says where they are.
export function setShellControls(controls: WindowControls | null) {
  if (state.on) return
  const { style } = root()
  const say = (name: string, side = 0) => {
    if (side > 0) style.setProperty(name, `${side + CONTROLS_GAP}px`)
    else style.removeProperty(name)
  }
  say('--tb-l', controls?.left)
  say('--tb-r', controls?.right)
  mark('data-window-controls', controls !== null)
  change({ start: !!controls?.left, end: !!controls?.right })
}

// The rows at the window's top that a page brings (its top bar, the print bar, the bar's loading shape). With none,
// the page is "bare" and the stylesheet keeps the row's height free above it.
let rows = 0

function markBare() {
  // Later, so that one page giving way to the next does not flash.
  queueMicrotask(() => state.on && mark('data-titlebar-bare', rows === 0))
}

export function addTitleRow(): () => void {
  rows++
  markBare()
  return () => {
    rows--
    markBare()
  }
}

// What a page's top row carries: its mark for the stylesheet (drag, and room for the controls). Nothing in a browser.
export function useTitleRow(active = true): { 'data-titlebar-row'?: '' } {
  const { on } = useTitleBar()
  const row = on && active
  useLayoutEffect(() => (row ? addTitleRow() : undefined), [row])
  return row ? { 'data-titlebar-row': '' } : {}
}

// What is behind the controls in place of the page's ground: a banner above the app, or else a row of the page that has
// a color of its own.
const banners: HTMLElement[] = []
const grounds: HTMLElement[] = []
let send = () => {}

function add(list: HTMLElement[], el: HTMLElement): () => void {
  const told = () => {
    if (state.on) mark('data-titlebar-covered', banners.length > 0)
    change({ banner: banners.length > 0 })
    send()
  }
  list.push(el)
  told()
  return () => {
    list.splice(list.indexOf(el), 1)
    told()
  }
}

// The notice at the top of the window, which is then its top row (components/layout/Notice).
export const addTitleBanner = (el: HTMLElement) => add(banners, el)
// The notice has another color.
export const paintTitleBar = () => send()
export const addTitleGround = (el: HTMLElement) => add(grounds, el)

// For a row that has a color of its own and is part of the page (it scrolls or sticks with it).
export function useColoredTitleRow(active = true) {
  const row = useTitleRow(active)
  const [el, ref] = useState<HTMLElement | null>(null)
  const on = row['data-titlebar-row'] === ''
  useLayoutEffect(() => (on && el ? addTitleGround(el) : undefined), [on, el])
  return on ? { ref, ...row } : {}
}

// Any CSS color as '#rrggbb', which is what the shell takes; null where there is no canvas to paint it on.
function hex(color: string, ctx: CanvasRenderingContext2D): string {
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

// Sets the title bar up, before the first render. Returns how to take it down again.
export function installTitleBar(): () => void {
  const undo: (() => void)[] = []
  if (has('menu.popup')) undo.push(installAltKey())
  if (has('titlebar.set')) undo.push(installBar())
  return () => undo.forEach((u) => u())
}

function installBar(): () => void {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const overlay = (navigator as { windowControlsOverlay?: Overlay }).windowControlsOverlay
  const undo: (() => void)[] = []
  let last = ''
  let inactive = false

  const paint = () => {
    if (!ctx) return
    const banner = banners.at(-1) ?? grounds.at(-1)
    const page = getComputedStyle(root())
    const style = banner ? getComputedStyle(banner) : null
    const color = style ? style.backgroundColor : page.getPropertyValue('--background').trim()
    const symbol = style ? style.color : page.getPropertyValue(inactive ? '--muted-foreground' : '--foreground').trim()
    if (!color || !symbol) return
    const bar = { height: rowHeight(), color: hex(color, ctx), symbolColor: hex(symbol, ctx) }
    // For what the page draws beside a colored row (its scrollbar's column, titlebar.css); there is no
    // line under such a row.
    for (const name of ['--titlebar-ground', '--titlebar-line'])
      if (banner) root().style.setProperty(name, bar.color)
      else root().style.removeProperty(name)
    // The zoom is part of what was sent: the shell sizes its strip by it.
    const key = `${JSON.stringify(bar)} ${window.devicePixelRatio}`
    if (key === last) return
    last = key
    void setTitleBar(bar)
  }

  // Nothing moves before the page has been seen: two frames after it is set up.
  let seen = false
  let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => (seen = true))))
  undo.push(() => cancelAnimationFrame(frame))
  // What the controls at the left took when they were last there.
  let took = 0
  // What the rows go by: whether there are controls at all, what they take at each side, and the zoom that is in.
  interface Room {
    any: boolean
    left: number
    right: number
    zoom: number
  }
  let held: Room | null = null
  // The last room with controls at the left: what the area says as they come back is wrong for a moment too.
  let before: Room | null = null
  // A change that counted at once, and may have been told wrong: what follows it counts at once too, until it is quiet.
  let open = false
  let wait = () => {}
  undo.push(() => wait())
  const quiet = (then: () => void) => void (wait = whileDrawn(SETTLE_MS, then))
  const close = () => void (open = false)

  const measure = (settled = false) => {
    wait()
    const rect = overlay?.visible ? overlay.getTitlebarAreaRect() : null
    const any = !!rect && rect.width > 0
    let left = any ? Math.max(0, rect.x) : 0
    const beyond = any ? window.innerWidth - rect.x - rect.width : 0
    let right = beyond >= 0.5 ? beyond : 0
    const zoom = window.devicePixelRatio
    if (held && seen && !settled) {
      if (held.any === any && held.left === left && held.right === right && held.zoom === zoom) {
        if (open) quiet(close)
        return
      }
      // Controls that come or go at the left, an area that does, as in full screen, and another zoom count at once.
      if (!open && held.any === any && held.left > 0 === left > 0 && held.zoom === zoom) {
        quiet(() => measure(true))
        return
      }
    }
    if (held && held.left === 0 && left > 0 && !settled && before?.zoom === zoom) {
      if (before.left !== left || before.right !== right) quiet(() => measure(true))
      ;({ left, right } = before)
      open = false
    } else if (held && seen && !settled) {
      open = true
      quiet(close)
    }
    held = { any, left, right, zoom }
    if (left > 0) before = held
    const start = left > 0
    const end = right > 0
    const apply = () => {
      root().style.setProperty('--held-l', `${left}px`)
      root().style.setProperty('--held-r', `${right}px`)
      mark('data-titlebar-start', start)
      mark('data-titlebar-end', end)
      change({ start, end })
    }
    // Full screen takes the controls at the left away and brings them back: the rows move to their places.
    if (seen && start !== state.start && motionOk() && document.visibilityState !== 'hidden') shiftRows(apply, took)
    else apply()
    if (start) took = left
  }

  const focus = (focused: boolean) => {
    inactive = !focused
    mark('data-window-inactive', inactive)
    paint()
  }

  mark('data-titlebar', true)
  change({ on: true })
  send = paint
  measure()
  markBare()

  const geometry = () => {
    measure()
    paint()
  }
  overlay?.addEventListener('geometrychange', geometry)
  // On Windows geometrychange may come before the page has its new width, which the measuring compares with.
  window.addEventListener('resize', geometry)
  // A mouse that is plugged in, or taken away, changes the height of the row.
  const mouse = window.matchMedia?.('(pointer: fine)')
  mouse?.addEventListener?.('change', paint)
  const watch = new MutationObserver(paint)
  watch.observe(root(), {
    attributes: true,
    attributeFilter: ['class', 'data-palette', 'data-notice'],
  })

  const unfocus = onAppFocus(focus)
  const gained = () => focus(true)
  const lost = () => focus(false)
  if (!unfocus) {
    window.addEventListener('focus', gained)
    window.addEventListener('blur', lost)
  }
  paint()

  return () => {
    undo.forEach((u) => u())
    overlay?.removeEventListener('geometrychange', geometry)
    window.removeEventListener('resize', geometry)
    mouse?.removeEventListener?.('change', paint)
    watch.disconnect()
    unfocus?.()
    window.removeEventListener('focus', gained)
    window.removeEventListener('blur', lost)
    send = () => {}
    for (const name of ['--titlebar-ground', '--titlebar-line', '--held-l', '--held-r'])
      root().style.removeProperty(name)
    for (const name of ['', '-start', '-end', '-bare', '-covered']) mark(`data-titlebar${name}`, false)
    mark('data-window-inactive', false)
    state = off
    rows = 0
    banners.length = 0
    grounds.length = 0
  }
}

// Alt, pressed and let go with nothing else in between, opens the menu, as it does a menu bar.
function installAltKey(): () => void {
  let since: number | null = null
  const cancel = () => (since = null)
  const down = (e: KeyboardEvent) => {
    const alone = e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.isComposing
    since = alone ? (e.repeat ? since : e.timeStamp) : null
  }
  const up = (e: KeyboardEvent) => {
    const tap = e.key === 'Alt' && since !== null && e.timeStamp - since < ALT_TAP_MS
    since = null
    if (!tap || e.isComposing) return
    e.preventDefault()
    document.querySelector<HTMLElement>(`[${MENU_ATTR}]`)?.click()
  }
  const events = ['pointerdown', 'wheel', 'blur', 'compositionstart'] as const
  window.addEventListener('keydown', down, true)
  window.addEventListener('keyup', up, true)
  events.forEach((name) => window.addEventListener(name, cancel, true))
  return () => {
    window.removeEventListener('keydown', down, true)
    window.removeEventListener('keyup', up, true)
    events.forEach((name) => window.removeEventListener(name, cancel, true))
  }
}
