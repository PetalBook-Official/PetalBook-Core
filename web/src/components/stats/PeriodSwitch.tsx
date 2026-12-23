import { Segmented } from '@/components/ui/segmented'

export type Period = 'today' | 'days7' | 'days30'
const PERIODS: Period[] = ['today', 'days7', 'days30']

// Today, 7 or 30 days.
export function PeriodSwitch({
  label,
  names,
  value,
  onChange,
}: {
  label: string
  names: Record<Period, string>
  value: Period
  onChange: (p: Period) => void
}) {
  return (
    <Segmented
      label={label}
      value={value}
      onChange={(v) => onChange(v as Period)}
      options={PERIODS.map((p) => ({ value: p, label: names[p] }))}
      className="w-full sm:w-72"
    />
  )
}
