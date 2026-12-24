import { useSyncExternalStore } from 'react'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'

const NOT_TYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/

export function typing(el: Element | null = document.activeElement): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) return !NOT_TYPED.test(el.type) && !el.readOnly
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  return el.isContentEditable || el.getAttribute('contenteditable') === 'true'
}

// A keyboard on the screen is up for a field: it is what covers a part of the page (lib/windowEdges). That the page is
// lower than it was tells nothing: so is a window made lower with a mouse, or on a tablet with a keyboard of its own.
export const keyboardUp = (): boolean => typing() && document.documentElement.hasAttribute('data-keyboard')

// The same, or the editor says that it is laid out for one (keyboardShell).
export const keyboardOpen = (): boolean => document.documentElement.hasAttribute(SHELL_ATTR) || keyboardUp()

function subscribe(changed: () => void) {
  // The focus moves from field to field through nothing: what it comes to rest on is read.
  const later = () => void setTimeout(changed)
  const marks = new MutationObserver(changed)
  marks.observe(document.documentElement, { attributes: true, attributeFilter: [SHELL_ATTR, 'data-keyboard'] })
  document.addEventListener('focusin', later)
  document.addEventListener('focusout', later)
  return () => {
    marks.disconnect()
    document.removeEventListener('focusin', later)
    document.removeEventListener('focusout', later)
  }
}

export const useKeyboardOpen = (): boolean => useSyncExternalStore(subscribe, keyboardOpen, () => false)
