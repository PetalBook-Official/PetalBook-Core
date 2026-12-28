// A step of the sign-in that slides away takes its field with it, and the next one has a field of another kind: a phone
// changes its keyboard for that, draws nothing for a moment, and the slide is seen to stick. So the keyboard is left as it
// is until the slide is over: a copy of the field that nobody sees has the focus for as long, and the new field gets it then.
import { typedIn } from './typedIn'

let keeper: HTMLInputElement | null = null
let next: HTMLElement | null = null

/** Before the field that is typed in leaves with `step`. Whether there is a keyboard to keep. */
export function keepKeyboard(step: Element): boolean {
  const at = document.activeElement
  next = null
  if (keeper && at === keeper) return true
  if (!document.documentElement.hasAttribute('data-keyboard')) return false
  if (!(at instanceof HTMLInputElement) || !typedIn(at) || !step.contains(at)) return false
  keeper?.remove()
  // Of the same kind, or the keyboard would change for it.
  const copy = at.cloneNode() as HTMLInputElement
  for (const name of ['id', 'name', 'value', 'required', 'aria-describedby', 'data-carry']) copy.removeAttribute(name)
  copy.value = ''
  copy.tabIndex = -1
  copy.setAttribute('aria-hidden', 'true')
  copy.dataset.keyboardKeeper = ''
  // Where the field is, so that the system has nothing to bring into view.
  const { left, top, width, height } = at.getBoundingClientRect()
  copy.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;opacity:0;pointer-events:none;caret-color:transparent;transition:none`
  document.body.append(copy)
  // Somebody types already: the field gets it at once.
  copy.addEventListener('input', (e) => giveKeyboard((e as InputEvent).isComposing ? '' : copy.value))
  keeper = copy
  copy.focus({ preventScroll: true })
  return true
}

/** For a field that is to be typed in as it comes: now, or once the slide is over. */
export function takeFocus(el: HTMLElement) {
  if (keeper) next = el
  // (Over a keyboard a layer brings its field into view itself: lib/windowEdges, lib/stillBehind.)
  else
    el.focus({ preventScroll: document.documentElement.hasAttribute('data-keyboard') && !!el.closest('[data-layer]') })
}

/** The slide is over. */
export function giveKeyboard(typed = '') {
  const was = keeper
  const to = next
  keeper = next = null
  if (!was) return
  // (Somebody may have gone to another field meanwhile.)
  if (document.activeElement === was) {
    if (to?.isConnected) to.focus({ preventScroll: true })
    else was.blur()
    if (typed && to instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(to, to.value + typed)
      to.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  was.remove()
}
