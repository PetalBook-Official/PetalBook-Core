import { flow, SIDE } from '@/lib/motion'

// The sidebar opens or closes beside the page: the bar takes the step it will have at its new width at once, and its
// buttons go there with the sidebar, in the same time and curve. The room grows and shrinks evenly between two widths
// that both fit, so all fits on the way. Else a button left or came at some width in between, and its neighbors jumped.

interface Stood {
  // How far the left edge of each stands from the right end of what holds it.
  parts: Map<Element, number>
  // The grounds that groups share on a touch screen. (To a mouse there are none, and the row of actions is what is held.)
  boxes: Map<Element, number>
}

const seen = (el: Element) => el.getBoundingClientRect().width > 0
const groups = (actions: Element) => [...actions.querySelectorAll<HTMLElement>(':scope > [data-slot="bar-group"]')]

/** Where the buttons of the bar stand now. */
export function standing(actions: HTMLElement): Stood {
  const parts = new Map<Element, number>()
  const boxes = new Map<Element, number>()
  const put = (holder: Element, held: Iterable<Element>) => {
    const { right, width } = holder.getBoundingClientRect()
    boxes.set(holder, width)
    for (const el of held) if (seen(el)) parts.set(el, right - el.getBoundingClientRect().left)
  }
  const grounds = groups(actions).filter(seen)
  if (grounds.length > 0) for (const box of grounds) put(box, box.children)
  else {
    const all = [...actions.children].flatMap((el) => (el.matches('[data-slot="bar-group"]') ? [...el.children] : [el]))
    put(actions, all)
  }
  return { parts, boxes }
}

/** Runs them from where they stood to where they stand. */
export function refold(actions: HTMLElement, from: Stood): Animation[] {
  const now = standing(actions)
  const running: Animation[] = []
  for (const [box, width] of now.boxes) {
    const was = from.boxes.get(box)
    if (was === undefined) running.push(flow(box, { opacity: 0 }, SIDE))
    else if (Math.abs(was - width) > 0.5) {
      // What does not fit yet is under its left edge.
      const held = { minWidth: '0px', justifyContent: 'flex-end', overflow: 'clip' }
      running.push(
        flow(
          box,
          [
            { ...held, width: `${was}px` },
            { ...held, width: `${width}px` },
          ],
          SIDE,
        ),
      )
    }
  }
  for (const [el, at] of now.parts) {
    const was = from.parts.get(el)
    if (was === undefined) running.push(flow(el, { opacity: 0 }, SIDE))
    else if (Math.abs(was - at) > 0.5) running.push(flow(el, { translate: `${at - was}px 0` }, SIDE))
  }
  return running
}

/** How wide the bar will be once the sidebar stands. */
export function widthBeside(bar: HTMLElement, open: boolean): number {
  const width = (slot: string) => document.querySelector(`[data-slot="${slot}"]`)?.getBoundingClientRect().width ?? 0
  return bar.getBoundingClientRect().width + width('sidebar-gap') - (open ? width('sidebar-container') : 0)
}
