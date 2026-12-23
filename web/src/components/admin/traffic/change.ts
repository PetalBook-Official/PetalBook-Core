// How a number of a period compares with the same number of days before it.

import { tp } from '@/i18n/publish'

export interface Change {
  direction: -1 | 0 | 1
  // "12%"; null where there was nothing before to take a share of.
  percent: string | null
}

export function changeOf(now: number, before: number): Change {
  const direction = now > before ? 1 : now < before ? -1 : 0
  if (before <= 0) return { direction, percent: null }
  const share = (Math.abs(now - before) / before) * 100
  const percent = direction !== 0 && share < 0.5 ? tp.traffic.underOne : `${Math.round(share).toLocaleString()}%`
  return { direction, percent }
}

export function changeWords({ direction, percent }: Change, period: keyof typeof tp.traffic.than): string {
  const w = tp.traffic
  const than = w.than[period]
  if (direction === 0) return w.same(than)
  if (percent === null) return w.nothingBefore[period]
  return direction > 0 ? w.more(percent, than) : w.less(percent, than)
}
