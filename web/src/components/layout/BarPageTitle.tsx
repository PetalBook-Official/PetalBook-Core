import { useEffect, useRef, useState, type RefObject } from 'react'

// A page's name in the top bar of a phone, beside Back: there while the big title has scrolled out of view, gone while it
// can be seen. It is always in place, unseen, and cut with an ellipsis, so that its coming and going changes nothing of
// the bar's fit. On a touch screen it is a capsule of its own (bars.css). `of` is the big title; `under` is what is stuck under the bar and covers the page too (the editor's
// tools), if there is such a thing now.
export function BarPageTitle({
  of,
  under,
  text,
}: {
  of: RefObject<HTMLElement | null>
  under?: HTMLElement | null
  text: string
}) {
  const [away, setAway] = useState(false)
  const self = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const title = of.current
    const bar = self.current?.closest('header')
    if (!title || !bar || typeof IntersectionObserver === 'undefined') return
    let seen: IntersectionObserver | null = null
    // How far down the page is covered, and the title watched against what is left of the screen.
    const look = () => {
      seen?.disconnect()
      const cover = bar.offsetHeight + (under?.offsetHeight ?? 0)
      seen = new IntersectionObserver(
        (entries) => {
          const e = entries[entries.length - 1]
          // Above the cover, and not merely further down the page than the screen reaches.
          setAway(!e.isIntersecting && e.boundingClientRect.bottom <= cover)
        },
        { rootMargin: `-${cover}px 0px 0px 0px` },
      )
      seen.observe(title)
    }
    look()
    // The heights are read, never assumed: the bar's and the tools' may change.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    sizes?.observe(bar)
    if (under) sizes?.observe(under)
    return () => {
      sizes?.disconnect()
      seen?.disconnect()
    }
  }, [of, under])

  return (
    <span
      ref={self}
      data-slot="bar-page-title"
      className={`max-w-full min-w-0 truncate text-[0.9375rem]/5 font-semibold transition-[opacity,translate,visibility] duration-base motion-reduce:transition-none ${away ? '' : 'invisible translate-y-1 opacity-0'}`}
    >
      {text}
    </span>
  )
}
