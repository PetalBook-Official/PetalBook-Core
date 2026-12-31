// A wait with nothing on the screen but its own pale bars: nothing is known yet, not even what page it is. (Inside `main` the
// page has its bar already.)
export const isBare = (): boolean =>
  document.querySelector('[data-carry="waiting"]') !== null ||
  [...document.querySelectorAll('[data-slot="page-fallback"]')].some((el) => el.closest('main') === null)
