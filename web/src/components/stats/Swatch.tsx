import type { Mark } from './marks'

export function Swatch({ color, pattern }: Mark) {
  return (
    <span
      aria-hidden="true"
      data-slot="swatch"
      className={`size-2.5 shrink-0 rounded-[3px] ${color}`}
      style={pattern}
    />
  )
}
