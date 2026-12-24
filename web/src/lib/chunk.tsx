import { useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import { readAhead } from './staleChunk'

interface Connection {
  saveData?: boolean
  effectiveType?: string
}

// Whether this connection can spare a read nobody asked for yet: not one that says it is saving data or is as slow as 2g.
// There a chunk is read when it is asked for.
function mayReadAhead(): boolean {
  if (navigator.onLine === false) return false
  const c = (navigator as { connection?: Connection }).connection
  if (!c) return true
  return c.saveData !== true && !/(^|-)2g$/.test(c.effectiveType ?? '')
}

// Marks what stands in while the code of a part has not arrived (lib/appReady).
export function CodeWait({ shape }: { shape?: ReactNode }) {
  return (
    <>
      <span hidden data-slot="code-wait" />
      {shape}
    </>
  )
}

// A part of the app that is read when it is first shown, with what stands in its place meanwhile (`waiting`). It is
// React.lazy without Suspense, for three reasons: a move to a page is made at once, where a page that suspends leaves
// the old one on screen until its code is there; React holds back what follows a fallback for 300 ms, however quick
// the answer; and code that was read before is drawn at once. A read that failed goes to the error boundary, and is made
// again by its retry; after a deploy the page is loaded again for it, once (lib/staleChunk).
//
// `ahead` reads it before anyone asks for it (a pointer reaches a way in): once, and never on a connection that should
// not. One that fails says and does nothing, and is made again when the part is asked for.
export function chunk<P extends object>(read: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null
  let ahead = false
  const told = new Set<() => void>()
  const load = () =>
    read().then((m) => {
      // Nothing at all while the page is being reloaded for a build that is gone (lib/staleChunk).
      ready = (m as typeof m | undefined)?.default ?? null
      told.forEach((f) => f())
      return ready
    })
  const subscribe = (f: () => void) => {
    told.add(f)
    return () => void told.delete(f)
  }
  function Chunk({ waiting = null, ...props }: P & { waiting?: ReactNode }) {
    const [Part, setPart] = useState(() => ready)
    useEffect(() => {
      if (Part) return
      let on = true
      load().then(
        (part) => {
          if (on && part) setPart(() => part)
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
    return Part ? <Part {...(props as unknown as P)} /> : <CodeWait shape={waiting} />
  }
  Chunk.ready = () => ready
  Chunk.ahead = () => {
    if (ahead || ready || !mayReadAhead()) return
    ahead = true
    void readAhead(load).then(() => void (ahead = false))
  }
  // Whether it can be drawn at once; it is read ahead where it is `wanted` and cannot.
  Chunk.useReady = (wanted: boolean) => {
    useEffect(() => {
      if (wanted) Chunk.ahead()
    }, [wanted])
    return useSyncExternalStore(subscribe, () => ready !== null)
  }
  return Chunk
}
