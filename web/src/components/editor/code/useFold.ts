import { useLayoutEffect, useRef } from 'react'
import { EASE, flow, motionOk, MS, ROOM } from '@/lib/motion'

// The code of a diagram opens and closes. It is where the editor keeps the text, so it is always the same element, and
// `hidden` while it is shut: only its room is moved. Returns the ref of the element.
export function useFold(shown: boolean) {
  const ref = useRef<HTMLPreElement>(null)
  const was = useRef(shown)
  const motion = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || was.current === shown) return
    was.current = shown
    if (!motionOk()) return
    // Seen until it is shut. (`hidden` wins over anything less.)
    el.style.setProperty('display', 'block', 'important')
    const midway = motion.current && el.offsetHeight
    motion.current?.cancel()
    const full = el.offsetHeight
    const { paddingTop, paddingBottom } = getComputedStyle(el)
    const at = (height: number) => {
      const part = full ? height / full : 0
      return {
        height: `${height}px`,
        paddingTop: `${parseFloat(paddingTop) * part}px`,
        paddingBottom: `${parseFloat(paddingBottom) * part}px`,
        opacity: part,
        overflow: 'hidden',
        boxSizing: 'border-box' as const,
      }
    }
    const from = midway ?? (shown ? 0 : full)
    const m = flow(el, [at(from), at(shown ? full : 0)], { ms: shown ? MS.base : MS.fast, ease: EASE.move })
    m.id = ROOM
    motion.current = m
    m.onfinish = () => {
      if (motion.current !== m) return
      motion.current = null
      el.style.removeProperty('display')
    }
  }, [shown])
  useLayoutEffect(() => () => motion.current?.cancel(), [])
  return ref
}
