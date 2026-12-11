// Copying text where browsers differ: the asynchronous API needs a secure page and, in some browsers, a gesture; Firefox and
// Safari on iOS have older ways that still work. Nothing here is specific to one browser: each way is tried when it is there.

// Whether the text reached the clipboard. False: the caller shows the text selected for the person to copy by hand.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Refused (no permission, not a secure page): the older way below.
  }
  return copyWithSelection(text)
}

// The old way: the text in a field out of sight, selected, and a copy command. It is what Safari on iOS, which wants the
// selection range set by hand, and an old Firefox take.
function copyWithSelection(text: string): boolean {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.setAttribute('aria-hidden', 'true')
  // Out of sight but not display:none (it could not be selected), and big enough not to zoom a phone's page.
  Object.assign(field.style, { position: 'fixed', top: '0', left: '-9999px', fontSize: '16px', opacity: '0' })
  const active = document.activeElement as HTMLElement | null
  document.body.appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    active?.focus?.({ preventScroll: true })
  }
}

// Selects what an element shows, for the person to copy when the browser would not do it for them.
export function selectContents(el: HTMLElement | null) {
  if (!el) return
  const sel = window.getSelection?.()
  if (!sel) return
  const range = document.createRange()
  range.selectNodeContents(el)
  sel.removeAllRanges()
  sel.addRange(range)
}
