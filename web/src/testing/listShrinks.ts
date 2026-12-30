// Whether the list of a popover gets shorter where the popover has no room for all of it, so that the list scrolls and
// what stands over and under it stays. jsdom lays nothing out, so this reads the classes: each box from the list up to the
// popover is in a column, and may be less high than what it holds. Gives back what stands in the way.
export function keepsHeight(list: Element): string[] {
  const found: string[] = []
  const has = (el: Element, ...names: string[]) => names.every((n) => el.classList.contains(n))
  for (let el = list; el.getAttribute('data-slot') !== 'popover-content';) {
    const around = el.parentElement!
    if (!has(el, 'contents')) {
      const least = [...el.classList].some((c) => c.startsWith('min-h-') && c !== 'min-h-full')
      if (el !== list && !least) found.push(`as high as what it holds: ${el.className}`)
      if (el.classList.contains('shrink-0')) found.push(`never shorter: ${el.className}`)
      let box = around
      while (has(box, 'contents')) box = box.parentElement!
      if (has(box, '*:shrink-0') && !has(el, 'shrink!')) found.push(`never shorter in: ${box.className}`)
      if (!has(box, 'flex', 'flex-col')) found.push(`no column: ${box.className}`)
    }
    el = around
  }
  return found
}
