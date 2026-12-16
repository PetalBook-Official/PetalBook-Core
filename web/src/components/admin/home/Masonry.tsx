import { useLayoutEffect, useRef, type ComponentProps } from 'react'

// Cards of any height packed into as many columns as fit (each at least 28rem wide, or the whole width where that is
// less), each into the highest free spot, so the columns come out near equal in height at any width. The cards stay in
// their order in the page and are never moved between parents. The grid has rows of 1px and each card is told how many
// of them it takes: its own height and the gap under it, kept up to date as the card, or the width, changes.
export function Masonry({ gap = 24, className = '', children, ...rest }: ComponentProps<'div'> & { gap?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const place = (el: Element) => {
      if (el instanceof HTMLElement)
        el.style.gridRowEnd = `span ${Math.max(1, Math.ceil(el.getBoundingClientRect().height + gap))}`
    }
    // Placed in the next frame: a card that changes size moves the others, and doing it inside the observer's own
    // notification makes the browser report a loop.
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => [...box.children].forEach(place))
    })
    const watch = () => {
      for (const el of box.children) {
        ro.observe(el)
        place(el)
      }
    }
    const mo = new MutationObserver(watch)
    mo.observe(box, { childList: true })
    watch()
    return () => {
      cancelAnimationFrame(frame)
      mo.disconnect()
      ro.disconnect()
    }
  }, [gap])
  return (
    <div
      ref={ref}
      className={`grid min-w-0 items-start gap-x-6 [grid-auto-flow:row_dense] [grid-auto-rows:1px] [grid-template-columns:repeat(auto-fit,minmax(min(100%,28rem),1fr))] ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}
