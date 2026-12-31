import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

// A page's name in the top bar of a phone, beside Back: there while the big title has scrolled out of view, gone while it
// can be seen. It is always in place, unseen, and cut with an ellipsis, so that its coming and going changes nothing of
// the bar's fit. On a touch screen it is a capsule of its own (bars.css). `of` is the big title; `under` is what is stuck
// under the bar and covers the page too (the editor's tools), if there is such a thing now; `within` is the scroller the
// page scrolls in, while it is not the window. `end` stays whether the title is away or not (a page's save state): the
// capsule is then that alone, and opens out for the name. `away`: the title is out of view from the start (the page is shown
// as Markdown, which has none).
export function BarPageTitle({
  of,
  under,
  within,
  text,
  end,
  away: from = false,
}: {
  of: RefObject<HTMLElement | null>
  under?: HTMLElement | null
  within?: RefObject<HTMLElement | null> | null
  text: string
  end?: ReactNode
  away?: boolean
}) {
  const [away, setAway] = useState(from)
  const self = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const title = of.current
    const bar = self.current?.closest('header')
    if (!title || !bar || typeof IntersectionObserver === 'undefined') return
    let seen: IntersectionObserver | null = null
    // How far down the page is covered, and the title watched against what is left of the screen. A scroller clips
    // the title itself, and a margin does not reach past that: then it is watched against the scroller.
    const scroller = within?.current ?? null
    const look = () => {
      seen?.disconnect()
      const cover = bar.offsetHeight + (under?.offsetHeight ?? 0)
      seen = new IntersectionObserver(
        (entries) => {
          const e = entries[entries.length - 1]
          // Above the cover, and not merely further down the page than the screen reaches.
          const top = scroller ? scroller.getBoundingClientRect().top : cover
          setAway(!e.isIntersecting && e.boundingClientRect.bottom <= top)
        },
        // The area watched reaches far below the screen: a jump from below it to above the cover, or back, is then a
        // change that is reported.
        { root: scroller, rootMargin: `${scroller ? '0px' : `-${cover}px`} 0px 1000000px 0px` },
      )
      seen.observe(title)
    }
    // The heights are read, never assumed: the bar's and the tools' may change. (An observer says them first with the next
    // frame, when the page is laid out anyway. Asked now, it would be laid out once more, as a keyboard comes.)
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    if (!sizes) look()
    sizes?.observe(bar)
    if (under) sizes?.observe(under)
    return () => {
      sizes?.disconnect()
      seen?.disconnect()
    }
  }, [of, under, within])

  const words = 'text-[0.9375rem]/5 font-semibold'
  if (end)
    return (
      <span ref={self} data-slot="bar-page-title" data-end="" className="mr-1 flex max-w-full min-w-0 items-center">
        {/* A column from nothing to as wide as the name: it grows from the end's side, and a long name is cut. */}
        <span
          className={`grid min-w-0 transition-[grid-template-columns] duration-base ease-move motion-reduce:transition-none ${away ? 'grid-cols-[minmax(0,1fr)]' : 'grid-cols-[minmax(0,0fr)]'}`}
        >
          <span
            className={`${words} truncate transition-[padding,visibility] duration-base ease-move motion-reduce:transition-none ${away ? 'pl-3.5 pointer-fine:pl-0' : 'invisible'}`}
          >
            {text}
          </span>
        </span>
        <span className="flex shrink-0">{end}</span>
      </span>
    )
  return (
    <span
      ref={self}
      data-slot="bar-page-title"
      className={`max-w-full min-w-0 truncate ${words} transition-[opacity,translate,visibility] duration-base ease-move motion-reduce:transition-none ${away ? '' : 'invisible translate-y-1 opacity-0'}`}
    >
      {text}
    </span>
  )
}
