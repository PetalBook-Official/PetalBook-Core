// What lies over the page (a sheet, a dialog, the search) makes room for the keyboard itself (edges.css, lib/windowEdges).
// WebKit does not know that. For every field that takes the focus it moves the whole view so that the field stands in the
// middle of what the keyboard leaves, from where the field was before the sheet went up, and on a phone also where the
// field is in view already. The page behind goes up with it, by the height of the keyboard. (docs/design/apps.md §7.8.)
//
// It moves nothing for a focus with `preventScroll`. A finger's own focus is without, and the last focus before WebKit acts
// on it counts, so what is tapped is given the focus once more, which changes nothing else:
// - at the click, when WebKit's own focus is over, and as a field gets the focus from a script;
// - from one field to another with the keyboard up only the first focus counts: there it is given before WebKit's own, at
//   the press. WebKit goes on and puts the cursor where the finger is.
//
// What is left (a script or Safari's arrows from one field to the next, a keyboard that gets higher) is put back. In an app
// on a phone the shell holds its scroll view meanwhile, where the page behind is at its top.
//
// That is for fields inside a layer. A field of the page itself gets the focus in the same way where the page brings it into
// view (lib/fieldInView); nothing is put back or held for it, and every other one is left to the system.
import { showsItself } from './fieldInView'
import { askStill } from './pageStill'
import { inPhoneApp } from './shell'
import { typedIn } from './typedIn'

// How long after a focus, or a change of the keyboard, WebKit may still move the view.
const MOVES_MS = 1000

const FIELD = 'input, textarea, [contenteditable="true"], [contenteditable=""]'
const inLayer = (el: Element | null): el is HTMLElement => typedIn(el) && el.closest('[data-layer]') !== null
const fieldAt = (target: EventTarget | null) => {
  const field = target instanceof Element ? target.closest(FIELD) : null
  return inLayer(field) || showsItself(field) ? field : null
}
const keyboard = () => document.documentElement.hasAttribute('data-keyboard')

// Where the page behind is, and until when it is put back there.
let rest: { x: number; y: number } | null = null
let until = -Infinity
let width = 0
let byFinger = false

function remember() {
  // With the keyboard up the page may have moved already: what was noted before that counts.
  if (!rest || !keyboard()) {
    // (A view that was pushed up for a field of the page itself is left as it is.)
    const pushed = (window.visualViewport?.offsetTop ?? 0) > 1
    rest = pushed ? null : { x: window.scrollX, y: window.scrollY }
    width = window.innerWidth
  }
  until = performance.now() + MOVES_MS
}

function putBack() {
  const vv = window.visualViewport
  if (!vv || !rest || !keyboard() || performance.now() > until || vv.scale > 1.01) return
  if (!inLayer(document.activeElement)) return
  // Turned: the page behind is another one.
  if (window.innerWidth !== width) return void (rest = null)
  if (vv.offsetTop > 1 || Math.abs(window.scrollY - rest.y) > 1)
    window.scrollTo({ left: rest.x, top: rest.y, behavior: 'instant' })
}

const still = () => {
  const over = inLayer(document.activeElement)
  // (The shell holds it at 0 and nowhere else.)
  askStill('layer', over && inPhoneApp() && window.scrollY === 0)
  if (!over) rest = null
}

function onFocus(e: FocusEvent) {
  const field = fieldAt(e.target)
  if (field && field === document.activeElement) {
    if (inLayer(field)) remember()
    // (No event comes of it: it has the focus.)
    field.focus({ preventScroll: true })
  }
  still()
}
// The focus moves from field to field through nothing.
const onLeft = () => void setTimeout(still)

const onPointer = (e: PointerEvent) => void (byFinger = e.pointerType !== 'mouse')
function onPress(e: MouseEvent) {
  // (On the page also under a keyboard on the desk, whose row of keys counts as one.)
  const field = fieldAt(e.target)
  const up = (byFinger && keyboard()) || (typedIn() && showsItself(field))
  // (A text with its own editor takes the focus in its own way.)
  if (!up || !field || field === document.activeElement || field.hasAttribute('contenteditable')) return
  field.focus({ preventScroll: true })
}
function onClick(e: MouseEvent) {
  const field = byFinger ? fieldAt(e.target) : null
  if (!field || field !== document.activeElement) return
  if (inLayer(field)) remember()
  field.focus({ preventScroll: true })
}
function onSize() {
  until = Math.max(until, performance.now() + MOVES_MS)
  putBack()
}
// A finger that moves the view is not worked against.
const letGo = () => void (until = -Infinity)

// Before the first render, after installWindowEdges, which says whether there is a keyboard. Returns how to take it down.
export function installStillBehind(): () => void {
  const vv = window.visualViewport
  const passive = { capture: true, passive: true }
  document.addEventListener('focusin', onFocus)
  document.addEventListener('focusout', onLeft)
  window.addEventListener('pointerdown', onPointer, passive)
  window.addEventListener('mousedown', onPress, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('touchmove', letGo, passive)
  vv?.addEventListener('resize', onSize)
  vv?.addEventListener('scroll', putBack)
  window.addEventListener('scroll', putBack, { passive: true })
  return () => {
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('focusout', onLeft)
    window.removeEventListener('pointerdown', onPointer, true)
    window.removeEventListener('mousedown', onPress, true)
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('touchmove', letGo, true)
    vv?.removeEventListener('resize', onSize)
    vv?.removeEventListener('scroll', putBack)
    window.removeEventListener('scroll', putBack)
    askStill('layer', false)
    rest = null
    until = -Infinity
    byFinger = false
  }
}
