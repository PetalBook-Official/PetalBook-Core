const W = 96
const H = 24

// The last 30 days of one thing as a small line: the drawing is decoration, the text says where the most was.
export function Sparkline({
  days,
  summary,
  className = '',
}: {
  days: number[]
  // What the drawing says, for who does not see it: the day of the most and its value, or that there was nothing.
  summary: (peak: { index: number; value: number } | null) => string
  className?: string
}) {
  const max = Math.max(0, ...days)
  const at = (v: number, i: number) =>
    `${((i / Math.max(1, days.length - 1)) * W).toFixed(1)},${(H - 2 - (max ? v / max : 0) * (H - 4)).toFixed(1)}`
  return (
    <span data-slot="spark" className={`block text-info ${className}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block h-6 w-full max-w-32"
      >
        <polyline
          points={days.map(at).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="sr-only">{summary(max > 0 ? { index: days.indexOf(max), value: max } : null)}</span>
    </span>
  )
}
