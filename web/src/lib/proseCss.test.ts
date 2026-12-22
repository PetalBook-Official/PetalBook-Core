// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// index.css as written: the bundler would hand back the compiled stylesheet.
const css: string = readFileSync('src/index.css', 'utf8')

// WebKit draws the cursor from the bottom of the line before to the bottom of its own: as high as the lines are apart.
// They are closer on a phone, and nowhere else.
describe('the lines of the text', () => {
  const phone = css.match(/@media ([^{]*)\{\s*\.pb-prose \{([^}]*--prose-line:[^}]*)\}/)

  it('are 1.85 apart, for a mouse and on a tablet', () => {
    const base = css.match(/^\.pb-prose \{([^}]*)\}/m)![1]
    expect(base).toContain('--prose-line: 1.85;')
    expect(base).toContain('line-height: var(--prose-line);')
  })

  it('are 1.6 apart on a phone, upright or on its side', () => {
    expect(phone).not.toBeNull()
    expect(phone![2]).toContain('--prose-line: 1.6;')
    const queries = phone![1].split(',').map((q) => q.trim())
    expect(queries).toEqual(['(pointer: coarse) and (width < 48rem)', '(pointer: coarse) and (height < 28rem)'])
  })
})
