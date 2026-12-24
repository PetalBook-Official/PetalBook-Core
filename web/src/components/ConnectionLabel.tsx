import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { useBarPresence } from '@/components/ui/floating-bar'
import { tcn } from '@/i18n/connection'
import { awayNotice } from '@/lib/awayNotice'
import { connectionLabel, longLoading } from '@/lib/connectionWatch'

// Between it and the messages above it.
const GAP = 8

// What is said about the connection (lib/connectionLabel), at the bottom of the window over whatever page is open: it
// takes no room from the page, and nothing moves when it comes and goes. On a phone it stands at the left, beside the
// quick-capture button; it is lifted above a floating bar as the toasts are (index.css).
export function ConnectionLabel() {
  const label = useSyncExternalStore(connectionLabel.subscribe, connectionLabel.get)
  const long = useSyncExternalStore(longLoading.subscribe, longLoading.get)
  // While the page says that PetalBook cannot be reached, this is not seen to say it a second time. A screen reader
  // still hears it from here, and only from here.
  const said = useSyncExternalStore(awayNotice.subscribe, awayNotice.said)
  const [hidden, setHidden] = useState(said)
  // (What it was at last holds while the bar goes.)
  if (label === 'away' && hidden !== said) setHidden(said)
  // That it cannot be reached says more than that something takes long; that something takes long, with its button,
  // says more than that the line is slow, and than what the page says already.
  const what: keyof typeof tcn.label | null =
    (label === 'away' && !(said && long)) || label === 'unstable' ? label : long ? 'loading' : label
  const bar = useBarPresence(what !== null, what)
  const quiet = bar.last === 'away' && (label === 'away' ? said : hidden)
  // The messages stand above it (index.css), by its height as it is: its words may take two lines.
  const box = useRef<HTMLDivElement>(null)
  const seen = bar.render && !quiet
  useLayoutEffect(() => {
    const el = box.current
    if (!seen || !el) return
    const root = document.documentElement
    const say = () => root.style.setProperty('--label-room', `${el.offsetHeight + GAP}px`)
    say()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say)
    sized?.observe(el)
    return () => {
      sized?.disconnect()
      root.style.removeProperty('--label-room')
    }
  }, [seen])
  return (
    // The region is always there: a screen reader reads what appears in one it already knows.
    <div
      ref={box}
      role="status"
      data-quiet={quiet || undefined}
      className={cn(
        'pb-connection pointer-events-none fixed left-[calc(1rem+var(--safe-left))] z-40 transition-opacity duration-fast motion-reduce:transition-none print:hidden md:inset-x-0 md:mx-auto md:w-max',
        quiet && 'opacity-0',
      )}
    >
      {bar.render && bar.last && (
        <div
          data-state={bar.state}
          inert={bar.state === 'closed'}
          data-connection={bar.last}
          className={cn(
            'pb-bar flex max-w-[calc(100vw-6rem)] items-center gap-2 rounded-lg border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-lg md:max-w-md',
            !quiet && 'pointer-events-auto',
          )}
        >
          <span>{tcn.label[bar.last]}</span>
          {bar.last === 'loading' && (
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => void longLoading.retry()}>
              {tcn.tryAgain}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
