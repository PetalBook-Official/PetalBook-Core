import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from 'cn'

// The one slider of the app, over a few named stops: a real `<input type="range">` that is not seen, and a track and a
// thumb drawn under it. The thumb follows the finger between the stops and goes to the nearest one when it is let go;
// `onCommit` is said once then, and not while it moves. A screen reader hears the name of the slider and of the stop.

const KEYS: Record<string, (at: number, last: number) => number> = {
  ArrowLeft: (at) => at - 1,
  ArrowDown: (at) => at - 1,
  PageDown: (at) => at - 1,
  ArrowRight: (at) => at + 1,
  ArrowUp: (at) => at + 1,
  PageUp: (at) => at + 1,
  Home: () => 0,
  End: (_, last) => last,
}
// The thumb is 24 px, drawn and as the input has it: the two stay under each other along the whole way.
const THUMB =
  '[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none'
const MOVES = 'transition-[left,width] duration-base ease-move motion-reduce:transition-none'

export function Slider({
  label,
  stops,
  value,
  onCommit,
}: {
  label: string
  // The names of the stops, the smallest first: each stands over its place.
  stops: readonly string[]
  // The stop that is chosen.
  value: number
  onCommit: (stop: number) => void
}) {
  const last = stops.length - 1
  const within = (n: number) => Math.min(last, Math.max(0, n))
  // Where the thumb is while it is moved; null otherwise.
  const [moving, setMoving] = useState<{ at: number; key: boolean } | null>(null)
  const moved = useRef<number | null>(null)
  const held = useRef<'pointer' | 'key' | null>(null)
  const move = (at: number | null) => {
    moved.current = at
    setMoving(at === null ? null : { at, key: held.current === 'key' })
  }
  const release = () => {
    const at = moved.current
    const by = held.current
    held.current = null
    if (at === null) return
    move(null)
    let stop = within(Math.round(at))
    // A screen reader moves it by a part of the way, which may not reach the next stop: it goes there all the same.
    if (by === null && stop === value && at !== value) stop = within(value + Math.sign(at - value))
    if (stop !== value) onCommit(stop)
  }
  const latest = useRef(release)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    latest.current = release
  })
  // React's `onChange` is the browser's `input`; the browser's `change` says that the thumb was let go.
  useEffect(() => {
    const node = input.current!
    const done = () => latest.current()
    node.addEventListener('change', done)
    return () => node.removeEventListener('change', done)
  }, [])

  const key = (e: KeyboardEvent) => {
    const to = KEYS[e.key]
    if (!to) return
    e.preventDefault()
    held.current = 'key'
    move(within(to(within(Math.round(moved.current ?? value)), last)))
  }

  const at = moving === null ? value : within(moving.at)
  const shown = within(Math.round(at))
  const share = (n: number) => (last > 0 ? n / last : 0)
  // Under the finger it is where the finger is, at once.
  const motion = moving === null || moving.key ? MOVES : ''
  return (
    <div data-slot="slider" className="flex min-w-0 flex-col">
      {/* Each name over its stop; the first and the last end where the track does. */}
      <div aria-hidden="true" className="relative mx-3 h-4 text-xs text-muted-foreground">
        {stops.map((name, i) => (
          <span
            key={name}
            data-slot="slider-stop"
            data-chosen={i === shown ? '' : undefined}
            className="absolute top-0 whitespace-nowrap transition-colors duration-fast data-chosen:font-medium data-chosen:text-primary motion-reduce:transition-none"
            style={{
              left: `${share(i) * 100}%`,
              translate: `${-share(i) * 100}% 0`,
              marginLeft: `${(share(i) - 0.5) * 1.5}rem`,
            }}
          >
            {name}
          </span>
        ))}
      </div>
      <div className="relative h-11">
        <input
          ref={input}
          type="range"
          min={0}
          max={last}
          step="any"
          value={moving?.at ?? value}
          aria-label={label}
          aria-valuetext={stops[shown]}
          onChange={(e) => move(Number(e.target.value))}
          onPointerDown={() => (held.current = 'pointer')}
          onPointerUp={release}
          // The page was scrolled instead: nothing was chosen.
          onPointerCancel={() => {
            held.current = null
            move(null)
          }}
          onKeyDown={key}
          onKeyUp={release}
          onBlur={release}
          className={cn(
            'peer absolute inset-0 m-0 size-full cursor-pointer touch-pan-y appearance-none opacity-0',
            THUMB,
          )}
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-1/2 h-1 -translate-y-1/2">
          <div className="size-full rounded-full bg-input" />
          <div
            data-slot="slider-fill"
            className={cn('absolute inset-y-0 left-0 rounded-full bg-primary', motion)}
            style={{ width: `${share(at) * 100}%` }}
          />
          {stops.map((name, i) => (
            <span
              key={name}
              className={cn('absolute top-1/2 size-2 -translate-1/2 rounded-full', i <= at ? 'bg-primary' : 'bg-input')}
              style={{ left: `${share(i) * 100}%` }}
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          data-slot="slider-thumb"
          className={cn(
            'pointer-events-none absolute top-1/2 size-6 -translate-1/2 rounded-full border-2 border-primary bg-background shadow-sm peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 forced-colors:border-[CanvasText]',
            motion,
          )}
          style={{ left: `calc(0.75rem + (100% - 1.5rem) * ${share(at)})` }}
        />
      </div>
    </div>
  )
}
