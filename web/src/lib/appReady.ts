// `app.ready` (docs/design/apps.md §7.2, §10): an app that tries a newer interface keeps it only if the interface says
// within 20 seconds that it works. It is said once for a page load, when a screen of the app has been painted: the app
// or a page that comes before it, also one that says the server cannot be reached. It says that the interface works,
// not that the data has come: it waits for the code of a screen, never for long for what the screen reads, and is not
// said where an error took the page's place.
//
// What is on the screen is read from the document, as what shows one is in many places.
import { has, sayReady } from './shell'

// Never a screen: code that has not arrived (CodeWait), what ErrorBoundary shows, and the error of a gate that is a
// fault of the interface (ErrorState).
const NEVER = '[data-slot="code-wait"], [data-slot="crash"], [data-slot="error-state"][data-fault]'
// The wait for the first answers, before there is anything to draw.
const WAITING = '[data-slot="page-fallback"], [data-carry="waiting"]'
const CONTROL = 'a[href], button, input, select, textarea, [contenteditable="true"]'

// How long the first answers are waited for: what shows the wait then counts as a screen, as the interface is there.
const DATA_MS = 10_000
// When the screen is no longer looked at: long past the app's 20 seconds.
const GIVE_UP_MS = 60_000

export function installAppReady(root: Element) {
  if (!has('app.ready')) return
  let waited = false
  // Text or something to act on, in a page's own `main` or in place of it (ErrorState). An empty box is not a screen.
  const drawn = () =>
    [...root.querySelectorAll('main, [data-slot="error-state"]')].some(
      (el) => el.textContent!.trim() !== '' || el.querySelector(CONTROL) !== null,
    )
  const usable = () => {
    if (root.querySelector(NEVER) !== null) return false
    if (root.querySelector(WAITING) !== null) return waited
    return drawn()
  }
  let asked = false
  let done = false
  // After the screen has been painted: the second frame comes after the first one was. A hidden document has no frames.
  const afterPaint = (then: () => void) => {
    if (document.hidden) setTimeout(then, 0)
    else requestAnimationFrame(() => requestAnimationFrame(then))
  }
  const look = () => {
    if (done || asked || !usable()) return
    asked = true
    afterPaint(() => {
      asked = false
      // The screen may have moved on by then.
      if (done || !usable()) return
      stop()
      sayReady()
    })
  }
  // Frames asked for before the document was hidden do not come: ask again.
  const again = () => {
    asked = false
    look()
  }
  const watch = new MutationObserver(look)
  const data = setTimeout(() => {
    waited = true
    look()
  }, DATA_MS)
  const giveUp = setTimeout(() => stop(), GIVE_UP_MS)
  function stop() {
    done = true
    watch.disconnect()
    document.removeEventListener('visibilitychange', again)
    clearTimeout(data)
    clearTimeout(giveUp)
  }
  watch.observe(root, { childList: true, subtree: true, characterData: true })
  document.addEventListener('visibilitychange', again)
  look()
}
