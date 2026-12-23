// A swipe back (or forward) is drawn by the browser itself: the page that comes is on the screen before the app hears of
// it, and a motion of the app's own would show the same thing twice. The browser says so with each step in its history
// (`hasUAVisualTransition`). One that does not say may have drawn it.
let drawn = true
if (typeof window !== 'undefined')
  window.addEventListener(
    'popstate',
    (e) =>
      void (drawn =
        'hasUAVisualTransition' in e ? (e as { hasUAVisualTransition: boolean }).hasUAVisualTransition : true),
    // Before the router hears of it.
    true,
  )

// Whether the last step in the browser's history was, as far as is known, drawn by the browser.
export const swiped = () => drawn
