// @vitest-environment jsdom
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

describe('the paragraphs of the text', () => {
  const phone = css.match(/@media \(pointer: coarse\) and \(width < 48rem\)[^{]*\{\n(\s*\.pb-prose \{[\s\S]*?)\n\}/)![1]

  // With the closer lines, the end of one and the start of the next would read as one block.
  it('have a space before them on a phone, but for the one a heading stands over', () => {
    const rule = phone.match(/([^{}]*)\{\s*margin-top: 0\.6em;\s*\}/)
    expect(rule).not.toBeNull()
    const style = document.createElement('style')
    style.textContent = `${css.match(/^\.pb-prose p \{[^}]*\}/m)![0]} ${rule![0]}`
    document.head.append(style)
    document.body.innerHTML =
      '<div class="pb-prose"><p>1</p><p>2</p><h2>3</h2><p>4</p><ul><li><p>5</p></li></ul><p>6</p>' +
      '<blockquote><p>7</p><p>8</p></blockquote></div>'
    const spaced = [...document.querySelectorAll('p')].filter((p) => getComputedStyle(p).marginTop !== '0px')
    expect(spaced.map((p) => p.textContent)).toEqual(['2', '6', '8'])
    style.remove()
  })
})
