import { useLayoutEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { topBarGroup, topBarGroupItem } from './topBarStyles'

// One of several, side by side in a bar. A mouse sees the chosen one filled. On a touch screen a pill lies under it
// (bars.css) and slides to another when that is picked, turning on its way if the pick changes again; it takes a new
// place at once when the buttons themselves move (words, the text's size, the bar folding), and when it was nowhere.
export function BarChoice<V extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  busy,
  className = '',
}: {
  label: string
  value: V
  options: readonly { value: V; label: string; icon: LucideIcon }[]
  onChange: (value: V) => void
  disabled?: boolean
  busy?: boolean
  className?: string
}) {
  const group = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  // Where the pill is, and under which choice; nothing while it is nowhere.
  const lies = useRef<{ value: string; left: number; width: number } | null>(null)

  const offered = options.map((o) => o.value).join(' ')
  // What the observer calls: the latest one, which knows the value.
  const place = useRef(() => {})
  useLayoutEffect(() => {
    place.current = () => {
      const mark = pill.current!
      const on = group.current!.querySelector<HTMLElement>(':scope > [aria-pressed="true"]')
      if (!on || !on.offsetWidth) {
        mark.dataset.gone = ''
        delete mark.dataset.slide
        lies.current = null
        return
      }
      const was = lies.current
      const { offsetLeft: left, offsetWidth: width } = on
      // Nothing moved: a slide that is under way goes on.
      if (was && was.value === value && was.left === left && was.width === width) return
      if (was && was.value !== value) mark.dataset.slide = ''
      else delete mark.dataset.slide
      delete mark.dataset.gone
      mark.style.width = `${width}px`
      mark.style.translate = `${left}px 0`
      lies.current = { value, left, width }
    }
    place.current()
    // (Not each time it is drawn: whether the buttons moved is asked of the page, which may be laid out anew for the answer.
    // The observer says so when they did.)
  }, [value, offered])
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => place.current())
    watch.observe(group.current!)
    for (const button of group.current!.querySelectorAll('button')) watch.observe(button)
    return () => watch.disconnect()
  }, [offered])

  return (
    <div
      ref={group}
      role="group"
      aria-label={label}
      aria-busy={busy || undefined}
      className={`bar-choice flex ${topBarGroup} ${className}`}
    >
      <span ref={pill} aria-hidden="true" data-slot="bar-pill" data-gone="" className="pointer-events-none hidden" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          aria-label={o.label}
          title={o.label}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={topBarGroupItem(value === o.value)}
        >
          <o.icon className="size-4" />
        </button>
      ))}
    </div>
  )
}
