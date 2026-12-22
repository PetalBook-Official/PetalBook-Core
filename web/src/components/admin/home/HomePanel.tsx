import { useAdminDashboard } from '@/api/admin'
import { ErrorState } from '@/components/common'
import { CardsSkeleton } from '@/components/skeletons'
import { tc } from '@/i18n/console'
import { Activity } from './Activity'
import { Attention } from './Attention'
import { Capacity } from './Capacity'
import { Growth } from './Growth'
import { KeyNumbers } from './KeyNumbers'
import { Masonry } from './Masonry'
import { Sensitive } from './Sensitive'
import { ServerState } from './ServerState'

// The administration's home. The key numbers run across the top; under them the cards (what needs attention, the recent
// sensitive actions, capacity, growth, activity, for the site the server) are packed as a masonry: as many columns as fit at 28rem
// or more each (one on a phone, two on a tablet or a laptop, three on a very wide window), every card in the highest free
// spot, so the columns end near level and no part of the page is left empty at any width or aspect ratio. A card is never
// split. The order is the reading order: what needs acting on comes first, at the top left, and the sensitive actions
// follow it, so they are at the top of the second column where there are two.
export function HomePanel() {
  const q = useAdminDashboard()
  if (q.isPending)
    return (
      <div className="pb-late">
        <CardsSkeleton />
      </div>
    )
  if (q.isError || !q.data) return <ErrorState message={tc.dashboard.loadFailed} onRetry={() => void q.refetch()} />
  const d = q.data
  return (
    <div className="grid min-w-0 gap-6" data-slot="home" data-scope={d.scope}>
      <KeyNumbers data={d} />
      <Masonry className="-mb-6" data-slot="home-columns">
        <Attention data={d} />
        <Sensitive data={d} />
        <Capacity data={d} />
        <Growth data={d} />
        <Activity data={d} />
        <ServerState data={d} />
      </Masonry>
    </div>
  )
}
