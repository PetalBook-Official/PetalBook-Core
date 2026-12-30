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

// The box is as high as a line, so it is in the middle of the first one as long as the text starts at its item's top.
describe('the text of a task', () => {
  it('starts at the height of its box', () => {
    const rules = [...css.matchAll(/^\.pb-prose (?:ul\[data-type="taskList"\] )?li[^{]*\{[^}]*\}/gm)].map((m) => m[0])
    const style = document.createElement('style')
    style.textContent = rules.join(' ')
    document.head.append(style)
    document.body.innerHTML =
      '<div class="pb-prose"><ul data-type="taskList"><li><label><input type="checkbox"></label><div><p>1</p></div></li></ul>' +
      '<ul><li><p>2</p><p>3</p></li></ul></div>'
    const top = (selector: string) => getComputedStyle(document.querySelector(selector)!).marginTop
    expect(top('li > div')).toBe('0px')
    expect(top('li > p + p')).toBe('4.8px')
    style.remove()
  })
})

// Read and edited they are other elements: the editor has a box around code.
describe('what stands apart from the text', () => {
  const rules = css.slice(css.indexOf('/* What stands apart from the text'), css.indexOf('.pb-prose h1,'))
  const read = '<div class="pb-code"><pre><code>x</code></pre></div>'
  const edited = `<div class="react-renderer node-codeBlock">${read}</div>`
  const raw = '<pre data-raw-block></pre>'
  const formula = '<div class="pb-math-block"></div>'
  // Each as it is read, and as it is edited.
  const blocks: [string, string][] = [
    [read, edited],
    [raw, raw],
    [formula, `<div class="react-renderer node-mathBlock">${formula}</div>`],
    ...[
      '<div class="tableWrapper"><table><tbody><tr><td><p>1</p></td></tr></tbody></table></div>',
      '<blockquote><p>q</p></blockquote>',
      '<p><span class="pb-picture"><img /></span></p>',
      '<p><span class="pb-math-inline" data-display></span></p>',
    ].map((html): [string, string] => [html, html]),
  ]
  const APART = '.node-codeBlock, .pb-code, pre[data-raw-block], .node-mathBlock, .pb-math-block, .tableWrapper'
  // (A quote around it is not it.)
  const block = () =>
    document.querySelector(APART) ??
    document.querySelector('.pb-picture, .pb-math-inline')?.closest('p') ??
    [...document.querySelectorAll('blockquote')].at(-1)!
  // The space above and below the first frame in this text, in its own em.
  const spaces = (html: string) => {
    document.head.innerHTML = `<style>${rules}</style>`
    document.body.innerHTML = `<div class="pb-prose">${html}</div>`
    const em = (el: Element, side: 'marginTop' | 'marginBottom') => {
      const by = [...document.styleSheets[0].cssRules].filter((r) => el.matches((r as CSSStyleRule).selectorText))
      expect(by.length).toBeGreaterThan(0)
      return getComputedStyle(el)[side]
    }
    const el = block()
    const inner = el.querySelector('.pb-code, .pb-math-block')
    if (inner) expect([em(inner, 'marginTop'), em(inner, 'marginBottom')].map(parseFloat)).toEqual([0, 0])
    return [em(el, 'marginTop'), em(el, 'marginBottom')]
  }

  it.each([
    ['between paragraphs', (x: string) => `<p>a</p>${x}<p>b</p>`],
    ['before a list', (x: string) => `<p>a</p>${x}<ul><li><p>b</p></li></ul>`],
    ['in an item, before another list', (x: string) => `<ul><li><p>a</p>${x}<ul><li>b</li></ul></li><li>c</li></ul>`],
    ['at the end of an item', (x: string) => `<ul><li><p>a</p>${x}</li><li><p>b</p></li></ul>`],
    ['in a quote', (x: string) => `<blockquote><p>a</p>${x}<p>b</p></blockquote>`],
  ])('has the same space above and below, read and edited: %s', (_, around) => {
    for (const [as, whenEdited] of blocks) {
      const [above, below] = spaces(around(as))
      expect(parseFloat(above), as).toBeGreaterThan(0)
      expect(below, as).toBe(above)
      expect(spaces(around(whenEdited)), whenEdited).toEqual([above, below])
    }
  })

  // A task is a row, and keeps the margins of what is in it: it has that of a frame at its end itself, and nobody twice.
  it('has it once at the end of a task, and of an item in a task', () => {
    const below = (html: string) => {
      const [, own] = spaces(html)
      const li = block().closest('li')!
      return [parseFloat(own), parseFloat(getComputedStyle(li).marginBottom) || 0].map((x) => x > 0)
    }
    const task = (x: string) =>
      `<ul data-type="taskList"><li><label><input type="checkbox" /></label><div><p>a</p>${x}</div></li></ul>`
    for (const frame of blocks.flat()) {
      expect(below(task(frame))).toEqual([false, true])
      expect(below(task(`<ul><li><p>b</p>${frame}</li></ul>`))).toEqual([true, false])
      expect(spaces(`<blockquote><p>a</p>${frame}</blockquote><p>b</p>`).map(parseFloat)[1]).toBe(0)
    }
  })
})

// The editor puts an image and a line break of no size beside it for the caret. Beside a block each has a line of its own,
// and the text below goes down by two lines as soon as the page is edited.
describe('a formula on a line of its own', () => {
  it('is a box in its line, drawn or being written, and not a block', () => {
    for (const part of ['view', 'inline-editor']) {
      const own = css.match(
        new RegExp(`^\\.pb-prose \\.pb-math-inline\\[data-display\\] \\.pb-math-${part} \\{([^}]*)\\}`, 'm'),
      )![1]
      const both = css.match(new RegExp(`^\\.pb-prose \\.pb-math-${part} \\{([^}]*)\\}`, 'm'))![1]
      expect((own.match(/display: ([^;]*);/) ?? both.match(/display: ([^;]*);/))![1], part).toBe('inline-block')
      expect(own, part).toContain('width: 100%;')
      expect(own, part).toContain('vertical-align: bottom;')
    }
  })
})
