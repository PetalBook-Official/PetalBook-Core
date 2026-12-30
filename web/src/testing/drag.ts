// Picking things up in a test (lib/pickUp). Nothing is laid out in jsdom, so a test says where the items of a list are.
import { act } from 'react'

interface Box {
  x: number
  y: number
  w: number
  h: number
}
const rect = ({ x, y, w, h }: Box): DOMRect => {
  const r = { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }
  return { ...r, toJSON: () => r }
}
export const boxOf = (el: Element, box: Box) => {
  el.getBoundingClientRect = () => rect(box)
}

// The items stand one after the other, 200 by 40 px each: down from the top of the window, or across it.
export function layOut(items: readonly Element[], { across = false, x = 0 } = {}) {
  items.forEach((el, i) => boxOf(el, across ? { x: i * 200, y: 0, w: 200, h: 40 } : { x, y: i * 40, w: 200, h: 40 }))
}

const frames = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
export const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

const pointer = (el: EventTarget, type: string, x: number, y: number) =>
  act(async () => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
    Object.assign(e, { pointerId: 1, pointerType: 'mouse', isPrimary: true })
    el.dispatchEvent(e)
  })

// Takes `el` by the mouse and carries it by `by` pixels; `over`: what is under the pointer then.
export async function dragBy(
  el: Element,
  by: { x?: number; y?: number },
  { over = null, drop = true, look }: { over?: Element | null; drop?: boolean; look?: () => void } = {},
) {
  const r = el.getBoundingClientRect()
  const [x, y] = [r.left + 5, r.top + 5]
  const at = document.elementFromPoint
  document.elementFromPoint = () => over
  try {
    await pointer(el, 'pointerdown', x, y)
    await pointer(window, 'pointermove', x + 3, y + 5)
    await pointer(window, 'pointermove', x + (by.x ?? 0), y + (by.y ?? 0))
    await frames()
    look?.()
    if (!drop) await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    await pointer(window, 'pointerup', x + (by.x ?? 0), y + (by.y ?? 0))
    await frames()
  } finally {
    document.elementFromPoint = at
  }
}

export async function touch(el: Element, type: 'touchstart' | 'touchmove' | 'touchend', x = 5, y = 5) {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(e, { touches: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] })
  await act(async () => void el.dispatchEvent(e))
  return e
}

// The words that move an item by one place (`SortKeys`), which show when the keyboard is on them.
export const moveKey = (item: Element, by: -1 | 1) =>
  item.querySelector<HTMLButtonElement>(`button[data-sort-move="${by}"]`)!
