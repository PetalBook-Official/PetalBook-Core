import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import { toast } from 'sonner'
import { connection } from '@/api/exchange'
import { ErrorState } from '@/components/common'
import { tcn } from '@/i18n/connection'
import { clock } from './clock'
import { inShell } from './shell'
import { isChunkLoadError, readAhead, recoverIfGone, reloadKeepingWork } from './staleChunk'

interface Connection {
  saveData?: boolean
  effectiveType?: string
}

// Whether this connection can spare a read nobody asked for yet: not one that says it is saving data or is as slow as 2g.
// There a chunk is read when it is asked for.
export function mayReadAhead(): boolean {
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

// What lib/codeGate asks of a part before a move to it.
export interface ReadCode {
  ready: () => unknown
  // Reads it; a failure says and does nothing.
  quietly: () => Promise<void>
}

export interface Reading {
  waiting?: ReactNode
  // What stands in its place while no answer comes for it. Without it, a notice in a small box.
  unread?: (retry: () => void) => ReactNode
  // For what has no place in the page (a dialog): it is said in a message, and this takes the wish back.
  onUnread?: () => void
}

export const chunkPace = {
  // Silent for this long, the server is asked whether it is there at all.
  silent: 5_000,
  // After the connection came back, how long a read from before may still take.
  stuck: 10_000,
}

// A part of the app that is read when it is first shown, with what stands in its place meanwhile (`waiting`). It is
// React.lazy without Suspense, for three reasons: a move to a page is made at once, where a page that suspends leaves
// the old one on screen until its code is there; React holds back what follows a fallback for 300 ms, however quick
// the answer; and code that was read before is drawn at once.
//
// A read that failed: when the server does not answer, that is said in the part's place, and it is read again by itself
// when the connection is back, or by a press. When the server is there, the file is gone: after a deploy the page is
// loaded again for it, once (lib/staleChunk), and what fails even so goes to the error boundary.
//
// `ahead` reads it before anyone asks for it (a pointer reaches a way in): once, and never on a connection that should
// not. One that fails says and does nothing, and is made again when the part is asked for.
export function chunk<P extends object>(read: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null
  let ahead: Promise<void> | null = null
  const told = new Set<() => void>()
  const load = () =>
    read().then((m) => {
      ready = (m as typeof m | undefined)?.default ?? null
      told.forEach((f) => f())
      return ready
    })
  const subscribe = (f: () => void) => {
    told.add(f)
    return () => void told.delete(f)
  }
  function Chunk({ waiting = null, unread, onUnread, ...props }: P & Reading) {
    const [Part, setPart] = useState(() => ready)
    // Why it is not there: no answer, or one that is still waited for though others came since.
    const [lost, setLost] = useState<'away' | 'stuck' | null>(null)
    const [turn, setTurn] = useState(0)
    // It was on its way when the connection went.
    const cut = useRef(false)
    useEffect(() => {
      if (Part) return
      let on = true
      const timers: ReturnType<typeof setTimeout>[] = []
      const fail = (e: unknown) =>
        setPart(() => {
          throw e
        })
      load().then(
        (part) => {
          if (on && part) setPart(() => part)
        },
        async (e: unknown) => {
          cut.current = false
          const fate = isChunkLoadError(e) ? await recoverIfGone() : 'missing'
          if (!on || fate === 'reloading') return
          if (fate === 'missing') fail(e)
          else setLost('away')
        },
      )
      if (inShell()) return () => void (on = false)
      const since = clock.now()
      timers.push(setTimeout(() => connection.silent(true, since), chunkPace.silent))
      if (cut.current) timers.push(setTimeout(() => setLost('stuck'), chunkPace.stuck))
      const off = connection.subscribe(() => {
        if (connection.state() !== 'away') return
        cut.current = true
        setLost('away')
      })
      return () => {
        on = false
        off()
        timers.forEach(clearTimeout)
      }
    }, [Part, turn])
    const again = () => {
      setLost(null)
      setTurn((n) => n + 1)
    }
    useEffect(() => {
      if (Part || lost !== 'away' || onUnread) return
      // (Back already, between the answer and this.)
      const now = connection.state() === 'good' ? setTimeout(again) : undefined
      const off = connection.onBack(again)
      return () => {
        clearTimeout(now)
        off()
      }
    }, [Part, lost, onUnread])
    const gaveUp = useRef(false)
    useEffect(() => {
      if (Part || !lost || !onUnread || gaveUp.current) return
      gaveUp.current = true
      toast.error(tcn.reach[navigator.onLine === false ? 'offline' : (connection.cause() ?? 'none')].title, {
        id: 'part-unread',
        description: tcn.part,
      })
      onUnread()
    }, [Part, lost, onUnread])
    if (Part) return <Part {...(props as unknown as P)} />
    if (!lost || onUnread) return <CodeWait shape={waiting} />
    const retry = lost === 'stuck' ? () => reloadKeepingWork() : again
    return unread ? unread(retry) : <ErrorState message={tcn.part} error={null} onRetry={retry} />
  }
  Chunk.ready = () => ready
  Chunk.quietly = () => (ready ? Promise.resolve() : (ahead ??= readAhead(load).then(() => void (ahead = null))))
  Chunk.ahead = () => {
    if (!ready && mayReadAhead()) void Chunk.quietly()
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
