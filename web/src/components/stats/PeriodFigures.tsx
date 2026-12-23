export interface Figures {
  id: string
  title: string
  main: { label: string; value: string }
  rows: { id: string; label: string; value: string }[]
}

// The figures of one thing for each period, two to a line: in a drawer, or a narrow section.
export function PeriodFigures({ periods, slot }: { periods: Figures[]; slot: string }) {
  return (
    <div data-slot={slot} className="grid grid-cols-2 gap-2">
      {periods.map(({ id, title, main, rows }) => (
        <div key={id} data-period={id} className="min-w-0 rounded-lg border bg-card p-3">
          <h3 className="text-xs text-muted-foreground">{title}</h3>
          <p className="mt-0.5 text-lg leading-tight font-semibold break-words tabular-nums">
            <span className="sr-only">{main.label} </span>
            {main.value}
          </p>
          <dl className="mt-1 space-y-0.5 text-xs">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap justify-between gap-x-2">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className="tabular-nums">{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}
