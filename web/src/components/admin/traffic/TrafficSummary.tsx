import { Download, Eye, Image, Send } from 'lucide-react'
import type { PublishTraffic, TrafficNumbers } from '@/api/types'
import { StatTiles } from '@/components/stats/StatTiles'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'
import { changeWordsOf } from './words'

const words = tp.traffic

const TILES = [
  { metric: 'sent', label: words.sent, Icon: Send },
  { metric: 'views', label: words.views, Icon: Eye },
  { metric: 'pictures', label: words.pictures, Icon: Image },
  { metric: 'downloads', label: words.downloads, Icon: Download },
] as const

const value = (metric: keyof TrafficNumbers, n: number) => (metric === 'views' ? n.toLocaleString() : formatBytes(n))

// The period's figures as tiles, and how many sites sent something.
export function TrafficSummary({ data }: { data: PublishTraffic }) {
  const { total, period } = data
  return (
    <>
      <StatTiles
        slot="traffic-tile"
        tiles={TILES.map(({ metric, label, Icon }) => ({
          metric,
          label,
          Icon,
          value: value(metric, total.now[metric]),
          compare:
            total.before && period !== 'days30'
              ? {
                  now: total.now[metric],
                  before: total.before[metric],
                  underOne: words.underOne,
                  words: changeWordsOf(period),
                }
              : undefined,
        }))}
      />
      <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span data-slot="traffic-sites">{words.sites[period](total.sites)}</span>
        {period === 'today' && <span>{words.todayNote}</span>}
      </p>
    </>
  )
}
