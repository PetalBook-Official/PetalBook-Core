import { absoluteDay } from '@/components/admin/home/format'
import type { Mark } from './marks'
import { Swatch } from './Swatch'

export interface Figure {
  name: string
  value: string
  mark?: Mark
}

// A day's date and all its figures: the parts, then under a line what sums them.
export function DayFigures({ day, parts, totals }: { day: string; parts: Figure[]; totals?: Figure[] }) {
  const line = ({ name, value, mark }: Figure) => (
    <div key={name} className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {mark ? <Swatch color={mark.color} pattern={mark.pattern} /> : null}
        {name}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  )
  return (
    <>
      <div className="mb-1 font-medium">{absoluteDay(day)}</div>
      {parts.map(line)}
      {totals && <div className="mt-1 border-t pt-1">{totals.map(line)}</div>}
    </>
  )
}
