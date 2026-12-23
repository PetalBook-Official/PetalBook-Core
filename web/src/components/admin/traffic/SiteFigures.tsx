import type { PublishSiteTraffic } from '@/api/types'
import { PeriodFigures } from '@/components/stats/PeriodFigures'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'

const words = tp.traffic
const PERIODS = ['today', 'yesterday', 'days7', 'days30'] as const

// One site's figures of each period: in its drawer, and for its space's owner.
export function SiteFigures({ site }: { site: PublishSiteTraffic }) {
  return (
    <PeriodFigures
      slot="site-figures"
      periods={PERIODS.map((period) => ({
        id: period,
        title: words.drawer.periods[period],
        main: { label: words.sent, value: formatBytes(site[period].sent) },
        rows: (['views', 'pictures', 'downloads'] as const).map((m) => ({
          id: m,
          label: words[m],
          value: m === 'views' ? site[period][m].toLocaleString() : formatBytes(site[period][m]),
        })),
      }))}
    />
  )
}
