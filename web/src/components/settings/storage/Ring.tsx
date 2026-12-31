import type { ReactNode } from 'react'
import { cn } from 'cn'

// The kinds of what takes room as a ring, with the total in its middle. It is a picture: the rows say the same in words.

export interface Piece {
  id: string
  // A CSS color.
  color: string
  size: number
  // What is not taken: it has no percentage on it.
  rest?: boolean
}

// In the drawing's box of 200: the middle of the ring and how wide it is.
const RADIUS = 79
const WIDTH = 40
// Between two pieces, in hundredths of the way round; a piece is drawn at least this long.
const GAP = 0.7
const LEAST = 1.4
// A piece of at least this part has its percentage on it.
const ROOM = 0.08
const EASE =
  'transition-[stroke-dasharray,stroke-dashoffset,left,top,opacity] duration-slow ease-move motion-reduce:transition-none'

export function percent(size: number, total: number): string {
  const n = total > 0 ? (size / total) * 100 : 0
  return n > 0 && n < 1 ? '<1%' : `${Math.round(n)}%`
}

// Where each piece starts and how long it is, in hundredths: every one that has a size can be seen.
function places(pieces: readonly Piece[]) {
  const total = pieces.reduce((n, p) => n + p.size, 0)
  const some = pieces.filter((p) => p.size > 0)
  const small = some.filter((p) => (p.size / total) * 100 < LEAST)
  const rest = some.filter((p) => !small.includes(p)).reduce((n, p) => n + p.size, 0)
  let from = 0
  return pieces.map((p) => {
    const long = p.size === 0 ? 0 : small.includes(p) ? LEAST : ((100 - small.length * LEAST) * p.size) / rest
    const at = from
    from += long
    const gap = some.length > 1 ? GAP : 0
    return { ...p, at: at + gap / 2, long: Math.max(0, long - gap), part: total > 0 ? p.size / total : 0, total }
  })
}

/** `turning`: nothing is known yet. */
export function Ring({ pieces, turning, children }: { pieces: Piece[]; turning: boolean; children: ReactNode }) {
  const drawn = places(pieces)
  const several = drawn.filter((p) => p.size > 0).length > 1
  return (
    <div
      data-slot="storage-ring"
      data-turning={turning ? '' : undefined}
      className="relative size-42 shrink-0 @md:size-50"
    >
      <svg aria-hidden="true" viewBox="0 0 200 200" className="size-full -rotate-90 forced-colors:hidden">
        <circle
          cx="100"
          cy="100"
          r={RADIUS}
          fill="none"
          className={cn('stroke-muted', EASE)}
          strokeWidth={turning ? 8 : drawn.some((p) => p.size > 0) ? 0 : WIDTH}
        />
        {!turning &&
          drawn.map((p) => (
            <circle
              key={p.id}
              data-piece={p.id}
              data-size={p.size}
              cx="100"
              cy="100"
              r={RADIUS}
              fill="none"
              stroke={p.color}
              strokeWidth={WIDTH}
              pathLength={100}
              strokeDasharray={`${p.long} ${100 - p.long}`}
              strokeDashoffset={-p.at}
              className={EASE}
            />
          ))}
      </svg>
      {turning && (
        <svg
          aria-hidden="true"
          viewBox="0 0 200 200"
          className="absolute inset-0 size-full animate-spin [animation-duration:1.4s] motion-reduce:animate-none"
        >
          {/* Every color there is, whatever is known: it says only that the device is being looked through. */}
          {[1, 2, 3, 4, 5].map((n, i) => (
            <circle
              key={n}
              cx="100"
              cy="100"
              r={RADIUS}
              fill="none"
              stroke={`var(--storage-${n})`}
              strokeWidth="8"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="5 95"
              strokeDashoffset={-i * 5}
            />
          ))}
        </svg>
      )}
      {!turning &&
        drawn.map((p) => {
          const turn = ((p.at + p.long / 2) / 100) * 2 * Math.PI
          return (
            <span
              key={p.id}
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute -translate-1/2 text-[0.6875rem] font-semibold text-storage-ink tabular-nums forced-colors:hidden',
                EASE,
                several && !p.rest && p.part >= ROOM ? 'opacity-100' : 'opacity-0',
              )}
              style={{
                left: `${50 + (RADIUS / 2) * Math.sin(turn)}%`,
                top: `${50 - (RADIUS / 2) * Math.cos(turn)}%`,
              }}
            >
              {percent(p.size, p.total)}
            </span>
          )
        })}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">{children}</div>
    </div>
  )
}
