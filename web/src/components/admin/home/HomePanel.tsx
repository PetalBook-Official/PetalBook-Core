import { useAdminDashboard } from '@/api/admin'
import { ErrorState, PageFallback } from '@/components/common'
import { tc } from '@/i18n/console'
import { Activity } from './Activity'
import { Attention } from './Attention'
import { Capacity } from './Capacity'
import { KeyNumbers } from './KeyNumbers'
import { Sensitive } from './Sensitive'
import { ServerState } from './ServerState'

// The administration's home. The key numbers run across the top; under them, on a wide page, two columns: on the left
// what needs acting on, then capacity and activity (the usage); on the right the recent sensitive actions and, for the
// site, the server. One column, in that same order, where the container is narrow.
export function HomePanel() {
  const q = useAdminDashboard()
  if (q.isPending) return <PageFallback />
  if (q.isError || !q.data) return <ErrorState message={tc.dashboard.loadFailed} onRetry={() => void q.refetch()} />
  const d = q.data
  // The second column is there only when something is in it: otherwise the main column takes the page.
  const side = Boolean(d.sensitive || d.server)
  return (
    <div className="grid min-w-0 gap-6" data-slot="home" data-scope={d.scope}>
      <KeyNumbers data={d} />
      <div
        className={`grid min-w-0 grid-cols-1 items-start gap-6 ${side ? '@min-[56rem]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]' : ''}`}
        data-slot="home-columns"
      >
        <div className="grid min-w-0 gap-6" data-slot="home-main">
          <Attention data={d} />
          <Capacity data={d} />
          <Activity data={d} />
        </div>
        {side && (
          <div className="grid min-w-0 gap-6" data-slot="home-side">
            <Sensitive data={d} />
            <ServerState data={d} />
          </div>
        )}
      </div>
    </div>
  )
}
