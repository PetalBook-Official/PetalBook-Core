import { Button } from '@/components/ui/button'
import { tc } from '@/i18n/console'

// A statistics page that could not be read, with one way to try again.
export function ReadFailed({ message, onRetry, slot }: { message: string; onRetry: () => void; slot: string }) {
  return (
    <div data-slot={slot} className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
      <p>{message}</p>
      <Button type="button" variant="outline" className="mt-3" onClick={onRetry}>
        {tc.table.retry}
      </Button>
    </div>
  )
}
