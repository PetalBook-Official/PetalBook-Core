// The colors of the chosen palette for what an app draws itself: its bar at the bottom, its notices, the ground of its window
// (`theme.colors`, docs/design/apps.md §7.2). Both forms at once, so that the app follows the system's light and dark, and
// draws its next start, without asking the page.

import { contrast, mix } from './contrast'
import { palettes, type PaletteId, type Tones } from './palettes'

export interface AppColors {
  // The page's ground, its text and its quieter text.
  ground: string
  text: string
  muted: string
  // The petal color, and what is written on it.
  accent: string
  onAccent: string
  // The bar at the bottom, the capsule of the entry that is open, and the entry's icon and name.
  bar: string
  chosen: string
  onChosen: string
  // A count.
  danger: string
  onDanger: string
}
export type AppPalette = Record<'light' | 'dark', AppColors>

// The default palette is written in oklch in index.css; appColors.test.ts holds these to it, but for
// `muted`, a little stronger so that it can be read on the bar too.
const DEFAULT: AppPalette = {
  light: {
    ground: '#ffffff',
    text: '#0a0a0a',
    muted: '#6b6b6b',
    accent: '#ba1f5a',
    onAccent: '#fafafa',
    bar: '#f8f1f3',
    chosen: '#f7d5df',
    onChosen: '#8f0f3e',
    danger: '#e7000b',
    onDanger: '#ffffff',
  },
  dark: {
    ground: '#0a0a0a',
    text: '#fafafa',
    muted: '#a3a3a3',
    accent: '#ef86a0',
    onAccent: '#0a0a0a',
    bar: '#1c1a1b',
    chosen: '#5a2436',
    onChosen: '#ffd9e2',
    danger: '#e7000b',
    onDanger: '#ffffff',
  },
}

// `color`, with as much of the text's color as it needs to be read on every one of the grounds.
function readable(color: string, text: string, grounds: string[]): string {
  for (let share = 100; share > 0; share -= 5) {
    const c = mix(color, share, text)
    if (grounds.every((g) => contrast(c, g) >= 4.5)) return c
  }
  return text
}

function of(t: Tones, dark: boolean): AppColors {
  const bar = mix(t.brand, dark ? 6 : 4, t.sidebar)
  const chosen = mix(t.brand, dark ? 28 : 16, bar)
  return {
    ground: t.bg,
    text: t.fg,
    muted: readable(t.mutedFg, t.fg, [t.bg, bar]),
    accent: t.brand,
    onAccent: t.onBrand,
    bar,
    chosen,
    onChosen: readable(t.brand, t.fg, [chosen]),
    danger: t.destructive,
    onDanger: contrast('#ffffff', t.destructive) >= contrast(t.bg, t.destructive) ? '#ffffff' : t.bg,
  }
}

export function appColors(id: PaletteId): AppPalette {
  const p = palettes.find((x) => x.id === id)
  return p?.light && p.dark ? { light: of(p.light, false), dark: of(p.dark, true) } : DEFAULT
}
