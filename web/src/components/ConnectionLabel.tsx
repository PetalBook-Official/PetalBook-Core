import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { useBarPresence } from '@/components/ui/floating-bar'
import { tcn } from '@/i18n/connection'
import { connectionLabel, longLoading } from '@/lib/connectionWatch'

// What is said about the connection (lib/connectionLabel), at the bottom of the window over whatever page is open: it
// takes no room from the page, and nothing moves when it comes and goes. On a phone it stands at the left, beside the
// quick-capture button; it is lifted above a floating bar as the toasts are (index.css).
export function ConnectionLabel() {
  const label = useSyncExternalStore(connectionLabel.subscribe, connectionLabel.get)
  const long = useSyncExternalStore(longLoading.subscribe, longLoading.get)
  // That it cannot be reached says more than that something takes long; that something takes long, with its button,
  // says more than that the line is slow.
  const what: keyof typeof tcn.label | null =
    label === 'away' || label === 'unstable' ? label : long ? 'loading' : label
  const bar = useBarPresence(what !== null, what)
  return (
    // The region is always there: a screen reader reads what appears in one it already knows.
    <div
      role="status"
      className="pb-connection pointer-events-none fixed left-[calc(1rem+var(--safe-left))] z-40 print:hidden md:inset-x-0 md:mx-auto md:w-max"
    >
      {bar.render && bar.last && (
        <div
          data-state={bar.state}
          inert={bar.state === 'closed'}
          data-connection={bar.last}
          className="pb-bar pointer-events-auto flex max-w-[calc(100vw-6rem)] items-center gap-2 rounded-lg border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-lg md:max-w-md"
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
