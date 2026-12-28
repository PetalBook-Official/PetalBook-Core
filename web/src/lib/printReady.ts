import { t } from '@/i18n'
import { inPhoneApp, printsHere } from '@/lib/shell'

// What printing waits for, and the light colors it needs.
//
// A page is printed when everything on it is drawn: the fonts, the pictures, the formulas and the diagrams. The
// browser prints what is on screen at the moment `print()` is called, and a picture that is still loading is a hole in
// the sheet. `printReady` resolves when the page in `root` is complete, or after `timeoutMs` at the latest: a picture
// that never arrives (a broken address, a slow host) must not keep the person from printing.

// How long printing waits for the page to be drawn.
export const PRINT_WAIT_MS = 5000
const POLL_MS = 50

// Whether something of the page is still being drawn: a formula whose library is loading, a diagram being rendered, the
// words of a picture that cannot be shown.
export function pendingDrawing(root: ParentNode): boolean {
  if (root.querySelector('.pb-math-fallback[data-state="loading"]')) return true
  // A picture that failed, whose box does not say why yet (lib/brokenPicture), and a cover of which the same is so.
  if (root.querySelector('[data-slot="broken-picture"] .pb-picture-line:empty, [data-asking]')) return true
  for (const diagram of root.querySelectorAll('.pb-diagram')) {
    // A picture, or the reason there is none, ends the wait; the note alone is "rendering".
    if (
      !diagram.querySelector('img, .pb-diagram-error') &&
      diagram.querySelector('.pb-diagram-note')?.textContent === t.code.diagramRendering
    ) {
      return true
    }
  }
  return false
}

// The pictures of the page, fetched now (a lazy picture below the fold is not fetched by itself before a print).
function pictures(root: ParentNode): HTMLImageElement[] {
  const list = Array.from(root.querySelectorAll<HTMLImageElement>('img:not(.ProseMirror-separator)'))
  for (const img of list) img.loading = 'eager'
  return list
}

function pictureDone(img: HTMLImageElement): Promise<void> {
  if (img.complete) return Promise.resolve()
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true })
    // A broken one is done as well: it will print as the browser shows it, and the wait ends.
    img.addEventListener('error', () => resolve(), { once: true })
  })
}

export function printReady(root: ParentNode, timeoutMs = PRINT_WAIT_MS): Promise<void> {
  // Set when the wait is over, so that the look for formulas and diagrams does not go on after it.
  let over = false
  const ready = (async () => {
    const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.ready.then(() => undefined) : null
    await Promise.all([fonts, ...pictures(root).map(pictureDone)])
    // Formulas and diagrams are drawn by the page itself, after it has mounted: look until nothing is pending.
    while (!over && pendingDrawing(root)) await new Promise((r) => setTimeout(r, POLL_MS))
    // Pictures that the drawing added (a diagram's own picture) and the fonts they brought.
    await Promise.all(pictures(root).map(pictureDone))
  })()
  return new Promise((resolve) => {
    const done = () => {
      over = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(done, timeoutMs)
    void ready.then(done, done)
  })
}

// Whether this window can print: not in a phone's app whose shell does not print (lib/shell), and not in an installed web
// app on an iPhone or iPad, where `print` does nothing in some versions of the system.
export function canPrint(): boolean {
  if (!printsHere()) return false
  if (inPhoneApp()) return true
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return !standalone
}

// The page in its light form while it is printed, whatever the theme: the `dark` class of <html> (see providers/theme)
// is taken off and put back, so that colors, code and diagrams (which follow the class) are drawn for paper.
// Returns the function that puts it back.
export function forceLight(): () => void {
  const root = document.documentElement
  const wasDark = root.classList.contains('dark')
  // The theme also writes `color-scheme` inline on <html>, which a stylesheet beats only with !important: the sheet's
  // margins would print black from the dark theme.
  const scheme = root.style.colorScheme
  root.classList.remove('dark')
  root.style.colorScheme = 'light'
  return () => {
    if (wasDark) root.classList.add('dark')
    root.style.colorScheme = scheme
  }
}

// For a page that is not the print view: light for the time of the print (Ctrl/⌘+P), from the browser's own events.
// Installed once; returns the function that removes it.
export function installPrintLight(): () => void {
  let back: (() => void) | null = null
  const before = () => {
    back?.()
    back = forceLight()
  }
  const after = () => {
    back?.()
    back = null
  }
  window.addEventListener('beforeprint', before)
  window.addEventListener('afterprint', after)
  return () => {
    window.removeEventListener('beforeprint', before)
    window.removeEventListener('afterprint', after)
    after()
  }
}
