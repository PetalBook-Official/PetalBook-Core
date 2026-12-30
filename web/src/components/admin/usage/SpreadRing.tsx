import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Download, Search } from 'lucide-react'
import { PANEL } from '@/components/admin/Panel'
import type { Shape } from '@/components/stats/marks'
import { shareOf } from '@/components/stats/share'
import { Swatch } from '@/components/stats/Swatch'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tov } from '@/i18n/usageOverview'
import type { Part, VersionRow } from './spread'
import { spreadName } from './words'
import { ScrollDown } from '@/components/ui/scroll-down'

const words = tov.spread

export interface Slice extends Part {
  name: string
  value: number
}
// What is marked: a part of the ring, and the row of the list it was marked from.
interface Marked {
  part: string
  version?: string
}

// The ring, in a box of 180.
const MIDDLE = 90
const OUTER = 90
const INNER = 62

const point = (r: number, turn: number) => {
  const a = turn * 2 * Math.PI
  return `${(MIDDLE + r * Math.sin(a)).toFixed(3)} ${(MIDDLE - r * Math.cos(a)).toFixed(3)}`
}
const circle = (r: number, way: 0 | 1) =>
  `M ${point(r, 0)} A ${r} ${r} 0 1 ${way} ${point(r, 0.5)} A ${r} ${r} 0 1 ${way} ${point(r, 0)} Z`
// The piece of the ring from one turn to another, clockwise from the top. A whole ring is two circles, with no seam.
function arc(from: number, to: number): string {
  if (to - from >= 1) return `${circle(OUTER, 1)} ${circle(INNER, 0)}`
  const large = to - from > 0.5 ? 1 : 0
  return `M ${point(OUTER, from)} A ${OUTER} ${OUTER} 0 ${large} 1 ${point(OUTER, to)} L ${point(INNER, to)} A ${INNER} ${INNER} 0 ${large} 0 ${point(INNER, from)} Z`
}

// The shape over a part's color, drawn in the color of the card. It shows only where the style sheet says so.
function Pattern({ id, shape }: { id: string; shape: Shape }) {
  const turn = shape === 'falling' ? 'rotate(45)' : shape === 'rising' ? 'rotate(-45)' : undefined
  return (
    <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform={turn}>
      <g fill="var(--color-card)">
        {(shape === 'falling' || shape === 'rising') && <rect width="1.5" height="4" />}
        {shape === 'upright' && <rect x="2.5" width="1.5" height="4" />}
        {shape === 'level' && <rect y="2.5" width="4" height="1.5" />}
        {shape === 'grid' && <path d="M0 3h4v1H0zM3 0h1v4H3z" />}
        {shape === 'dots' && <circle cx="2" cy="2" r="1.1" />}
      </g>
    </pattern>
  )
}

// The place an arrow, Home or End leads to from `at` among `length`, or nothing for another key.
function keyed(key: string, at: number, length: number): number | undefined {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (at + 1) % length
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (at - 1 + length) % length
  if (key === 'Home') return 0
  if (key === 'End') return length - 1
}

// The state of one day as a ring with the total in the middle, and beside it every version with its number and share.
// Pointing at a part or a row, focusing or tapping it marks both and puts the figures in the middle.
export function SpreadRing({
  slices,
  rows,
  ranged,
  total,
  head,
  asOf,
  figure,
  onExport,
}: {
  slices: Slice[]
  rows: VersionRow[]
  ranged: boolean
  total: number
  // What is counted.
  head: string
  asOf: string
  figure: (n: number) => string
  onExport: (rows: VersionRow[]) => void
}) {
  const id = useId()
  const [marked, setMarked] = useState<Marked | null>(null)
  const [text, setText] = useState('')
  const [rowStop, setRowStop] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const drawn = useRef<(SVGPathElement | null)[]>([])

  const searched = rows.length >= 10
  const q = searched ? text.trim().toLowerCase() : ''
  const found = rows.filter((r) => spreadName(r.version).toLowerCase().includes(q))
  const slice = slices.find((s) => s.id === marked?.part)
  const row = rows.find((r) => r.version === marked?.version)
  const middle = row
    ? { name: spreadName(row.version), value: row.value }
    : slice && { name: slice.name, value: slice.value }
  // Where the one stop for Tab is, in the ring and in the list.
  const stop = Math.max(
    0,
    slices.findIndex((s) => s.id === marked?.part),
  )
  const tabRow = found.some((r) => r.version === rowStop) ? rowStop : found[0]?.version

  useEffect(() => {
    if (marked === null) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setMarked(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [marked])

  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || marked === null) return
    // Escape takes the mark off, and nothing around the ring closes with it.
    e.stopPropagation()
    e.preventDefault()
    setMarked(null)
  }
  const onSlice = (e: KeyboardEvent, i: number) => {
    const to = keyed(e.key, i, slices.length)
    if (to === undefined) return escape(e)
    e.preventDefault()
    drawn.current[to]?.focus()
  }
  const onRow = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = keyed(e.key, i, found.length)
    if (to === undefined) return escape(e)
    e.preventDefault()
    e.currentTarget.closest('ul')?.querySelectorAll('button')[to]?.focus()
  }
  const marking = (m: Marked) => ({
    onPointerEnter: () => setMarked(m),
    onPointerLeave: (e: ReactPointerEvent) => e.pointerType === 'mouse' && setMarked(null),
    onFocus: () => setMarked(m),
    onBlur: () => setMarked(null),
    onClick: () => setMarked(m),
  })
  // Where each piece starts, in turns.
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((n, s) => n + s.value, 0) / total)

  return (
    <section data-slot="usage-spread-ring" aria-labelledby={`${id}-title`} className={`@container/ring ${PANEL} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-medium">
            {words.ring}
          </h2>
          <p data-slot="usage-spread-asof" className="text-xs text-muted-foreground">
            {asOf}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={found.length === 0} onClick={() => onExport(found)}>
          <Download aria-hidden="true" />
          {tov.export}
        </Button>
      </div>
      <div ref={box} className="mt-3 flex flex-col items-center gap-4 @lg/ring:flex-row @lg/ring:items-start">
        <div className="relative size-45 shrink-0 @3xl/ring:mx-8">
          <svg viewBox="0 0 180 180" role="group" aria-label={`${words.ring}. ${words.ringKeys}`} className="size-full">
            <defs>
              {slices.map((s, i) =>
                s.mark.shape === 'solid' ? null : <Pattern key={s.id} id={`${id}-${i}`} shape={s.mark.shape} />,
              )}
              <mask id={`${id}-sweep`} maskUnits="userSpaceOnUse" x="0" y="0" width="180" height="180">
                <circle
                  cx={MIDDLE}
                  cy={MIDDLE}
                  r={(OUTER + INNER) / 2}
                  fill="none"
                  stroke="white"
                  strokeWidth={OUTER - INNER + 4}
                  pathLength={100}
                  strokeDasharray="100"
                  transform={`rotate(-90 ${MIDDLE} ${MIDDLE})`}
                  className="pb-sweep"
                />
              </mask>
            </defs>
            <g mask={`url(#${id}-sweep)`}>
              {slices.map((s, i) => {
                const d = arc(starts[i], starts[i] + s.value / total)
                return (
                  <g
                    key={s.id}
                    className={`transition-opacity duration-fast motion-reduce:transition-none ${slice && slice !== s ? 'opacity-35' : ''}`}
                  >
                    <path d={d} className={`pb-mark ${s.mark.fill}`} />
                    {s.mark.shape !== 'solid' && <path d={d} fill={`url(#${id}-${i})`} className="pb-shape-overlay" />}
                    <path
                      ref={(el) => {
                        drawn.current[i] = el
                      }}
                      d={d}
                      data-part={s.id}
                      role="img"
                      aria-label={words.part(s.name, figure(s.value), shareOf(s.value, total))}
                      tabIndex={i === stop ? 0 : -1}
                      onKeyDown={(e) => onSlice(e, i)}
                      {...marking({ part: s.id })}
                      // The gap between two pieces; the focused one has the focus color around it.
                      className="fill-transparent stroke-card stroke-[3] outline-none focus-visible:stroke-ring"
                    />
                  </g>
                )
              })}
            </g>
          </svg>
          <div
            data-slot="usage-spread-middle"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center"
          >
            <span className="text-2xl leading-tight font-semibold tabular-nums">
              {middle ? shareOf(middle.value, total) : total.toLocaleString()}
            </span>
            <span className="max-w-full truncate text-xs text-muted-foreground">
              {middle ? figure(middle.value) : head}
            </span>
            {middle && <span className="max-w-full truncate text-xs font-medium">{middle.name}</span>}
          </div>
        </div>
        <div data-slot="usage-spread-list" className="w-full min-w-0 flex-1">
          {searched && (
            <div className="relative mb-2">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label={words.searchVersions}
                placeholder={words.searchVersions}
                autoComplete="off"
                className="pl-8"
              />
            </div>
          )}
          <div aria-hidden="true" className="flex gap-2 border-b px-2 pb-1 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 pl-4.5">{tov.version}</span>
            <span className="w-14 shrink-0 text-right">{head}</span>
            <span className="w-11 shrink-0 text-right">{words.share}</span>
          </div>
          <ScrollDown data-slot="usage-spread-box" className="max-h-80">
            <ul aria-label={words.listTitle} className="py-1">
              {found.map((r, i) => (
                <li key={r.version}>
                  {ranged && r.where !== 'inside' && found[i - 1]?.where !== r.where && (
                    <p data-slot={`usage-spread-${r.where}`} className="px-2 pt-3 pb-1 text-xs text-muted-foreground">
                      {words[r.where]}
                    </p>
                  )}
                  <button
                    type="button"
                    data-version={r.version}
                    data-part={r.part.id}
                    data-marked={
                      (marked?.version ? marked.version === r.version : marked?.part === r.part.id) ? '' : undefined
                    }
                    aria-label={words.part(spreadName(r.version), figure(r.value), shareOf(r.value, total))}
                    tabIndex={r.version === tabRow ? 0 : -1}
                    onKeyDown={(e) => onRow(e, i)}
                    {...marking({ part: r.part.id, version: r.version })}
                    onFocus={() => {
                      setRowStop(r.version)
                      setMarked({ part: r.part.id, version: r.version })
                    }}
                    className={`flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm tabular-nums outline-none transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset motion-reduce:transition-none pointer-coarse:min-h-row data-marked:bg-muted ${ranged && r.where !== 'inside' ? 'text-muted-foreground' : ''}`}
                  >
                    <Swatch color={r.part.mark.color} />
                    <span className="min-w-0 flex-1 truncate" title={spreadName(r.version)}>
                      {spreadName(r.version)}
                    </span>
                    <span className="w-14 shrink-0 text-right">{r.value.toLocaleString()}</span>
                    <span className="w-11 shrink-0 text-right font-medium">{shareOf(r.value, total)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {found.length === 0 && <p className="px-2 pb-2 text-sm text-muted-foreground">{words.noVersion}</p>}
          </ScrollDown>
        </div>
      </div>
    </section>
  )
}
