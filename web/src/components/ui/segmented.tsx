import { Fragment, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NativeSelect } from './native-select'
import { whenSized } from '@/lib/sized'

export interface SegmentedOption {
  value: string
  label: string
  // Drawn before the words, for the eye only.
  icon?: ReactNode
  // One sentence on what the choice does: the tooltip, and the description a screen reader reads with the choice.
  description?: string
  // A choice that is shown (it is the one set) but not offered to pick.
  disabled?: boolean
}

// The group and the highlight are capsules, and on a phone the group takes the whole width, wherever it stands.
// One highlight under the chosen of `count` choices, moved by transform from choice to choice: they are equal in width
// (one fraction each, gap-0.5 in a p-0.5 track), so its place is the index. Nothing but the transform moves; it stays still for
// reduced motion. The choices are `relative`, to lie over it.
export function SegmentedIndicator({
  at,
  count,
  ground = 'bg-background',
}: {
  at: number
  count: number
  ground?: string
}) {
  return (
    <div
      aria-hidden="true"
      data-slot="segmented-indicator"
      data-index={at >= 0 ? at : undefined}
      style={{
        width: `calc((100% - 0.25rem - ${(count - 1) * 0.125}rem) / ${count})`,
        transform: `translateX(calc(${Math.max(at, 0)} * (100% + 0.125rem)))`,
      }}
      className={`pointer-events-none absolute inset-y-0.5 left-0.5 rounded-full ${ground} shadow-sm transition-[transform,opacity] duration-base ease-move motion-reduce:transition-none ${at >= 0 ? '' : 'opacity-0'}`}
    />
  )
}

// Whether every choice has its words on one line beside the others in the room there is. The group is drawn in both
// states (out of sight behind the select), so it can be measured again when the room changes.
function useFits(count: number, words: string) {
  const group = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true)
  // How wide the place was when the words did not fit: only a wider one is worth another try, so the two never take turns.
  const tooNarrow = useRef(0)
  useLayoutEffect(() => {
    tooNarrow.current = 0
  }, [count, words])
  useLayoutEffect(() => {
    const el = group.current
    const place = (fits ? el : el?.parentElement)?.parentElement
    if (!el || !place || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      if (!el.clientWidth || (!fits && place.clientWidth <= tooNarrow.current)) return
      const labels = [...el.querySelectorAll<HTMLElement>('[data-slot="segmented-label"]')]
      const widest = Math.max(...labels.map((l) => l.offsetWidth + beside(l)))
      const now = count * widest + (count - 1) * 2 + 4 <= el.clientWidth + 1
      if (!now) tooNarrow.current = place.clientWidth
      setFits(now)
    }
    measure()
    const stop = whenSized([el, place], measure)
    // Words measured before their font was there may be narrower in it.
    const again = () => {
      tooNarrow.current = 0
      measure()
    }
    document.fonts?.addEventListener?.('loadingdone', again)
    return () => {
      stop()
      document.fonts?.removeEventListener?.('loadingdone', again)
    }
  }, [count, words, fits])
  return { group, fits }
}

// What a button takes beside its words: its padding, and its icon with the gap.
function beside(label: HTMLElement): number {
  const { paddingLeft, paddingRight, columnGap } = getComputedStyle(label.parentElement!)
  const icon = label.previousElementSibling
  return (
    (parseFloat(paddingLeft) || 0) +
    (parseFloat(paddingRight) || 0) +
    (icon ? icon.clientWidth + (parseFloat(columnGap) || 0) : 0)
  )
}

// A few exclusive choices side by side, as one radio group: one stop for Tab, the arrow keys move the choice (and the
// focus with it), Home and End jump to the ends. Where their words do not fit on one line each, the
// same choices are the ordinary select instead: never two rows, and never words broken in two. Where the group is only as wide as it needs, every choice is as wide as the longest label asks (a grid;
// equal shares of a flex row would give a long label less than its own width). A button is 32px tall, and 44px to touch by an invisible box above and below it.
export function Segmented({
  value,
  options,
  onChange,
  label,
  disabled = false,
  className = '',
}: {
  value: string
  options: SegmentedOption[]
  onChange: (value: string) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  const n = options.length
  const { group, fits } = useFits(n, options.map((o) => o.label).join('\n'))
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  // The chosen one; a value that is none of the choices, or a choice that cannot be picked, marks none for the stop for
  // Tab: the first one that can be picked takes it, so that Tab still reaches the group.
  const chosen = options.findIndex((o) => o.value === value)
  const enabled = (i: number) => !options[i].disabled
  const first = options.findIndex((o) => !o.disabled)
  const at = chosen >= 0 && enabled(chosen) ? chosen : Math.max(0, first)
  // The next choice that can be picked from `from`, going `step` (1 or -1) and round the ends; none if none can.
  const step = (from: number, dir: 1 | -1) => {
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n
      if (enabled(i)) return i
    }
    return -1
  }
  const move = (to: number) => {
    if (to < 0) return
    onChange(options[to].value)
    refs.current[to]?.focus()
  }
  const onKey = (e: KeyboardEvent) => {
    if (disabled) return
    const key = e.key
    if (key === 'ArrowRight' || key === 'ArrowDown') move(step(chosen >= 0 ? chosen : at, 1))
    else if (key === 'ArrowLeft' || key === 'ArrowUp') move(step(chosen >= 0 ? chosen : at, -1))
    else if (key === 'Home') move(first)
    else if (key === 'End')
      move(
        options
          .map((_, i) => i)
          .filter(enabled)
          .pop() ?? -1,
      )
    else return
    e.preventDefault()
  }
  const choices = (
    <div
      ref={group}
      inert={!fits}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="segmented"
      onKeyDown={onKey}
      className={`grid min-w-0 max-sm:w-full auto-cols-[minmax(0,1fr)] grid-flow-col gap-0.5 rounded-full bg-muted p-0.5 ${fits ? `relative ${className}` : 'invisible absolute inset-x-0 top-0'}`}
    >
      <SegmentedIndicator at={chosen} count={n} />
      {options.map((o, i) => {
        const on = i === chosen
        return (
          <Fragment key={o.value}>
            <button
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={i === at ? 0 : -1}
              disabled={disabled || o.disabled}
              title={o.description}
              aria-describedby={o.description ? `${id}-${o.value}` : undefined}
              data-value={o.value}
              onClick={() => onChange(o.value)}
              className={`relative min-h-8 min-w-0 rounded-full px-2.5 py-1 text-center text-xs leading-tight ${o.icon ? 'flex items-center justify-center gap-1.5' : ''} font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 touch-hit-y ${on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {o.icon}
              <span data-slot="segmented-label" className="inline-block whitespace-nowrap">
                {o.label}
              </span>
            </button>
            {o.description && (
              <span id={`${id}-${o.value}`} className="sr-only">
                {o.description}
              </span>
            )}
          </Fragment>
        )
      })}
    </div>
  )
  if (fits) return choices
  return (
    <div data-slot="segmented-narrow" className="relative w-full min-w-0 overflow-x-clip">
      <NativeSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 lg:h-8"
      >
        {chosen < 0 && <option value={value} hidden />}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {choices}
    </div>
  )
}
