import type { ReactNode } from 'react'
import { useAdminDashboard } from '@/api/admin'
import { ErrorState } from '@/components/common'
import { CardsSkeleton } from '@/components/skeletons'
import { tc } from '@/i18n/console'
import { Attention } from './Attention'
import { LIST_ROWS } from './HomeCard'
import { KeyNumbers } from './KeyNumbers'
import { Limits } from './Limits'
import { marks } from './marks'
import { Sensitive } from './Sensitive'
import { ServerState } from './ServerState'
import { CARD_PAIRS, HOME_GAP } from './tileColumns'
import { Trends } from './Trends'

// The fewest sensitive actions beside a shorter list of limits.
const FEW = 3

// The administration's home, from the top: what needs acting on, the key numbers in one row of equal tiles, one chart of
// the last 30 days, and under it the cards in two columns of equal width, the cards of a row equally high. Each figure is
// there once. A card is absent when the person may not read it or when it has nothing to say; the last one of an odd
// number then takes both columns, so that no place stays empty.
export function HomePanel() {
  const q = useAdminDashboard()
  if (q.isPending) return <CardsSkeleton />
  if (q.isError || !q.data)
    return <ErrorState error={q.error} message={tc.dashboard.loadFailed} onRetry={() => void q.refetch()} />
  const d = q.data
  const limits = marks(d)
  const actions = d.sensitive !== undefined && d.sensitive.items.length > 0
  // The two lists stand side by side: the actions are as many as the limits, or a few.
  const rows = limits.length > 0 ? Math.min(LIST_ROWS, Math.max(FEW, limits.length)) : LIST_ROWS
  const cards: ReactNode[] = [
    limits.length > 0 && <Limits key="limits" data={d} rows={limits} />,
    actions && <Sensitive key="sensitive" data={d} rows={rows} />,
    d.server && <ServerState key="server" data={d} />,
  ].filter(Boolean)
  return (
    <div className={`grid min-w-0 ${HOME_GAP}`} data-slot="home" data-scope={d.scope}>
      <Attention data={d} />
      <KeyNumbers data={d} />
      <Trends data={d} />
      {cards.length > 0 && (
        <div className={`grid min-w-0 ${HOME_GAP} ${CARD_PAIRS}`} data-slot="home-cards">
          {cards}
        </div>
      )}
      {!actions && <Sensitive data={d} />}
    </div>
  )
}
