const NOT_TYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/

// Whether this is typed in, so that a touch screen has its keyboard up for it. The focus on anything else (a button, the
// page's own <main>) is to the keyboard as the focus on nothing.
export function typedIn(el: EventTarget | null = document.activeElement): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) return !NOT_TYPED.test(el.type) && !el.readOnly
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  return el.isContentEditable || el.getAttribute('contenteditable') === 'true'
}
