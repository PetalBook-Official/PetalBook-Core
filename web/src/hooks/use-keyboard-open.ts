import { useSyncExternalStore } from 'react'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'
import { onKeyboardFrame } from '@/lib/shell'

// Less than this is a browser's own bar coming and going, not a keyboard.
const KEYBOARD_MIN = 120
const NOT_TYPED = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/

function typing(): boolean {
  const el = document.activeElement
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) return !NOT_TYPED.test(el.type) && !el.readOnly
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  return el.isContentEditable || el.getAttribute('contenteditable') === 'true'
}

// The greatest height seen at each width: a phone that turns has another width, and starts over.
const tallest = new Map<number, number>()

// What the shell of an app said last (`keyboard.frame`, docs/design/apps.md §7.2), and how many listen to it here.
let told = 0
let asking = 0

// Whether a phone's keyboard is on the screen: the editor says so (keyboardShell), or the app's shell, or a field has the focus and the part
// in view is much shorter than it has been at this width. A pinch zoom makes it shorter too, and is not a keyboard.
export function keyboardOpen(): boolean {
  if (document.documentElement.hasAttribute(SHELL_ATTR) || told > KEYBOARD_MIN) return true
  const vv = window.visualViewport
  if (!vv || vv.scale > 1.01) return false
  const most = Math.max(tallest.get(window.innerWidth) ?? 0, vv.height)
  tallest.set(window.innerWidth, most)
  return typing() && most - vv.height > KEYBOARD_MIN
}

function subscribe(changed: () => void) {
  // The focus moves from field to field through nothing: what it comes to rest on is read.
  const later = () => void setTimeout(changed)
  const vv = window.visualViewport
  const shell = new MutationObserver(changed)
  shell.observe(document.documentElement, { attributes: true, attributeFilter: [SHELL_ATTR] })
  document.addEventListener('focusin', later)
  document.addEventListener('focusout', later)
  vv?.addEventListener('resize', changed)
  asking++
  const stopTelling = onKeyboardFrame((bottom) => {
    told = bottom
    changed()
  })
  return () => {
    stopTelling?.()
    if (--asking === 0) told = 0
    shell.disconnect()
    document.removeEventListener('focusin', later)
    document.removeEventListener('focusout', later)
    vv?.removeEventListener('resize', changed)
  }
}

export const useKeyboardOpen = (): boolean => useSyncExternalStore(subscribe, keyboardOpen, () => false)
