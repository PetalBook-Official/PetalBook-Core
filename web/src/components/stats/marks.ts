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
