import { useAdminDaily } from '@/api/admin'
import type { AdminDaily } from '@/api/types'
import { ErrorState } from '@/components/common'
import { TableSkeleton } from '@/components/skeletons'
import { t } from '@/i18n'
import { SourceList } from './SourceList'
import { d } from './words'
import { CARD_EDGE } from '@/lib/density'

// Nothing the home page could show: every built-in interface is off (the way a fresh server starts, for privacy), no
// interface of our own is on, and there are no lines.
const nothingOn = (data: AdminDaily) =>
  data.providers.every((p) => !p.enabled) && data.apis.every((a) => !a.enabled) && data.lines.total === 0

// Everything that supplies the daily text of the server, in one list: the built-in interfaces, the administrators' own
// lines and the external interfaces. It is a chunk of its own, loaded by the administration.
export function DailySources() {
  const q = useAdminDaily()
  if (q.isPending) return <TableSkeleton rows={8} columns={4} chips={2} />
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={t.fmt.labeled(d.loadFailed, q.error.message)}
        onRetry={() => void q.refetch()}
      />
    )
  const data = q.data
  return (
    <div className="min-w-0 space-y-4" data-slot="admin-daily-sources">
      {nothingOn(data) && (
        <p
          role="note"
          data-slot="daily-off-hint"
          className={`rounded-lg border bg-muted/40 p-3 text-sm break-words text-muted-foreground ${CARD_EDGE}`}
        >
          {d.allOffHint}
        </p>
      )}
      <SourceList data={data} />
    </div>
  )
}
