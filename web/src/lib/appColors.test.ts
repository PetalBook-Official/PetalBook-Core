// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { oklchToHex } from '@/testing/oklch'
import { appColors } from './appColors'
import { contrast } from './contrast'
import { PALETTE_IDS } from './palettes'

const css: string = readFileSync('src/index.css', 'utf8')
function token(selector: string, name: string): string {
  const start = css.indexOf(`\n${selector} {`)
  const m = new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`).exec(
    css.slice(start, css.indexOf('}', start)),
  )
  return oklchToHex(+m![1], +m![2], +m![3])
}

describe('the colors an app is told', () => {
  it('has the default palette as index.css writes it', () => {
    for (const [mode, selector] of [
      ['light', ':root'],
      ['dark', '.dark'],
    ] as const) {
      const c = appColors('default')[mode]
      expect([c.ground, c.text, c.accent, c.onAccent], mode).toEqual(
        ['background', 'foreground', 'brand', 'primary-foreground'].map((n) => token(selector, n)),
      )
    }
  })

  for (const id of PALETTE_IDS)
    for (const mode of ['light', 'dark'] as const)
      it(`${id} ${mode}: is written as #rrggbb and can be read`, () => {
        const c = appColors(id)[mode]
        for (const [k, v] of Object.entries(c)) expect(v, k).toMatch(/^#[0-9a-f]{6}$/)
        const pairs = {
          text: [c.text, c.ground],
          muted: [c.muted, c.bar],
          chosen: [c.onChosen, c.chosen],
          onBar: [c.onChosen, c.bar],
        }
        for (const [k, [a, b]] of Object.entries(pairs)) expect(contrast(a, b), k).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c.onAccent, c.accent), 'on accent').toBeGreaterThanOrEqual(4.5)
        expect(contrast(c.onDanger, c.danger), 'count').toBeGreaterThanOrEqual(4)
      })

  it('is another for each palette', () => {
    expect(new Set(PALETTE_IDS.map((id) => appColors(id).light.accent)).size).toBeGreaterThan(3)
    expect(new Set(PALETTE_IDS.map((id) => JSON.stringify(appColors(id)))).size).toBe(PALETTE_IDS.length)
  })
})
