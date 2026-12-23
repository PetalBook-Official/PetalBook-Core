import { useSyncExternalStore } from 'react'
import { Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { connection } from '@/api/exchange'
import { Button } from '@/components/ui/button'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tcl } from '@/i18n/clients'
import { ownClientName, webBuild } from '@/lib/clientInfo'
import { tcn } from '@/i18n/connection'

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

export function ErrorState({
  message,
  onRetry,
  error,
}: {
  message: string
  onRetry?: () => void
  // What was thrown, which every caller passes on (errorState.test): one that is not the server's or the network's
  // answer is a fault of the interface (lib/appReady).
  error?: unknown
}) {
  // While PetalBook cannot be reached that is the reason, as the last look at the connection says it.
  useSyncExternalStore(connection.subscribe, () => `${connection.state()} ${connection.cause()}`)
  const cause = connection.cause()
  const reason = cause && tcn.whole(tcn.reach[cause].title, tcn.reach[cause].body)
  return (
    <div
      data-slot="error-state"
      data-fault={(error !== undefined && error !== null && !(error instanceof ApiError)) || undefined}
      className="flex flex-col items-center gap-3 px-4 py-16 text-center"
    >
      <div className="max-w-md space-y-1 text-sm text-muted-foreground">
        <p>{message}</p>
        {reason && !message.includes(reason) && <p>{reason}</p>}
      </div>
      {error instanceof ApiError && error.request && <RequestDetails error={error} number={error.request} />}
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            connection.check(true)
            onRetry()
          }}
        >
          {t.list.retry}
        </Button>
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
