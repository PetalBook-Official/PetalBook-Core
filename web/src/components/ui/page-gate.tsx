import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { QueryClientContext, useQueryClient } from '@tanstack/react-query'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Waiting } from '@/components/ui/arrive'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { PageShown } from '@/components/ui/page-shown'
import { readingClient } from '@/lib/readingClient'

// A page that appears as a whole (docs/design/motion.md, "A page as a whole"): its code and the first answer of every
// part are waited for behind one placeholder, then it fades in once. The page is drawn from the start, unseen, so its
// parts ask for what they need; nothing in a section has to say what that is. Waiting is what such a page shows while it
// waits (a placeholder of any kind, the mark of code that has not arrived) and a first read of its own that runs: one
// that a part of the page asked for, not the sidebar or anything else around it. A read that
// failed has ended: its part says so in its place. Opened once, the page stays: reading again changes nothing here.

// The placeholder shows after this, and then stays this long at least, so nothing flashes.
const LATE_MS = 200
const HOLD_MS = 300
// After this what is there is shown, and what is still late keeps its own placeholder.
const GIVE_UP_MS = 3000

const PLACEHOLDERS = '[data-placeholder], [data-skeleton], [data-slot="skeleton"], [data-slot="code-wait"]'

export function PageGate({ children, waiting }: { children: ReactNode; waiting: ReactNode }) {
  const qc = useQueryClient()
  // What the parts of this page read, as they say it themselves by reading through a client of the page's own.
  const [own] = useState(() => new Set<string>())
  const reading = useMemo(() => readingClient(qc, (hash) => own.add(hash)), [qc, own])
  const content = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // It was waited for: it comes with a fade. A page that is there at once is simply drawn.
  const waited = useRef(false)

  useEffect(() => {
    if (open) return
    const el = content.current!
    const busy = () =>
      el.querySelector(PLACEHOLDERS) !== null ||
      qc.isFetching({
        predicate: (q) => own.has(q.queryHash) && q.state.data === undefined && q.getObserversCount() > 0,
      }) > 0
    // After the effects of the parts, which have asked for what they need by now.
    if (!busy()) {
      setOpen(true)
      return
    }
    waited.current = true
    const began = performance.now()
    let timer: number | undefined
    const reveal = () => setOpen(true)
    // An answer and what it asks for next are a render apart: looked at once things are quiet.
    const look = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (busy()) return
        const seen = performance.now() - began - LATE_MS
        timer = window.setTimeout(reveal, seen < 0 ? 0 : Math.max(0, HOLD_MS - seen))
      }, 16)
    }
    const changes = new MutationObserver(look)
    changes.observe(el, { childList: true, subtree: true })
    const answers = qc.getQueryCache().subscribe(look)
    const late = window.setTimeout(reveal, GIVE_UP_MS)
    look()
    return () => {
      changes.disconnect()
      answers()
      window.clearTimeout(timer)
      window.clearTimeout(late)
    }
  }, [open, qc, own])

  useLayoutEffect(() => {
    const el = content.current
    if (!open || !waited.current || !el) return
    // What moved while it was unseen (rows, a part that opened) is at its end: the page has one fade and is still.
    for (const a of el.getAnimations?.({ subtree: true }) ?? []) {
      if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish()
    }
    if (motionOk()) flow(el, { opacity: 0 }, { ms: MS.base, ease: EASE.enter })
  }, [open])

  return (
    <div data-slot="page-gate" data-state={open ? 'open' : 'waiting'} className={open ? undefined : GATE}>
      {!open && (
        <div className="pb-late" style={{ '--pb-late': `${LATE_MS}ms` } as CSSProperties}>
          {/* Not a placeholder of the motion itself: the page has its own fade, and nothing below it moves. */}
          <Waiting.Provider value>{waiting}</Waiting.Provider>
        </div>
      )}
      {/* Unseen it takes no room and no press; it has its real width, so it is laid out as it will be. */}
      <div ref={content} className={open ? undefined : UNSEEN}>
        <PageShown.Provider value={open}>
          <QueryClientContext.Provider value={reading}>
            <ErrorBoundary>{children}</ErrorBoundary>
          </QueryClientContext.Provider>
        </PageShown.Provider>
      </div>
    </div>
  )
}
const GATE = 'relative overflow-clip'
const UNSEEN = 'invisible absolute inset-x-0 top-0'
