// On <html> while the page brings into view itself whatever is written in: a shell may hold its own scroll view at 0 for as
// long (docs/design/apps.md §7.8). More than one place may ask for it, and it is there as long as one of them does.
export const STILL_ATTR = 'data-page-still'

const asking = new Set<string>()

export function askStill(who: string, on: boolean) {
  if (on) asking.add(who)
  else asking.delete(who)
  const root = document.documentElement
  if (root.hasAttribute(STILL_ATTR) !== asking.size > 0) root.toggleAttribute(STILL_ATTR, asking.size > 0)
}
