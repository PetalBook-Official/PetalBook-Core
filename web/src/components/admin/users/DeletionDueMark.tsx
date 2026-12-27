import { Badge } from '@/components/ui/badge'
import { absoluteTime } from '@/lib/time'
import { tda } from '@/i18n/deleteAccount'

// A person whose account waits to be deleted (docs/api.md, "Deleting your own account"), since they asked for it or
// Apple ended their only way in: a site administrator's lists carry when it happens. Read only: the person cancels it
// by signing in.
export function DeletionDueMark({ due, cause }: { due?: string; cause?: 'apple' }) {
  if (!due) return null
  const when = absoluteTime(due)
  const title = cause === 'apple' ? tda.dueTitleApple(when) : tda.dueTitle(when)
  return (
    <Badge variant="outline" className="border-destructive/40 text-destructive" title={title} data-slot="deletion-due">
      {tda.dueMark}
      <span className="sr-only">{title}</span>
    </Badge>
  )
}
