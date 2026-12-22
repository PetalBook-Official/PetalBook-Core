import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

// A part of the app that is read when it is first shown, with what stands in its place meanwhile (`waiting`). It is
// React.lazy without Suspense, for three reasons: a move to a page is made at once, where a page that suspends leaves
// the old one on screen until its code is there; React holds back what follows a fallback for 300 ms, however quick
// the answer; and code that was read before is drawn at once. A read that failed goes to the error boundary, and is made
// again by its retry.
export function chunk<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null
  return function Chunk({ waiting = null, ...props }: P & { waiting?: ReactNode }) {
    const [Part, setPart] = useState(() => ready)
    useEffect(() => {
      if (Part) return
      let on = true
      load().then(
        (m) => {
          ready = m.default
          if (on) setPart(() => m.default)
        },
        (e: unknown) => {
          if (on)
            setPart(() => {
              throw e
            })
        },
      )
      return () => {
        on = false
      }
    }, [Part])
    return Part ? <Part {...(props as unknown as P)} /> : waiting
  }
}
