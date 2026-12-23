import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { tc } from '@/i18n/console'

// What is on the page stays: the newer figures could not be read.
export function RefreshFailed({
  message,
  fetching,
  attempt,
  onRetry,
}: {
  // '' while nothing failed.
  message: string
  fetching: boolean
  attempt: number
  onRetry: () => void
}) {
  return (
    <FormNotice stale={fetching} attempt={attempt}>
      {message ? (
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span>{message}</span>
          <Button type="button" variant="outline" className="text-foreground" onClick={onRetry}>
            {tc.table.retry}
          </Button>
        </span>
      ) : (
        ''
      )}
    </FormNotice>
  )
}
