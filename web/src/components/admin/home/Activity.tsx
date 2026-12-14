import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { HomeCard } from './HomeCard'
import { TrendChart } from './TrendChart'

const td = tc.dashboard.activity

const plain = (n: number) => String(n)

// Is the server used: the people who were active and the changes saved each day for 30 days. (What yesterday and the last
// week came to are among the key numbers above.) The counting began on some day: before it a day has no value, never a zero.
export function Activity({ data }: { data: Dashboard }) {
  const a = data.activity
  if (!a) return null
  const counted = a.activePeople.some((v) => v !== null) || a.edits.some((v) => v !== null)
  return (
    <HomeCard id="home-activity" slot="home-activity" title={td.title} help={<p>{td.editsHelp}</p>}>
      {counted ? (
        <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-5 @min-[36rem]/body:grid-cols-2" data-slot="chart-row">
          <TrendChart
            slot="activePeople"
            title={td.activePeople}
            days={a.days}
            values={a.activePeople}
            format={plain}
          />
          <TrendChart slot="edits" title={td.edits} days={a.days} values={a.edits} format={plain} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-slot="activity-empty">
          {td.empty}
        </p>
      )}
    </HomeCard>
  )
}
