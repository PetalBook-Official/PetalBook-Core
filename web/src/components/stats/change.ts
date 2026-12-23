// How a number of a period compares with the same number of days before it.

export interface Change {
  direction: -1 | 0 | 1
  // "12%"; null where there was nothing before to take a share of.
  percent: string | null
}

// `underOne` is what is said of a change that would round to none.
export function changeOf(now: number, before: number, underOne: string): Change {
  const direction = now > before ? 1 : now < before ? -1 : 0
  if (before <= 0) return { direction, percent: null }
  const share = (Math.abs(now - before) / before) * 100
  const percent = direction !== 0 && share < 0.5 ? underOne : `${Math.round(share).toLocaleString()}%`
  return { direction, percent }
}

// The words of a change from one period before.
export interface ChangeWords {
  // What is compared with: "yesterday".
  than: string
  nothingBefore: string
  same: (than: string) => string
  more: (percent: string, than: string) => string
  less: (percent: string, than: string) => string
}

export function changeWords({ direction, percent }: Change, w: ChangeWords): string {
  if (direction === 0) return w.same(w.than)
  if (percent === null) return w.nothingBefore
  return direction > 0 ? w.more(percent, w.than) : w.less(percent, w.than)
}
