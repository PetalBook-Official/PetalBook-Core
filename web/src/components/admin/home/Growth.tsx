import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { formatBytes } from '@/lib/bytes'
import { meterName, Measured, plain } from './Capacity'
import { HomeCard } from './HomeCard'
import { TrendChart } from './TrendChart'

const td = tc.dashboard.capacity

// How fast usage grows: storage, spaces and people over the last 30 days, and when it was last measured. It is the
// second half of the capacity, a card of its own so that no single card is taller than the columns can balance.
export function Growth({ data }: { data: Dashboard }) {
  const c = data.capacity
  if (!c?.series) return null
  return (
    <HomeCard id="home-growth" slot="home-growth" title={td.growth}>
      <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-5 @min-[36rem]/body:grid-cols-3" data-slot="chart-row">
        <TrendChart
          slot="bytes"
          title={td.growthOf(meterName('bytes'))}
          days={c.series.days}
          values={c.series.bytes}
          format={formatBytes}
        />
        <TrendChart
          slot="spaces"
          title={td.growthOf(meterName('spaces'))}
          days={c.series.days}
          values={c.series.spaces}
          format={plain}
        />
        <TrendChart
          slot="people"
          title={td.growthOf(meterName('people'))}
          days={c.series.days}
          values={c.series.people}
          format={plain}
        />
      </div>
      <Measured at={c.measuredAt} />
    </HomeCard>
  )
}
