import type { KeyboardEvent } from 'react'

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

// Tab keeps going round inside the dialog it is pressed in: from its last control to its first, and Shift+Tab the other
// way. Set on a popup's `onKeyDown`. A dialog opened over another is a child of it in the React tree, so the key also
// reaches the one beneath; only the popup that holds the focus (in the page) acts, and one that has acted says so.
export function trapTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
  const popup = e.currentTarget
  const target = e.target as Node
  if (!popup.contains(target)) return
  const items = [...popup.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) =>
      !el.closest('[inert], [hidden]') &&
      getComputedStyle(el).visibility !== 'hidden' &&
      getComputedStyle(el).display !== 'none',
  )
  if (items.length === 0) return
  const first = items[0]
  const last = items[items.length - 1]
  const at = document.activeElement
  if (e.shiftKey && (at === first || at === popup)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && at === last) {
    e.preventDefault()
    first.focus()
  }
}
