import { useSyncExternalStore, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { ApiError } from '@/api/client'
import { connection } from '@/api/exchange'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'

export function PageFallback() {
  return (
    <div data-slot="page-fallback" className="mx-auto w-full max-w-[39rem] space-y-4 px-4 py-10" aria-busy="true">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="mt-8 h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  )
}

// Marks what stands in while the code of a screen has not arrived, the fallback of its Suspense (lib/appReady).
export function CodeWait({ shape }: { shape?: ReactNode }) {
  return (
    <>
      <span hidden data-slot="code-wait" />
      {shape}
    </>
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
  // What was thrown, where the error takes the whole screen: one that is not the server's or the network's answer is a
  // fault of the interface (lib/appReady).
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
