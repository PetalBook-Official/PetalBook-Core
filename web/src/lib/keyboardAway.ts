// The keyboard of a touch screen goes away as in the system's own apps, for every field, from this one place: a tap on
// an empty place puts it away and does nothing else, and so does dragging the page or a list. What can be pressed acts
// with the first tap, as ever. (docs/design/editor-and-frontend.md §8.6.)
//
// Only touches are listened to, and only while a field has the focus and the keyboard covers a part of the page: with a
// mouse, or a keyboard of the device's own, nothing changes. The field only loses the focus, which is what the system's
// Done does: what is being composed is taken as it stands, and nothing is sent. Safari takes the focus away by a tap of
// its own accord, a web view not always; the tap is kept from the browser here, so it is done once. Back on Android puts
// the keyboard away and leaves the focus: there is no keyboard then, and a tap is an ordinary one.
//
// In the text of a page (and its source) scrolling keeps the keyboard: there one scrolls to read what one writes about.
import { keyboardOverField, typing } from '@/hooks/use-keyboard-open'

// Further than this a finger drags; longer than this it holds (to select, or to move something).
const DRAG = 10
const HOLD_MS = 500

const root = () => document.documentElement

export const TYPING_ATTR = 'data-typing'
const keyboardUp = () => typing() && (root().hasAttribute('data-keyboard') || keyboardOverField())

// What is pressed: by what it is, or by the pointer it shows.
const PRESSED = [
  'a, button, input, select, textarea, label, summary, audio, video, iframe, [contenteditable], [data-pressable]',
  ...['button', 'link', 'option', 'checkbox', 'radio', 'switch', 'tab', 'treeitem', 'slider', 'separator'].map(
    (role) => `[role="${role}"]`,
  ),
  '[role^="menuitem"]',
].join(', ')
const pressable = (el: Element) => !!el.closest(PRESSED) || getComputedStyle(el).cursor === 'pointer'

const EDITOR = '[contenteditable="true"]'
// The editor's own bars and lists keep the focus in the text, between their buttons too.
const EDITOR_TOOLS =
  '[data-editor-bar], [data-editor-toolbar], [data-keyboard-list], [data-keyboard-scrim], [role="toolbar"], [role="listbox"], [role="menu"]'
// What is dragged itself.
const HANDLE = 'input[type="range"], [role="slider"], [role="separator"], [draggable="true"]'
const LAYER = '[data-layer], [role="dialog"], [data-slot="popover-content"]'

interface Press {
  field: HTMLElement
  target: Element
  x: number
  y: number
  at: number
  inField: boolean
  empty: boolean
  dragged: boolean
}
let press: Press | null = null
// A list of suggestions that took the focus from its field as it was scrolled.
let parked: HTMLElement | null = null

// Puts the keyboard away.
export function hideKeyboard() {
  const field = document.activeElement
  if (!(field instanceof HTMLElement)) return
  field.blur()
  // Safari goes on showing the cursor in a text without the focus.
  if (field.matches(EDITOR)) window.getSelection()?.removeAllRanges()
}

// Suggestions close when their field loses the focus to nothing, also those that are being read: the list takes it.
function hideFor({ field, target }: Press) {
  const list = document.getElementById(field.getAttribute('aria-controls') ?? '')
  if (!list?.contains(target)) return hideKeyboard()
  if (!list.hasAttribute('tabindex')) list.tabIndex = -1
  list.style.outline = 'none'
  list.focus({ preventScroll: true })
  parked = list
}

function onStart(e: TouchEvent) {
  press = null
  const field = document.activeElement
  const target = e.target
  const touch = e.touches[0]
  if (e.touches.length !== 1 || !touch || !(target instanceof Element) || !(field instanceof HTMLElement)) return
  if (!keyboardUp()) {
    // The suggestions that were being read close, and the tap is an ordinary one.
    if (field === parked && !parked.contains(target) && !pressable(target)) parked.blur()
    return
  }
  const empty = !pressable(target) && !(field.closest(EDITOR) && target.closest(EDITOR_TOOLS))
  press = {
    field,
    target,
    x: touch.clientX,
    y: touch.clientY,
    at: performance.now(),
    inField: field.contains(target),
    empty,
    dragged: false,
  }
  // A popover or a dialog closes when a finger drags beside it. This one is for the keyboard.
  const layer = field.closest(LAYER)
  if (empty && layer && !layer.contains(target)) e.stopPropagation()
}

function onMove(e: TouchEvent) {
  const p = press
  const touch = e.touches[0]
  if (!p || p.dragged || !touch) return
  if (e.touches.length > 1) return void (press = null)
  const dx = Math.abs(touch.clientX - p.x)
  const dy = Math.abs(touch.clientY - p.y)
  if (Math.hypot(dx, dy) <= DRAG) return
  p.dragged = true
  // To the side, after a hold, on what is dragged itself, or in the page's text: not for the keyboard.
  if (dx > dy || performance.now() - p.at > HOLD_MS || p.target.closest(HANDLE) || p.field.closest(EDITOR)) press = null
  // A finger that begins in the field may scroll the field itself, or move its cursor: what scrolls tells (onScroll).
  else if (!p.inField) {
    press = null
    if (document.activeElement === p.field) hideFor(p)
  }
}

function onScroll(e: Event) {
  const p = press
  if (!p?.dragged || e.target === p.field || !(e.target as Node).contains(p.field)) return
  press = null
  if (document.activeElement === p.field) hideKeyboard()
}

function onEnd(e: TouchEvent) {
  const p = press
  press = null
  if (!p || p.dragged || !p.empty || !e.cancelable || performance.now() - p.at > HOLD_MS) return
  if (document.activeElement !== p.field) return
  // No click comes of it: nothing is pressed, and what lies over the page stays open.
  e.preventDefault()
  hideKeyboard()
}

const onCancel = () => void (press = null)

// Says to the stylesheet that a field is typed in with the keyboard up (components/ui/multi-line).
const mark = () => root().toggleAttribute(TYPING_ATTR, keyboardUp())
// The focus moves from field to field through nothing.
const markLater = () => void setTimeout(mark)

// Before the first render, after installWindowEdges. Returns how to take it down again.
export function installKeyboardAway(): () => void {
  const vv = window.visualViewport
  const passive = { capture: true, passive: true }
  const active = { capture: true, passive: false }
  window.addEventListener('touchstart', onStart, passive)
  window.addEventListener('touchmove', onMove, passive)
  window.addEventListener('touchend', onEnd, active)
  window.addEventListener('touchcancel', onCancel, passive)
  window.addEventListener('scroll', onScroll, passive)
  document.addEventListener('focusin', markLater)
  document.addEventListener('focusout', markLater)
  vv?.addEventListener('resize', mark)
  const edges = new MutationObserver(mark)
  edges.observe(root(), { attributes: true, attributeFilter: ['data-keyboard'] })
  mark()
  // (Seen once without the keyboard, the height tells of it later.)
  keyboardOverField()
  return () => {
    window.removeEventListener('touchstart', onStart, true)
    window.removeEventListener('touchmove', onMove, true)
    window.removeEventListener('touchend', onEnd, true)
    window.removeEventListener('touchcancel', onCancel, true)
    window.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('focusin', markLater)
    document.removeEventListener('focusout', markLater)
    vv?.removeEventListener('resize', mark)
    edges.disconnect()
    root().removeAttribute(TYPING_ATTR)
    press = parked = null
  }
}
