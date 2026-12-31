import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { CloudOff, Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { apiErrorText } from '@/i18n/apiErrors'
import { tryAgain } from '@/lib/tryAgain'
import { cn } from 'cn'
import { ApiError, isNewer } from '@/api/client'
import { connection } from '@/api/exchange'
import { LargeLogo } from '@/components/brand/Logo'
import { Button } from '@/components/ui/button'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tcl } from '@/i18n/clients'
import { ownClientName, webBuild } from '@/lib/clientInfo'
import { tcn } from '@/i18n/connection'
import { useSystemOffline } from '@/hooks/use-system-offline'
import { offlineBarHere } from '@/lib/offlineBar'
import { awayNotice } from '@/lib/awayNotice'
import type { AwayCause } from '@/lib/connection'
import { isLost } from '@/lib/failure'

export function PageFallback() {
  return (
    <div
      data-slot="page-fallback"
      className="mx-auto w-full max-w-[39rem] space-y-4 px-4 py-10"
      aria-busy="true"
      {...usePlaceholder()}
    >
      <Waiting.Provider value>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="mt-8 h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </Waiting.Provider>
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={`size-4 animate-spin ${className ?? ''}`} />
}

// The room a failure takes. `screen`: nothing else is there at all. `page`: in place of a page that could not be
// read, under its bar. `list`: in place of what a page lists. `part`: a panel, a dialog, a section among others.
type Place = 'screen' | 'page' | 'list' | 'part'

const PLACE: Record<Place, string> = {
  // Lowest heights only: large text and a low window scroll.
  screen: 'min-h-svh gap-6 py-8',
  page: 'min-h-[calc(100svh-var(--topbar-h)-var(--bottom-inset)-1rem)] gap-5 py-6',
  // Down to the foot of the window, less the column's own padding: the middle is then about that of a page.
  list: 'min-h-[calc(100svh-var(--above,4.5rem)-var(--bottom-inset)-2rem)] gap-5 py-8',
  part: 'gap-4 py-16',
}
// How long the notice stays as it was after the connection is back, for what failed to be asked again.
const RETURNING_MS = 1000

// The reason why PetalBook cannot be reached, while that is why this failed: nothing was thrown, or a read got no
// answer. A refusal or a fault that is on screen meanwhile is its own reason.
function useAway(error: unknown): AwayCause | null {
  useSyncExternalStore(connection.subscribe, () => `${connection.state()} ${connection.cause()}`)
  const cause = connection.cause()
  const lost = isLost(error)
  const away = cause !== null && (error === undefined || error === null || lost) ? cause : null
  // The connection is back one frame before what failed is on its way again: the notice does not change in between.
  const [held, setHeld] = useState<AwayCause | null>(null)
  if (away && held !== away) setHeld(away)
  const returning = !away && cause === null && lost && held !== null
  useEffect(() => {
    if (!returning) return
    const timer = setTimeout(() => setHeld(null), RETURNING_MS)
    return () => clearTimeout(timer)
  }, [returning])
  return away ?? (returning ? held : null)
}

export function ErrorState({
  message,
  onRetry,
  error,
  place = 'part',
  more,
  elsewhere,
}: {
  message: string
  onRetry?: () => void
  // What was thrown, which every caller passes on (errorState.test): one that is not the server's or the network's
  // answer is a fault of the interface (lib/appReady).
  error?: unknown
  place?: Place
  // Another way on than trying again, for a failure that is not the connection's.
  more?: ReactNode
  // Somewhere else to go, whatever failed.
  elsewhere?: ReactNode
}) {
  const away = useAway(error)
  const offline = useSystemOffline()
  const unanswered = away === 'none'
  const reason = away && tcn.reach[unanswered && offline && place !== 'screen' ? 'offline' : away]
  // Under the bar at the top of the window, which says that there is no connection and why, this says what it means here
  // (from the first moment: the bar is there within two seconds). In a dialog, which may cover the bar, it says it all.
  const box = useRef<HTMLDivElement>(null)
  const here = useSyncExternalStore(offlineBarHere.subscribe, offlineBarHere.get)
  const [covering, setCovering] = useState(false)
  useLayoutEffect(() => setCovering(!!box.current?.closest('[data-layer]')), [])
  const under = here && !covering && place !== 'screen' ? tcn.under[place === 'page' ? 'page' : 'part'] : null
  const title = reason && (under?.title ?? (place === 'screen' ? tcn.reach.none.title : reason.title))
  const body =
    reason &&
    (under?.body ??
      (unanswered && place === 'page' ? tcn.notKept : unanswered && place === 'screen' ? tcn.screen : reason.body))
  // A lost read's own text names the reason it had then.
  const stale = !away && isLost(error) && Object.values(tcn.reach).some((r) => message.includes(r.title))

  // The label at the bottom of the window is silent while this says it (lib/awayNotice).
  useEffect(() => (away && box.current ? awayNotice.watch(box.current) : undefined), [away])
  // What a list stands under differs from page to page.
  useLayoutEffect(() => {
    if (place !== 'list' || !box.current) return
    box.current.style.setProperty('--above', `${box.current.getBoundingClientRect().top + window.scrollY}px`)
  })

  const button = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  // Tries that reached nothing: the words come in again, so that the press is seen to have been answered.
  const [tries, setTries] = useState(0)
  const retry = async () => {
    if (connection.state() !== 'away') {
      connection.check(true)
      return onRetry?.()
    }
    // What is asked while nothing answers only fails again, and takes the notice away meanwhile.
    setBusy(true)
    const reached = await tryAgain()
    setBusy(false)
    if (reached) onRetry?.()
    else setTries((n) => n + 1)
  }

  // What a newer version of the app made is opened by an update alone.
  const newer = isNewer(error)
  const again = onRetry && !newer
  const Title = place === 'screen' ? 'h1' : place === 'part' ? 'p' : 'h2'
  const large = place !== 'part'
  // The whole window is never blank, not even for the first frames of a fade: this stands at once in the place of the wait.
  const whole = place === 'screen'
  return (
    <div
      ref={box}
      data-slot="error-state"
      data-stands={whole ? 'all' : undefined}
      data-fault={(error !== undefined && error !== null && !(error instanceof ApiError)) || undefined}
      className={cn(
        'box-border flex flex-col items-center justify-center px-4 text-center',
        PLACE[place],
        away && place === 'part' && 'py-8',
      )}
    >
      <div
        key={`${away !== null} ${tries}`}
        className={cn('flex flex-col items-center', (!whole || tries > 0) && 'pb-fade')}
      >
        {place === 'screen' ? (
          <LargeLogo className="mb-6 size-19" />
        ) : (
          away && (
            <CloudOff
              aria-hidden="true"
              strokeWidth={1.6}
              className={cn('text-muted-foreground', large ? 'mb-3 size-8' : 'mb-2 size-5')}
            />
          )
        )}
        {title ? (
          <>
            <Title
              className={cn('text-balance', place === 'screen' ? 'text-xl font-semibold' : 'font-semibold', {
                'text-sm font-medium': place === 'part',
              })}
            >
              {title}
            </Title>
            <p className="mt-1.5 max-w-xs text-sm text-balance text-muted-foreground">{body}</p>
          </>
        ) : (
          <p className="max-w-md text-sm text-muted-foreground">
            {newer ? apiErrorText('newer', {}) : stale ? tcn.part : message}
          </p>
        )}
      </div>
      {error instanceof ApiError && error.request && <RequestDetails error={error} number={error.request} />}
      {(again || (more && !away) || elsewhere) && (
        // Outside what is keyed above: the button that was pressed stays, with the focus.
        <div className={cn('flex flex-col items-center gap-3', !whole && 'pb-fade')}>
          {again && (
            <Button
              ref={button}
              variant="outline"
              size={large ? 'lg' : 'sm'}
              className={cn(large && 'px-5')}
              busy={busy ? t.common.loading : undefined}
              focusableWhenDisabled
              onClick={() => void retry()}
            >
              {t.list.retry}
            </Button>
          )}
          {!away && more}
          {elsewhere}
        </div>
      )}
    </div>
  )
}

// The server's number of the refused request, small, and what to hand to whoever looks into it: number, time, client,
// interface build, error. No address and no title of anything.
function RequestDetails({ error, number }: { error: ApiError; number: string }) {
  const words = tcl.request
  const copy = async () => {
    const lines = [
      [words.fields.number, number],
      [words.fields.time, new Date(error.at ?? Date.now()).toISOString()],
      [words.fields.client, ownClientName()],
      [words.fields.build, webBuild],
      [words.fields.error, t.fmt.note(error.code, String(error.status))],
    ]
    try {
      await navigator.clipboard.writeText(lines.map(([k, v]) => t.fmt.labeled(k, v)).join('\n'))
      toast.success(words.copied)
    } catch {
      toast.error(words.copyFailed)
    }
  }
  return (
    <div
      data-slot="error-request"
      className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
    >
      <span className="break-all select-all tabular-nums">{words.number(number)}</span>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => void copy()}>
        <Copy aria-hidden="true" />
        {words.copy}
      </Button>
    </div>
  )
}
