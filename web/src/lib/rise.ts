// The sheets from the script's side (sheets.css says how they move): whether an element is one as the window stands now,
// and where it is on its way.

/** How much further than its own height a sheet goes down: its shadow stands above its top (--sunk, sheets.css). */
export const SUNK = 16

const styleOf = (el: Element) => (el.isConnected ? getComputedStyle(el) : null)

/** Whether it comes from the bottom of the window: a sheet, or the ground under one. */
export const rises = (el: Element) => styleOf(el)?.getPropertyValue('--rises').trim() === '1'

/** How it looks at this moment, for a copy that goes on from there; null for what is no sheet. */
export function midway(el: Element): { translate: string; opacity: string } | null {
  const style = styleOf(el)
  if (style?.getPropertyValue('--rises').trim() !== '1') return null
  return { translate: style.translate, opacity: style.opacity }
}

/** How far down it is: `part` of its own height, and that in pixels with what is added to it. */
export function sunk(el: HTMLElement): { part: number; px: number } {
  // "0px", "0px 12px", or on its way "0px calc(40% + 6.4px)".
  const down = (styleOf(el)?.translate ?? '').split(' ').slice(1).join(' ')
  const part = Number(/(-?[\d.]+)%/.exec(down)?.[1] ?? 0) / 100
  const more = Number(/(-?[\d.]+)px/.exec(down)?.[1] ?? 0)
  return { part, px: part * el.offsetHeight + more }
}
