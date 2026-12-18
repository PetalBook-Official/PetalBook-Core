import { useRef } from 'react'
import { Check } from 'lucide-react'
import type { IconColor } from '@/api/types'
import { ICON_COLORS, iconColorVar } from '@/lib/icons/colors'
import { t } from '@/i18n'

// The colors of an icon as a row of swatches, "Default" (the color of the text) first. One radio group: Tab enters it
// on the one chosen, the arrow keys move between them (and choose, as radios do), Home and End go to the ends. A swatch
// is a 32 px button (36 px on a touch screen, 8 px apart, with a 44 px hit area) around a 24 px dot; the one chosen has a ring and a check, so it does not rest
// on its color alone. The check is drawn in the page's background color, which is the opposite of the swatch in both
// themes (the swatches are dark in the light theme and light in the dark one).
export function ColorSwatches({
  color,
  onChange,
}: {
  color: IconColor | ''
  onChange: (color: IconColor | '') => void
}) {
  const group = useRef<HTMLDivElement>(null)
  const all: readonly (IconColor | '')[] = ['', ...ICON_COLORS]
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    const at = all.indexOf(color)
    const to =
      e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : step ? (at + step + all.length) % all.length : -1
    if (to < 0) return
    e.preventDefault()
    onChange(all[to])
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus()
  }
  const swatch = (c: IconColor | '') => {
    const chosen = color === c
    const name = c === '' ? t.icons.noColor : t.icons.pickColor(t.icons.colors[c])
    return (
      <button
        key={c || 'default'}
        type="button"
        role="radio"
        aria-checked={chosen}
        aria-label={name}
        title={c === '' ? t.icons.noColor : t.icons.colors[c]}
        tabIndex={chosen ? 0 : -1}
        data-color={c || 'default'}
        onClick={() => onChange(c)}
        className="group/swatch touch-hit flex size-8 items-center justify-center rounded-full outline-none pointer-coarse:size-9"
      >
        <span
          style={{ backgroundColor: c === '' ? undefined : iconColorVar(c) }}
          className={`flex size-6 items-center justify-center rounded-full border border-border/60 transition-shadow group-focus-visible/swatch:ring-2 group-focus-visible/swatch:ring-ring/50 ${c === '' ? 'bg-foreground' : ''} ${chosen ? 'ring-2 ring-ring ring-offset-2 ring-offset-background' : ''}`}
        >
          {chosen && <Check className="size-3.5 text-background" strokeWidth={3} aria-hidden />}
        </span>
      </button>
    )
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={t.icons.color}
      onKeyDown={move}
      className="flex min-w-0 flex-1 flex-wrap items-center gap-1 pointer-coarse:gap-2"
    >
      {all.map(swatch)}
    </div>
  )
}
