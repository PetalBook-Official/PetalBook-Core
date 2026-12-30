import { useCallback, useRef, type ComponentProps, type Ref } from 'react'
import { give } from '@/lib/backing'
import { cn } from 'cn'
import { fadesDown, scrollFadeDownClass, scrollFadeUpDownClass } from './scroll-fade'

// A box that scrolls down in a window, a popover or a panel: where there is more below, its end fades out, above whatever
// stays under it, and what comes last is whole once it is reached. What goes under a head above it is the head's
// (lib/scrolledUnder); `both`: there is none, and the start fades out as well.
export function ScrollDown({
  as: As = 'div',
  both = false,
  className,
  ref,
  ...props
}: Omit<ComponentProps<'div'>, 'ref'> & { as?: 'div' | 'ul' | 'nav'; both?: boolean; ref?: Ref<HTMLElement> }) {
  const Tag = As as 'div'
  const stop = useRef<(() => void) | undefined>(undefined)
  const take = useCallback(
    (el: HTMLElement | null) => {
      stop.current?.()
      stop.current = el ? fadesDown(el) : undefined
      give(ref, el)
    },
    [ref],
  )
  return <Tag ref={take} className={cn(both ? scrollFadeUpDownClass : scrollFadeDownClass, className)} {...props} />
}
