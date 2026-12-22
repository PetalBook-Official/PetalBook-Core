import { Badge } from '@/components/ui/badge'
import { absoluteTime } from '@/lib/time'
import { tda } from '@/i18n/deleteAccount'

// A person who asked for their own account to be deleted (docs/api.md, "Deleting your own account"): a site
// administrator's lists carry when it happens. Read only: the person cancels it by signing in.
export function DeletionDueMark({ due }: { due?: string }) {
  if (!due) return null
  const when = absoluteTime(due)
  return (
    <Badge
      variant="outline"
      className="border-destructive/40 text-destructive"
      title={tda.dueTitle(when)}
      data-slot="deletion-due"
    >
      {tda.dueMark}
      <span className="sr-only">{tda.dueTitle(when)}</span>
    </Badge>
  )
}
