// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast } from '../contrast'
import { palettes, varsOf, type Tones } from '../palettes'
import { ICON_COLORS } from './colors'

const css: string = readFileSync('src/index.css', 'utf8')

// The shade of every icon color in the light (`:root`) or dark (`.dark`) block of index.css.
function shades(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {\n    --icon-red`)
  expect(start, selector).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/--icon-([a-z]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]))
}
const light = shades(':root')
const dark = shades('.dark')

// The surfaces an icon sits on (page, cards and popovers, the sidebar and the rows of lists), in every palette the app
// has: the palettes change the surfaces, and the icon colors follow the mode only.
const surfaces = ['background', 'card', 'popover', 'sidebar', 'muted', 'accent']
// The default palette is the CSS in oklch, read from the file and converted (as palettes.test.ts does).
function oklchToHex(l: number, c: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180
  const a = c * Math.cos(h)
  const b = c * Math.sin(h)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
  const enc = (v: number) => {
    const x = Math.min(1, Math.max(0, v))
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))
  }
  return `#${lin.map((v) => enc(v).toString(16).padStart(2, '0')).join('')}`
}
function defaultVars(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('}', start))
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/--([\w-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*[\d.]+%)?\)/g))
    out[m[1]] = oklchToHex(+m[2], +m[3], +m[4])
  return out
}
const modes = (['light', 'dark'] as const).flatMap((mode) => [
  { name: `default ${mode}`, mode, vars: defaultVars(mode === 'light' ? ':root' : '.dark') },
  ...palettes
    .filter((p) => p.id !== 'default' && p[mode])
    .map((p) => ({ name: `${p.id} ${mode}`, mode, vars: varsOf(p[mode] as Tones) })),
])

describe('icon colors', () => {
  it('has a light and a dark shade for each name', () => {
    for (const c of ICON_COLORS) {
      expect(light[c], c).toMatch(/^#[0-9a-f]{6}$/)
      expect(dark[c], c).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('keeps 3:1 (non-text graphics, WCAG 1.4.11) on the surfaces of every palette, in both modes', () => {
    const worst: string[] = []
    for (const { name, mode, vars } of modes) {
      for (const c of ICON_COLORS) {
        for (const s of surfaces) {
          const r = contrast((mode === 'light' ? light : dark)[c], vars[s])
          if (r < 3) worst.push(`${c} on ${name} ${s}: ${r.toFixed(2)}`)
        }
      }
    }
    expect(worst).toEqual([])
  })
})
