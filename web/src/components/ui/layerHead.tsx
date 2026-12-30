import * as React from 'react'
import { give } from '@/lib/backing'
import { fadesUnder, useFadeOver, useFadeUnder } from '@/lib/scrolledUnder'
import { cn } from 'cn'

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

// What stays over a list that scrolls right under it: the search field of a popover, the words of a step.
// `--fade-ground` where the ground is not a popover's.
export function OverList({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="over-list"
      ref={useFadeUnder()}
      className={cn('pb-fade-under relative z-10 shrink-0 [--fade-ground:var(--popover)]', className)}
      {...props}
    />
  )
}

// The head of a panel that is no window (the notifications of the bell, the backlinks beside a page): its title and what
// stands beside it, over what scrolls right under it. `--fade-ground` where the panel's ground is not a popover's.
export function PanelHead({ className, ...props }: React.ComponentProps<'header'>) {
  return (
    <header
      data-slot="panel-head"
      ref={useFadeUnder()}
      className={cn(
        'pb-fade-under relative z-10 flex shrink-0 items-center gap-2 py-2 [--fade-ground:var(--popover)]',
        className,
      )}
      {...props}
    />
  )
}

// The foot of a step in a dialog that scrolls as a whole: it stays at the bottom edge, and what goes on under it fades
// into its ground. (The foot of a `scroll` dialog stands below the part that scrolls, which fades by itself: ScrollDown.)
export function LayerFoot({ className, ...props }: Omit<React.ComponentProps<'div'>, 'ref'>) {
  return (
    <div
      ref={useFadeOver()}
      className={cn(
        'pb-fade-over sticky -bottom-4 z-10 -mx-4 -mb-4 border-t bg-popover px-(--foot-side) pt-3 pb-(--foot-under) [--fade-ground:var(--popover)]',
        className,
      )}
      {...props}
    />
  )
}
