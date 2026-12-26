// An e-mail address in a row. Where there is not room for it, what is left out is in the middle: it keeps its start and
// its domain, and only of a domain that is too long by itself, its end. It is measured, so that the two halves meet at
// the mark with no room between them.

import { useLayoutEffect, useRef, useState } from 'react'
import { Mail } from 'lucide-react'

// What stays of the start where the domain is too long by itself.
const START = 4
const MARK = '…'

// The largest number from `low` to `high` that fits, or `low - 1`.
function most(low: number, high: number, fits: (n: number) => boolean) {
  while (low <= high) {
    const n = (low + high) >> 1
    if (fits(n)) low = n + 1
    else high = n - 1
  }
  return high
}

// What of `value` is drawn where `measure` must stay within `width`.
export function fitAddress(value: string, width: number, measure: (text: string) => number): string {
  if (measure(value) <= width) return value
  const at = value.lastIndexOf('@')
  const domain = value.slice(at)
  const fits = (text: string) => measure(text) <= width
  // The domain whole, with as much of the start as then has room, however little.
  const start = most(1, at - 1, (n) => fits(value.slice(0, n) + MARK + domain))
  if (start >= 1) return value.slice(0, start) + MARK + domain
  const head = value.slice(0, START) + MARK
  const end = most(1, value.length - START - 1, (n) => fits(head + value.slice(-n)))
  return end > 0 ? head + value.slice(-end) : head
}

export function Address({ value, className = '' }: { value: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState({ of: value, shown: value })
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const fit = () => {
      // Not laid out: the whole of it.
      const draw = el.clientWidth > 0 ? document.createElement('canvas').getContext('2d') : null
      if (!draw) return
      const { fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(el)
      draw.font = `${fontWeight} ${fontSize} ${fontFamily}`
      if (letterSpacing !== 'normal') draw.letterSpacing = letterSpacing
      setCut({ of: value, shown: fitAddress(value, el.clientWidth, (text) => draw.measureText(text).width) })
    }
    fit()
    const sizes = new ResizeObserver(fit)
    sizes.observe(el)
    // The font may arrive after the row.
    document.fonts?.addEventListener('loadingdone', fit)
    return () => {
      sizes.disconnect()
      document.fonts?.removeEventListener('loadingdone', fit)
    }
  }, [value])
  const shown = cut.of === value ? cut.shown : value
  return (
    <span
      ref={box}
      className={`relative block min-w-0 overflow-hidden whitespace-nowrap contain-inline-size ${className}`}
      title={value}
    >
      {shown === value ? (
        value
      ) : (
        <>
          <span aria-hidden="true">{shown}</span>
          <span className="sr-only">{value}</span>
        </>
      )}
    </span>
  )
}

// What stands where a person's picture does, for an address.
export function AddressMark() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
      <Mail aria-hidden="true" className="size-4 text-muted-foreground" />
    </span>
  )
}
