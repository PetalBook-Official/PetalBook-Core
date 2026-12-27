// `app.ready` (docs/design/apps.md §7.2, §10): an app that tries a newer interface keeps it only if the interface says
// within 20 seconds that it works. It is said once for a page load, when a screen of the app has been painted: the app
// or a page that comes before it, also one that says the server cannot be reached. It says that the interface works,
// not that the data has come: it waits for the code of a screen, never for long for what the screen reads (a shape that
// still stands in the page after ten seconds counts), and is not
// said where an error took the page's place.
//
// What is on the screen is read from the document, as what shows one is in many places.
import { isBare } from './bareWait'
import { installNavOpen } from './navOpen'
import { has, sayReady, sayShown } from './shell'

// Never a screen: code that has not arrived (CodeWait), what ErrorBoundary shows, and the error of a gate that is a
// fault of the interface (ErrorState).
const NEVER = '[data-slot="code-wait"], [data-slot="crash"], [data-slot="error-state"][data-fault]'
// The wait for answers: the plain shape, the sign-in's, those that stand for the whole home page and the whole
// administration, and any shape inside a page. The top bar already fills `main`, and what the page then does with the
// answers, or the code it then asks for, may fail.
const WAITING =
  '[data-slot="page-fallback"], [data-carry="waiting"], [data-skeleton="home"], [data-skeleton="admin-frame"], main [data-skeleton]'
const CONTROL = 'a[href], button, input, select, textarea, [contenteditable="true"]'
// The settings are a screen of their own, in a portal under `body`: outside the element the app is in.
const DIALOG = '[data-slot="settings-dialog"]'
const SECTION = '[data-skeleton="section"]'

// How long the answers are waited for: what shows the wait then counts as a screen, as the interface is there.
const DATA_MS = 10_000

// The app's launch screen stands over the page until the page has something to show (`app.shown`): a screen, or what
// says that something is wrong. Where the answers take longer than this, the shapes that wait for them.
const SHOWN_MS = 4_000
// But not a few pale bars on an empty screen (lib/bareWait): they are as good as nothing. The launch screen stands on until
// something can be read beside them, that it takes long (components/ConnectionLabel).
const SAID = '[data-connection], [data-slot="offline-bar"]'

const CRASH = '[data-slot="crash"], [data-slot="error-state"]'

export function installAppReady(root: Element) {
  // Before `app.shown`: after it the shell may send where a tapped reminder leads.
  installNavOpen()
  // Text or something to act on: an empty box is not a screen.
  const filled = (el: Element) => el.textContent!.trim() !== '' || el.querySelector(CONTROL) !== null
  // A page's own `main`, or what stands in place of it (ErrorState).
  const drawn = () => [...root.querySelectorAll('main, [data-slot="error-state"]')].some(filled)
  const usable = (waited: boolean) => {
    // Anywhere in the document: a part of a dialog may be what is missing.
    if (document.body.querySelector(NEVER) !== null) return false
    // The settings are over the page and can be used, whatever the page behind them still reads or does not draw. Their
    // section waits as a page does.
    const dialog = document.body.querySelector(DIALOG)
    if (dialog !== null && filled(dialog)) return waited || dialog.querySelector(SECTION) === null
    if (root.querySelector(WAITING) !== null) return waited
    return drawn()
  }
  if (has('app.ready')) watch(usable, DATA_MS, sayReady)
  if (has('app.shown'))
    watch(
      (waited) =>
        document.body.querySelector(CRASH) !== null ||
        (usable(waited) && (!isBare() || document.body.querySelector(SAID) !== null)),
      SHOWN_MS,
      sayShown,
    )
}

// Says it once, when what is on the screen is so and has been painted. After `ms` it is asked of a screen that waits too.
function watch(is: (waited: boolean) => boolean, ms: number, say: () => void) {
  let waited = false
  let asked = false
  let done = false
  // After the screen has been painted: the second frame comes after the first one was. A hidden document has no frames.
  const afterPaint = (then: () => void) => {
    if (document.hidden) setTimeout(then, 0)
    else requestAnimationFrame(() => requestAnimationFrame(then))
  }
  const look = () => {
    if (done || asked || !is(waited)) return
    asked = true
    afterPaint(() => {
      asked = false
      // The screen may have moved on by then.
      if (done || !is(waited)) return
      stop()
      say()
    })
  }
  // Frames asked for before the document was hidden do not come: ask again.
  const again = () => {
    asked = false
    look()
  }
  const changes = new MutationObserver(look)
  const data = setTimeout(() => {
    waited = true
    look()
  }, ms)
  // There is no time after which the screen is no longer looked at: the app's 20 seconds stop while it is in the
  // background, and the clock here does not.
  function stop() {
    done = true
    changes.disconnect()
    document.removeEventListener('visibilitychange', again)
    clearTimeout(data)
  }
  // The body, which holds the dialogs too.
  changes.observe(document.body, { childList: true, subtree: true, characterData: true })
  document.addEventListener('visibilitychange', again)
  look()
}
