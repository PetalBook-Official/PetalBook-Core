import { useEffect, type RefObject } from 'react'

// How someone is shown that a row of buttons can be swiped sideways, when there is no scrollbar to say so:
//
// - the fade at the end where it goes on (useScrollFade). The buttons are not spread so that one is cut by the edge:
//   they lie side by side, and any spreading would cost a whole one on a phone;
// - the first few times the row comes up, it slides a little way and back by itself, until the person has swiped
//   it once (remembered in this browser).

export const SWIPE_HINT_KEY = 'pb.bar.swipe'
// How many times the row moves by itself at most.
const NUDGES = 3
const read = (): string | null => {
  try {
    return localStorage.getItem(SWIPE_HINT_KEY)
  } catch {
    // (Nothing can be remembered: not shown at all, or it would be shown every time.)
    return 'done'
  }
}
const write = (v: string) => {
  try {
    localStorage.setItem(SWIPE_HINT_KEY, v)
  } catch {
    // Not stored.
  }
}

// `up`: the row is seen.
export function useSwipeHint(ref: RefObject<HTMLElement | null>, up: boolean) {
  useEffect(() => {
    const el = ref.current
    if (!el || !up) return
    // A finger moved on the row: the person knows.
    const swiped = () => write('done')
    el.addEventListener('touchmove', swiped, { passive: true, once: true })

    const timers: ReturnType<typeof setTimeout>[] = []
    const seen = read()
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (seen !== 'done' && !still) {
      const shown = Number(seen) || 0
      timers.push(
        setTimeout(() => {
          if (typeof el.scrollTo !== 'function') return
          if (el.scrollWidth - el.clientWidth < 8 || el.scrollLeft > 0) return
          write(shown + 1 >= NUDGES ? 'done' : String(shown + 1))
          el.scrollTo({ left: Math.min(72, el.scrollWidth - el.clientWidth), behavior: 'smooth' })
          timers.push(setTimeout(() => el.scrollTo({ left: 0, behavior: 'smooth' }), 650))
        }, 500),
      )
    }
    return () => {
      el.removeEventListener('touchmove', swiped)
      timers.forEach(clearTimeout)
    }
  }, [ref, up])
}
