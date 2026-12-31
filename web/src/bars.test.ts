// @vitest-environment node
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast } from './lib/contrast'
import { palettes } from './lib/palettes'

// The bars that float on a touch screen (bars.css): what no layout is needed to hold.

const css: string = (readFileSync('src/bars.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')

// The rules by the media query they are in ('' for none).
function sections(): Record<string, string> {
  const out: Record<string, string> = { '': '' }
  let rest = css
  for (let at = rest.indexOf('@media'); at >= 0; at = rest.indexOf('@media')) {
    out[''] += rest.slice(0, at)
    const open = rest.indexOf('{', at)
    let depth = 1
    let i = open + 1
    for (; depth > 0; i++) depth += rest[i] === '{' ? 1 : rest[i] === '}' ? -1 : 0
    const query = rest.slice(at, open).trim()
    out[query] = (out[query] ?? '') + rest.slice(open + 1, i - 1)
    rest = rest.slice(i)
  }
  out[''] += rest
  return out
}

describe('the floating bars', () => {
  // The browser would scroll by that room, for something new above the text: seen as a jump.
  it('gives the room of the bars that go to a scroller that is not anchored', () => {
    expect(css).toMatch(/\[data-low\] > \[data-keyboard-scroller\] \{\s*overflow-anchor: none;/)
  })

  const by = sections()

  it('are a touch screen’s alone: outside that nothing but the variables', () => {
    expect(Object.keys(by).every((q) => q === '' || q.includes('(pointer: coarse)'))).toBe(true)
    expect(by['']!.match(/[^{}\s][^{}]*(?=\{)/g)?.map((s) => s.trim())).toEqual([
      ':root',
      '.dark',
      'html[data-palette]:not(.dark)',
      'html[data-palette="nord"].dark',
      'html[data-palette="solarized"].dark',
      'html[data-palette="gruvbox"].dark',
    ])
  })

  it('tell what is selected on the button itself by the icon alone: the theme color, a heavier line, a solid star', () => {
    const touch = by['@media (pointer: coarse)']!
    const rule = (selector: string) => {
      const at = touch.indexOf(`${selector} {`)
      expect(at, selector).toBeGreaterThanOrEqual(0)
      return touch.slice(at, touch.indexOf('}', at))
    }
    const on = ':is(.bar-group, .bar-capsule) [aria-pressed="true"]'
    expect(rule(on)).toMatch(/--muted: transparent;\s*color: var\(--primary\);/)
    expect(rule(`${on} > svg`)).toMatch(/stroke-width: 2\.75;/)
    expect(rule('.bar-group [data-slot="favorite-star"][aria-pressed="true"] > svg')).toMatch(
      /fill: currentColor;\s*color: inherit;/,
    )
    // A press still has a ground for as long as it lasts.
    expect(rule(':is(.bar-group, .bar-capsule) [aria-pressed]:active')).toMatch(/background-color: color-mix/)
    // The system's colors come later with the same weight, and still say what is on.
    expect(css.indexOf(`  ${on} {`)).toBeLessThan(css.indexOf('forced-colors: active'))
    expect(by['@media (pointer: coarse) and (forced-colors: active)']).toContain(`${on} {`)
  })

  it('fits the bar by where Back and the name stand, not by how far they still have to move', () => {
    // Over an animation only an important rule counts.
    expect(readFileSync('src/index.css', 'utf8')).toMatch(
      /\[data-measuring\] > \[data-slot="bar-title"\] > \* \{\s*translate: none !important;\s*\}/,
    )
  })

  it('give all that floats one ground and one shadow from one rule, which no button’s own border gets past', () => {
    const touch = by['@media (pointer: coarse)']!
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }))
    const floats = rules.filter((r) => r.body.includes('background-color: var(--bar-ground);'))
    expect(floats).toHaveLength(1)
    const { selector, body } = floats[0]!
    expect(touch).toContain(selector)
    expect(selector.split(/,\s*\n\s*/)).toEqual([
      '.bar-button:not(.bar-group *, [data-slot="window-buttons"] *)',
      '.bar-group',
      '.bar-capsule',
      '[data-slot="bar-page-title"]',
    ])
    expect(body).toContain('box-shadow: var(--bar-shadow);')
    // A button's transparent border is painted by the ground too: left out, it is a ring of the page around the ground.
    expect(body).toContain('border-color: transparent;')
    expect(body).toContain('background-clip: border-box;')
    // Outside a layer, so that it wins over every utility a button is given.
    expect(readFileSync('src/index.css', 'utf8')).toContain('@import "./bars.css";\n')
  })

  it('keep the buttons of the format bar 8 px apart as they are drawn', () => {
    // A clear border inside each button's box, on both sides of the 2 px between two boxes (`gap-0.5`).
    const inset = Number(/--bar-inset: (\d+)px;/.exec(css)![1])
    expect(2 * inset + 2).toBe(8)
    // Above the keyboard the boxes touch, so that a phone's row shows as many as it can.
    expect(2 * Number(/--bar-inset-touching: (\d+)px;/.exec(css)![1])).toBe(8)
    expect(css).toMatch(/\n {4}\.bar-capsule button \{[^}]*border: var\(--bar-inset\) solid transparent;/)
  })

  it('make all that floats in a bar 44 px high, less only where large text meets a narrow screen', () => {
    const touch = by['@media (pointer: coarse)']!
    const phone = by['@media (pointer: coarse) and (max-width: 767px)']!
    expect(touch).toMatch(/header\[data-fold\] \{\s*--bar-button: 2\.75rem;/)
    // 44 px at a normal size on any phone; with large text the width of the screen has its say.
    expect(phone).toContain('--bar-button: min(2.75rem, max(12vw, 44px));')
    expect(css).toMatch(/\.bar-group \{[^}]*height: var\(--bar-button, 2\.75rem\);/)
    expect(touch).toMatch(/\[data-slot="bar-page-title"\] \{\s*height: var\(--bar-button, 2\.75rem\);/)
    // A button with its words (`px-3`, such as "Share") keeps its width; once it is its icon alone it is capped too.
    expect(phone).toContain(':is(.bar-button:not(.px-3), [data-slot="save-state"])')
    expect(phone).toContain('header:not([data-fold="0"]) [class*="fold-1:px-0"]')
    expect(phone).toContain('header[data-fold="4"] [class*="fold-4:px-0"]')
    // Their tap areas are sized in rem, which large text would take past the screen's edge: 44 px is enough there.
    expect(phone).toContain('min(0px, calc((100% - min(2.75rem, 14vw)) / 2))')
    expect(css).toMatch(/\n {4}\.bar-capsule button \{[^}]*min-width: var\(--bar-tool\);/)
  })

  it('slide a pill under the one of several that is chosen, 4 px inside the capsule', () => {
    const touch = by['@media (pointer: coarse)']!
    const rule = (selector: string) => {
      const at = touch.indexOf(`${selector} {`)
      expect(at, selector).toBeGreaterThanOrEqual(0)
      return touch.slice(at, touch.indexOf('}', at))
    }
    const pill = '.bar-choice > [data-slot="bar-pill"]'
    expect(rule(pill)).toContain('height: calc(var(--bar-button, 2.75rem) - 0.5rem);')
    expect(rule(pill)).toContain('background-color: var(--bar-pill);')
    expect(css).toContain(
      '--bar-pill: color-mix(in oklab, var(--bar-ground), var(--bar-pill-tint) var(--bar-pill-mix));',
    )
    // Its color is one line to change, and is the theme's own: no color is written down.
    expect(css.split('--bar-pill-tint:')).toHaveLength(2)
    expect(css).toContain('--bar-pill-tint: var(--primary);')
    expect(rule(`${pill}[data-gone]`)).toContain('display: none')
    // Only the transform moves.
    expect(rule(`${pill}[data-slide]`)).toContain(
      'transition: translate var(--transition-duration-base) var(--ease-move);',
    )
    expect(touch).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.bar-choice > \[data-slot="bar-pill"\]\[data-slide\] \{\s*transition: none/,
    )
    // With the system's colors there is no pill, and the button says it.
    expect(by['@media (pointer: coarse) and (forced-colors: active)']).toMatch(
      /\[data-slot="bar-pill"\][^{]*\{\s*display: none/,
    )
  })

  it('let the page go on under them and fade over their whole height, not at their edge', () => {
    const touch = by['@media (pointer: coarse)']!
    const under = '.bar-strip:is(.sticky, :has(+ [data-under-bar]))'
    expect(touch).toMatch(/\.bar-strip\.sticky\.bar-line \{\s*--fade-from: var\(--app-top\);/)
    expect(touch.slice(touch.indexOf(`${under}[data-scrolled] {`))).toMatch(/^[^{]*\{\s*background-color: transparent;/)
    expect(touch.slice(touch.indexOf(`${under}::after {`))).toMatch(/^[^{]*\{[^}]*inset: 0 0 -1\.125rem;/)
    // A scroller of its own begins at the top of the head, and keeps its height free.
    expect(touch).toMatch(
      /\[data-under-bar\] \{[^}]*margin-top: calc\(-1 \* var\(--under-bar\)\);\s*padding-top: var\(--under-bar\);/,
    )
    for (const file of ['SettingsList', 'SettingsRoute'])
      expect(readFileSync(`src/components/settings/${file}.tsx`, 'utf8')).toMatch(
        /settings-scroll"[^>]*data-under-bar=""/,
      )
  })

  it('have lines, not shadows and fades, with the system’s colors', () => {
    const forced = by['@media (pointer: coarse) and (forced-colors: active)']!
    expect(forced).toMatch(/\.bar-strip::after\s*\{\s*content: none/)
    expect(forced).toMatch(/outline: 1px solid CanvasText/)
    expect(forced).toMatch(/background-color: Highlight/)
  })
})

// The colors as the browser mixes them (`color-mix(in oklab, …)`), from `#rrggbb` or `oklch(…)`.
type Lab = [number, number, number]
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
function lab(color: string): Lab {
  const lch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color)
  if (lch) {
    const [l, c, h] = lch.slice(1).map(Number) as Lab
    return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
  }
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(color.slice(i, i + 2), 16) / 255)) as Lab
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function hex([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  const to = (v: number) =>
    Math.round(Math.min(1, Math.max(0, gamma(v))) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${rgb.map(to).join('')}`
}
const mixed = (a: Lab, share: number, b: Lab) => a.map((v, i) => v * share + b[i]! * (1 - share)) as Lab

describe('the pill in every theme', () => {
  const index: string = readFileSync('src/index.css', 'utf8') as string
  // The default theme is written in index.css alone.
  const own = (block: string, name: string) =>
    new RegExp(`\\n${block} \\{[\\s\\S]*?\\n {4}--${name}: (oklch\\([^)]*\\));`).exec(index)![1]!
  // How much of the theme's color is in it: the mode's share, or the theme's own where it has one.
  const share = (palette: string, mode: 'light' | 'dark') => {
    const at = (selector: string) => {
      const found = new RegExp(
        `(?:^|\\n)${selector.replace(/[.[\]]/g, '\\$&')} \\{[^}]*?--bar-pill-mix: ([\\d.]+)%;`,
      ).exec(css)
      return found ? Number(found[1]) / 100 : undefined
    }
    const mine = `html[data-palette="${palette}"]${mode === 'dark' ? '.dark' : ':not(.dark)'}`
    return at(mine) ?? at(mode === 'dark' ? '.dark' : ':root')!
  }
  const themes = palettes.flatMap((p) =>
    (['light', 'dark'] as const).map((mode) => {
      const tones = p[mode]
      const block = mode === 'dark' ? '\\.dark' : ':root'
      return [
        p.id,
        mode,
        tones?.bg ?? own(block, 'background'),
        tones?.fg ?? own(block, 'foreground'),
        tones?.brand ?? own(block, 'primary'),
      ] as const
    }),
  )

  it.each(themes)('%s, %s: the icon in the theme’s color is 3:1 against it', (id, mode, bg, fg, brand) => {
    // What a capsule has for a ground (--bar-ground).
    const ground = mode === 'dark' ? mixed(lab(fg), 0.137, lab(bg)) : lab(bg)
    const pill = mixed(lab(brand), share(id, mode), ground)
    expect(contrast(hex(lab(brand)), hex(pill))).toBeGreaterThanOrEqual(3)
    // And it is told from the capsule it lies on.
    expect(contrast(hex(pill), hex(ground))).toBeGreaterThan(1.08)
  })

  it('has about 13 % of the theme’s color by day and 22 % by night', () => {
    expect([share('default', 'light'), share('default', 'dark')]).toEqual([0.13, 0.22])
  })
})
