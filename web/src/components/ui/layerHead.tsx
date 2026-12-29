import * as React from 'react'
import { give } from '@/lib/backing'
import { fadesUnder } from '@/lib/scrolledUnder'

// The head of a layer (dialog, question, sheet): its title and close button stay at the top while what it holds scrolls.

const px = (v: string) => parseFloat(v) || 0

// Where the close button stands: a row of no height at the top of the layer, as wide as it, that stays there. It comes
// after what the layer holds, so the keyboard still reaches it last, and is seen first (`order-first`). What it takes
// back from the layer's padding and gap depends on the caller, so it is measured.
export function CornerRoom({ children }: { children: React.ReactNode }) {
  const fit = React.useCallback((el: HTMLDivElement | null) => {
    const layer = el?.parentElement
    if (!el || !layer) return
    const { paddingTop, paddingRight, paddingLeft, rowGap } = getComputedStyle(layer)
    const top = px(paddingTop)
    el.style.top = `${-top}px`
    el.style.margin = `${-top}px ${-px(paddingRight)}px ${top - px(rowGap)}px ${-px(paddingLeft)}px`
  }, [])
  return (
    <div ref={fit} data-slot="layer-corner" className="sticky top-0 z-20 order-first h-0 shrink-0">
      {children}
    </div>
  )
}

// The ground of a head that lies inside its layer's padding: up to the edges, and a little below, so what scrolls under it
// is not seen around it. Below that it fades (`pb-fade-under`, motion.css).
export const headGround =
  'sticky top-0 z-10 before:absolute before:-inset-x-4 before:-top-4 before:-bottom-(--head-under,0.5rem) before:-z-10 before:bg-popover pb-fade-under [--fade-ground:var(--popover)] [--fade-gap:var(--head-under,0.5rem)] [--fade-side:1rem]'

// How much of its layer's top the head covers, told to the layer (`scroll-padding-top`), so what is scrolled into view
// (by the keyboard's focus, or lib/windowEdges) does not end under it. Where only the title stays (edges.css, a low
// window), the title is what covers.
export function useHeadRoom(also?: React.Ref<HTMLDivElement>) {
  const stop = React.useRef<(() => void) | undefined>(undefined)
  return React.useCallback(
    (head: HTMLDivElement | null) => {
      stop.current?.()
      stop.current = undefined
      give(also, head)
      const layer = head?.closest<HTMLElement>('[data-layer]')
      if (!head || !layer) return
      const faded = fadesUnder(head)
      stop.current = faded
      if (typeof ResizeObserver !== 'function') return
      const title = head.querySelector<HTMLElement>('[data-slot$="-title"]')
      const tell = () => {
        const covers = head.offsetHeight || title?.offsetHeight || 0
        layer.style.scrollPaddingTop = covers ? `${px(getComputedStyle(layer).paddingTop) + covers + 8}px` : ''
      }
      const watch = new ResizeObserver(tell)
      watch.observe(head)
      if (title) watch.observe(title)
      stop.current = () => {
        faded()
        watch.disconnect()
        layer.style.scrollPaddingTop = ''
      }
    },
    [also],
  )
}
