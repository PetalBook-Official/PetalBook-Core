// The traffic's words for the shared parts of the statistics pages (components/stats).

import type { TrafficPeriod } from '@/api/types'
import { absoluteDay } from '@/components/admin/home/format'
import type { ChangeWords } from '@/components/stats/change'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'

const words = tp.traffic

export const changeWordsOf = (period: Exclude<TrafficPeriod, 'days30'>): ChangeWords => ({
  than: words.than[period],
  nothingBefore: words.nothingBefore[period],
  same: words.same,
  more: words.more,
  less: words.less,
})

export const sparkSummary = (dates: string[]) => (peak: { index: number; value: number } | null) =>
  peak ? words.sparkSummary(absoluteDay(dates[peak.index] ?? ''), formatBytes(peak.value)) : words.sparkNothing
