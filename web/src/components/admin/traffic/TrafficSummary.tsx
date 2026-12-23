import { ArrowDown, ArrowUp, Download, Eye, Image, Minus, Send } from 'lucide-react'
import type { PublishTraffic, TrafficNumbers, TrafficPeriod } from '@/api/types'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'
import { PANEL } from '../Panel'
import { changeOf, changeWords } from './change'

const words = tp.traffic

const TILES = [
  { metric: 'sent', label: words.sent, Icon: Send },
  { metric: 'views', label: words.views, Icon: Eye },
  { metric: 'pictures', label: words.pictures, Icon: Image },
  { metric: 'downloads', label: words.downloads, Icon: Download },
] as const

const value = (metric: keyof TrafficNumbers, n: number) => (metric === 'views' ? n.toLocaleString() : formatBytes(n))

// How a figure compares with the period before, in words with an arrow. No color: more traffic is neither good nor bad.
function Compare({ now, before, period }: { now: number; before: number; period: Exclude<TrafficPeriod, 'days30'> }) {
  const change = changeOf(now, before)
  const Icon = change.direction > 0 ? ArrowUp : change.direction < 0 ? ArrowDown : Minus
  return (
    <p data-slot="tile-compare" className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0">{changeWords(change, words.than[period])}</span>
    </p>
  )
}

// The period's figures as tiles, and how many sites sent something.
export function TrafficSummary({ data }: { data: PublishTraffic }) {
  const { total, period } = data
  return (
    <>
      <div className="grid grid-cols-2 gap-2 @2xl/traffic:grid-cols-4 @2xl/traffic:gap-3">
        {TILES.map(({ metric, label, Icon }) => (
          <div key={metric} data-slot="traffic-tile" data-metric={metric} className={`${PANEL} p-3 sm:p-4`}>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0">{label}</span>
            </p>
            <p data-slot="tile-value" className="mt-1 text-2xl leading-tight font-semibold break-words tabular-nums">
              {value(metric, total.now[metric])}
            </p>
            {total.before && period !== 'days30' && (
              <Compare now={total.now[metric]} before={total.before[metric]} period={period} />
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        <span data-slot="traffic-sites">{words.sites[period](total.sites)}</span>
      </p>
      {period === 'today' && <p className="text-xs text-muted-foreground">{words.todayNote}</p>}
    </>
  )
}
