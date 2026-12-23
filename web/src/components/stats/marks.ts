import type { CSSProperties } from 'react'

// The colors of the parts of a bar, from the bottom up: checked for color blindness, and over all but the first a pattern
// in the color of the card, so that they are told apart without color too.
export interface Mark {
  color: string
  pattern?: CSSProperties
}
export const MARKS = {
  first: { color: 'bg-[#0369a1] dark:bg-[#0284c7]' },
  second: {
    color: 'bg-[#d97706]',
    pattern: {
      backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 2.5px, var(--color-card) 2.5px 4px)',
    },
  },
  third: {
    color: 'bg-[#7c3aed] dark:bg-[#8b5cf6]',
    pattern: {
      backgroundImage: 'radial-gradient(circle, var(--color-card) 1.1px, transparent 1.5px)',
      backgroundSize: '4px 4px',
    },
  },
} satisfies Record<string, Mark>

// The parts of a whole that the ring, its list and the chart by day share: one hue in steps, the first the strongest, so
// that their order is read without telling hues apart; what is set aside is gray. Each has its color as a box (`color`)
// and in a drawing (`fill`). A shape over the color is drawn only with more contrast or forced colors (index.css).
export type Shape = 'solid' | 'falling' | 'rising' | 'dots' | 'level' | 'upright' | 'grid'
export interface PartMark extends Mark {
  fill: string
  shape: Shape
}

const part = (color: string, fill: string, shape: Shape): PartMark => ({
  color: `pb-mark ${shape === 'solid' ? '' : `pb-shape-${shape} `}${color}`,
  fill,
  shape,
})

// The versions told apart by name, the newest first. The five steps are of the chart blue's hue, checked as an ordered
// ramp, light and dark.
export const NAMED_MARKS: PartMark[] = [
  part('bg-[#013e62] dark:bg-[#d4ebfe]', 'fill-[#013e62] dark:fill-[#d4ebfe]', 'solid'),
  part('bg-[#005f92] dark:bg-[#86cbff]', 'fill-[#005f92] dark:fill-[#86cbff]', 'falling'),
  part('bg-[#027bbb] dark:bg-[#43aaf0]', 'fill-[#027bbb] dark:fill-[#43aaf0]', 'dots'),
  part('bg-[#2b97dc] dark:bg-[#178bcf]', 'fill-[#2b97dc] dark:fill-[#178bcf]', 'level'),
  part('bg-[#4db3fa] dark:bg-[#026ca5]', 'fill-[#4db3fa] dark:fill-[#026ca5]', 'upright'),
]
export const QUIET_MARKS = {
  // Past the last step of the ramp and grayer than the ones named.
  rest: part('bg-[#aaceea] dark:bg-[#2c4b63]', 'fill-[#aaceea] dark:fill-[#2c4b63]', 'rising'),
  // Grays of the theme, told apart by their strength.
  outside: part(
    'bg-[color-mix(in_oklab,var(--color-foreground)_11%,var(--color-card))] dark:bg-[color-mix(in_oklab,var(--color-foreground)_17%,var(--color-card))]',
    'fill-[color-mix(in_oklab,var(--color-foreground)_11%,var(--color-card))] dark:fill-[color-mix(in_oklab,var(--color-foreground)_17%,var(--color-card))]',
    'solid',
  ),
  unknown: part(
    'bg-[color-mix(in_oklab,var(--color-foreground)_46%,var(--color-card))]',
    'fill-[color-mix(in_oklab,var(--color-foreground)_46%,var(--color-card))]',
    'grid',
  ),
}
