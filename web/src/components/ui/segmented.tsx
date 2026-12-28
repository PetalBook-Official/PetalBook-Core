import { Fragment, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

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
// Where the choices stand in several rows (`columns` fewer than `count`), rows are equal in height, and it goes down too.
export function SegmentedIndicator({ at, count, columns = count }: { at: number; count: number; columns?: number }) {
  const rows = Math.ceil(count / columns)
  const place = Math.max(at, 0)
  const down = rows > 1 ? ` translateY(calc(${Math.floor(place / columns)} * (100% + 0.125rem)))` : ''
  return (
    <div
      aria-hidden="true"
      data-slot="segmented-indicator"
      data-index={at >= 0 ? at : undefined}
      style={{
        width: `calc((100% - 0.25rem - ${(columns - 1) * 0.125}rem) / ${columns})`,
        ...(rows > 1 && { height: `calc((100% - 0.25rem - ${(rows - 1) * 0.125}rem) / ${rows})` }),
        transform: `translateX(calc(${place % columns} * (100% + 0.125rem)))${down}`,
      }}
      className={`pointer-events-none absolute left-0.5 ${rows > 1 ? 'top-0.5' : 'inset-y-0.5'} rounded-full bg-background shadow-sm transition-[transform,opacity] duration-base ease-move motion-reduce:transition-none ${at >= 0 ? '' : 'opacity-0'}`}
    />
  )
}

// How many choices stand side by side: all of them where every label fits on one line, else half as many, else one.
function useColumns(count: number) {
  const group = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(count)
  useLayoutEffect(() => {
    const el = group.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const labels = [...el.querySelectorAll<HTMLElement>('[data-slot="segmented-label"]')]
      // With all of them side by side the group has the width it can get.
      const kept = el.style.gridTemplateColumns
      el.style.gridTemplateColumns = `repeat(${count}, minmax(0, 1fr))`
      const room = el.clientWidth
      const widest = Math.max(...labels.map((l) => l.scrollWidth + beside(l)))
      el.style.gridTemplateColumns = kept
      const fits = (n: number) => n * widest + (n - 1) * 2 + 4 <= room + 0.5
      setColumns([count, Math.ceil(count / 2)].find(fits) ?? 1)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    // A group no wider than it needs does not grow with its place.
    if (el.parentElement) watch.observe(el.parentElement)
    return () => watch.disconnect()
  }, [count])
  return { group, columns: Math.min(columns, count) }
}

// What a button takes beside its label: its padding, and its icon with the gap.
function beside(label: HTMLElement): number {
  const button = label.parentElement!
  const { paddingLeft, paddingRight, columnGap } = getComputedStyle(button)
  const icon = label.previousElementSibling
  return (
    parseFloat(paddingLeft) + parseFloat(paddingRight) + (icon ? icon.clientWidth + (parseFloat(columnGap) || 0) : 0)
  )
}

// A few exclusive choices side by side, as one radio group: one stop for Tab, the arrow keys move the choice (and the
// focus with it), Home and End jump to the ends. Where a label would not fit on one line, the choices
// stand in two columns, or below each other. Where the group is only as wide as it needs, every choice is as wide as the longest label asks (a grid;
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
  const { group, columns } = useColumns(n)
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
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-slot="segmented"
      onKeyDown={onKey}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      className={`relative grid min-w-0 max-sm:w-full auto-rows-fr gap-0.5 ${columns < n ? 'rounded-[1.125rem]' : 'rounded-full'} bg-muted p-0.5 ${className}`}
    >
      <SegmentedIndicator at={chosen} count={n} columns={columns} />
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
              <span data-slot="segmented-label" className={columns > 1 ? 'inline-block whitespace-nowrap' : undefined}>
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
}
