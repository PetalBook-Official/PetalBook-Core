// @ts-expect-error node types are not part of the app's build
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as density from '@/lib/density'

// The phone's density (lib/density, index.css): one scale of rows and gaps, applied only where the pointer is coarse (rows,
// shared with tablets) or where the screen is a phone's too (page frames). A mouse matches neither, so the desktop is as it was.

const read = (files: Record<string, unknown>) => files as Record<string, string>
// index.css as written: the bundler would hand back the compiled stylesheet.
const css: string = readFileSync('src/index.css', 'utf8')
const sources = read(
  import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)

describe('the phone scale', () => {
  it('has its variant and its four tokens', () => {
    expect(css).toContain('@custom-variant phone (@media (pointer: coarse) and (width < 48rem));')
    for (const token of [
      '--spacing-row: 2.75rem;',
      '--spacing-row-y: 0.375rem;',
      '--spacing-section: 1.5rem;',
      '--spacing-page-y: 0.75rem;',
    ])
      expect(css).toContain(token)
  })

  it('takes a phone height, padding or gap from a token outside the shared parts', () => {
    const shared = /\/(lib\/density\.ts|components\/layout\/frames\.ts|components\/ui\/)/
    const raw = /phone:-?(?:min-h|max-h|h|p[xytrbl]?|gap(?:-[xy])?|space-[xy])-(?:\d|\[)/g
    const bad = Object.entries(sources)
      .filter(([f]) => !shared.test(f))
      .flatMap(([f, text]) => (text.match(raw) ?? []).map((m) => `${f}: ${m}`))
    expect(bad).toEqual([])
  })

  it('has no bare section gap of 32 px in the settings and the administration', () => {
    const bad = Object.entries(sources)
      .filter(([f]) => /\/components\/(settings|admin)\//.test(f))
      .filter(([, text]) => /(?<![\w:-])(gap-8|space-y-8)(?![\w-])/.test(text))
      .map(([f]) => f)
    expect(bad).toEqual([])
  })

  it('changes nothing for a mouse: every class of density is scoped, but for the desktop base of the section gap and the inside of a card, which goes by the width', () => {
    const base = new Set(['gap-8', 'space-y-8'])
    for (const [name, value] of Object.entries(density))
      for (const c of (value as string).split(/\s+/).filter(Boolean))
        if (!base.has(c) && !c.startsWith('touch-hit'))
          expect(c, name).toMatch(
            name === 'CARD_EDGE' ? /^max-md:card-edge$/ : /^(?:[\w-]+:)*(?:phone|pointer-coarse):/,
          )
  })
})

describe('the bottom of the screen', () => {
  it('is kept free of what the focus is moved to, as the end of a page is', () => {
    expect(css).toMatch(/html \{[^}]*scroll-padding-bottom: calc\(var\(--bottom-inset\) \+ 0\.5rem\);/)
  })
})

describe('the size of the page on a phone', () => {
  // A bar that is still too wide while it measures itself made a phone zoom out for a moment, and the scroll that was put
  // back was cut to what that taller screen allows.
  it('never goes under the width of the screen', () => {
    const html: string = readFileSync('index.html', 'utf8')
    expect(html).toMatch(/name="viewport" content="[^"]*minimum-scale=1\.0/)
  })
  it('leaves the zoom to the person', () => {
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/maximum-scale|user-scalable/)
  })
})

describe('the counts of the sidebar', () => {
  it('sit in the middle of a touch row wherever they are, not where someone thought of it', () => {
    const centered = 'pointer-coarse:peer-data-[size=default]/menu-button:top-3'
    const files = Object.keys(sources).filter((f) => sources[f].includes(centered))
    expect(files).toEqual(['/src/components/ui/sidebar.tsx'])
  })
})
