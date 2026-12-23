// @vitest-environment node
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { topBarFrame, topBarPanelFrame } from '@/components/layout/topBarStyles'
import { editorStrip } from '@/components/layout/frames'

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
  const by = sections()

  it('are a touch screen’s alone: outside that nothing but the variables', () => {
    expect(Object.keys(by).every((q) => q === '' || q.includes('(pointer: coarse)'))).toBe(true)
    expect(by['']!.match(/[^{}\s][^{}]*(?=\{)/g)?.map((s) => s.trim())).toEqual([':root', '.dark'])
  })

  it('tell what is selected by the icon alone: no ground, the theme color, a heavier line, a solid star', () => {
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

  it('cap a phone’s round buttons by the width of the screen, so that large text leaves room for the save state', () => {
    const phone = by['@media (pointer: coarse) and (max-width: 767px)']!
    expect(phone).toContain('--bar-button: min(2.25rem, 12vw);')
    expect(phone).toMatch(/max-width: var\(--bar-button\);\s*max-height: var\(--bar-button\);/)
    expect(css.split('--bar-button:')).toHaveLength(2)
  })

  it('have lines, not shadows and fades, with the system’s colors', () => {
    const forced = by['@media (pointer: coarse) and (forced-colors: active)']!
    expect(forced).toMatch(/\.bar-strip::after\s*\{\s*content: none/)
    expect(forced).toMatch(/outline: 1px solid CanvasText/)
    expect(forced).toMatch(/background-color: Highlight/)
  })

  it('keep the first and the last button clear of round corners and cameras, and the ground does not', () => {
    for (const side of ['--safe-right', '--corner']) expect(topBarFrame).toContain(`var(${side})`)
    expect(topBarFrame).toMatch(/pl-\[max\(0\.75rem,[^\]]*--row-l/)
    expect(topBarPanelFrame).toContain('var(--corner)')
    expect(editorStrip).toContain('bar-ends')
    const ends = /\.bar-ends\s*\{([^}]*)\}/.exec(by['@media (pointer: coarse)']!)![1]!
    for (const v of ['--corner', '--safe-left', '--safe-right']) expect(ends).toContain(`var(${v})`)
    expect(ends).not.toMatch(/margin|(?<!padding-)inset/)
  })
})
