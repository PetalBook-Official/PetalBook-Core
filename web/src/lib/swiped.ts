// A swipe back (or forward) is drawn by the browser itself: the page that comes is on the screen before the app hears of
// it, and a motion of the app's own would show the same thing twice. The browser says so with each step in its history
// (`hasUAVisualTransition`). One that does not say may have drawn it, unless the app asked for the step itself.
let drawn: boolean | null = null
let own = -Infinity
// Whether such a step is being told of just now.
let now = false
// One that has not come by now does not.
const OWN_MS = 2000
if (typeof window !== 'undefined')
  window.addEventListener(
    'popstate',
    (e) => {
      drawn =
        performance.now() - own < OWN_MS
          ? false
          : 'hasUAVisualTransition' in e
            ? (e as { hasUAVisualTransition: boolean }).hasUAVisualTransition
            : null
      own = -Infinity
      now = true
      setTimeout(() => (now = false))
    },
    // Before the router hears of it.
    true,
  )

/** The next step in the history is one the app asks for (lib/layers): no browser draws that. */
export const ownStep = () => void (own = performance.now())

/** Whether the last step in the browser's history was drawn by the browser: null where it does not say. */
export const drawnStep = () => drawn
/** The same, where one that may have been drawn counts as one that was. */
export const swiped = () => drawn !== false
/**
 * For what a step in the history closes at once, without being an entry of its own (the version history): whether the
 * browser has drawn that step, null where it does not say. False where no step is what closes it.
 */
export const drawnNow = (): boolean | null => (now ? drawn : false)
