import { cn } from 'cn'

// How far a job is, as a bar. `done` of `total` is what a screen reader is told; `share` (0 to 1) is what is drawn, where
// it is known more finely than that. The bar goes to its new length in a moment, and at once with less motion.
export function ProgressBar({
  done,
  total,
  share = total > 0 ? done / total : 0,
  label,
  bad = false,
  className,
}: {
  done: number
  total: number
  share?: number
  label?: string
  bad?: boolean
  className?: string
}) {
  const pct = Math.round(Math.min(1, Math.max(0, share)) * 100)
  return (
    <div
      className={cn('h-2 overflow-hidden rounded-full bg-muted', className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(total, 1)}
      aria-valuenow={done}
    >
      <div
        className={cn(
          'h-full transition-transform duration-base ease-move motion-reduce:transition-none',
          bad ? 'bg-destructive' : 'bg-primary',
        )}
        style={{ transform: `translateX(${pct - 100}%)` }}
      />
    </div>
  )
}
