import { useLayoutEffect, useRef, type ComponentProps } from 'react'

// Cards of any height packed into as many columns as fit (each at least 28rem wide, or the whole width where that is
// less), each into the highest free spot, so the columns come out near equal in height at any width. The cards stay in
// their order in the page and are never moved between parents. The grid has rows of 1px and each card is told how many
// of them it takes: its own height and the gap under it (in rem), kept up to date as the card, or the width, changes.
// On paper there is no such measure (it was made at the width of the screen), so the spans and the 1px rows are dropped
// and the cards follow each other.
export function Masonry({ gap = 1.5, className = '', children, ...rest }: ComponentProps<'div'> & { gap?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    // Every card is measured, then every span is set.
    const placeAll = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const rows = [...box.children].map((el) => Math.max(1, Math.ceil(el.getBoundingClientRect().height + gap * rem)))
      ;[...box.children].forEach((el, i) => {
        if (el instanceof HTMLElement) el.style.gridRowEnd = `span ${rows[i]}`
      })
    }
    // From the observer the spans are set in the next frame: a span moves cards between columns, which can change the
    // width of the page (a scrollbar) and so the size of the cards, and doing it inside the notification makes the
    // browser report "ResizeObserver loop completed with undelivered notifications" at every resize of the window.
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(placeAll)
    })
    const watch = () => {
      for (const el of box.children) ro.observe(el)
      placeAll()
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
      className={`grid min-w-0 items-start gap-x-6 [grid-auto-flow:row_dense] [grid-auto-rows:1px] [grid-template-columns:repeat(auto-fit,minmax(min(100%,28rem),1fr))] print:gap-y-6 print:[grid-auto-rows:auto] print:[&>*]:break-inside-avoid print:[&>*]:[grid-row-end:auto]! ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
}
