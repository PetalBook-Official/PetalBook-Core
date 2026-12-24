// The focus ring is the keyboard's. The browser's own guess (`:focus-visible`) is wrong where the focus is moved by
// script: a list that opens or closes gives the focus to its field or back to its button, iOS takes that for the
// keyboard, and a ring flashes after a tap. So the page says itself what was used last: `data-pointed` on <html> after
// a touch, a pen or a mouse press, gone with the next key that moves through the page. index.css draws no ring while it
// is there (the `focus-visible` and `keys` variants), for whatever opened, closed or took the focus.

const MARK = 'data-pointed'

// Keys held with others, which move nothing.
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn', 'NumLock'])

// In what is typed into, a key types or moves the caret; only these leave it.
const LEAVES = new Set(['Tab', 'Escape', 'Enter', 'F6'])
// ...and these, in a field with a list of its own, move through the list.
const MOVES = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'])

const UNTYPED = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'])

const typedInto = (el: Element) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !UNTYPED.has(el.type)) ||
  el.closest('[contenteditable]:not([contenteditable="false"])') !== null

// Returns how to take it down again.
export function installFocusRing(): () => void {
  const root = document.documentElement
  // Whether the last press was a finger's: its return key is one on the screen.
  let finger = false

  const onPointer = (e: PointerEvent) => {
    finger = e.pointerType === 'touch'
    root.setAttribute(MARK, '')
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || MODIFIERS.has(e.key)) return
    const on = e.target
    if (on instanceof Element && typedInto(on)) {
      const list = on.getAttribute('role') === 'combobox' && MOVES.has(e.key)
      if (!list && !LEAVES.has(e.key)) return
      // A line break is typing; and the on-screen keyboard's return is a touch.
      if (e.key === 'Enter' && (finger || !(on instanceof HTMLInputElement))) return
    }
    root.removeAttribute(MARK)
  }

  window.addEventListener('pointerdown', onPointer, { capture: true, passive: true })
  window.addEventListener('keydown', onKey, true)
  return () => {
    window.removeEventListener('pointerdown', onPointer, true)
    window.removeEventListener('keydown', onKey, true)
    root.removeAttribute(MARK)
  }
}
