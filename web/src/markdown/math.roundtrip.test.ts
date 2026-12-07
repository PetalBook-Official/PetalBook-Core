// Verification of the Markdown round trip for math notation, before any math
// rendering exists: `$...$` and `$$...$$` must come back from the editor
// byte for byte, and editing a nearby paragraph must not touch them.

import { describe, expect, it } from 'vitest'
import { fromMarkdown, roundtrip, toMarkdown } from './testHarness'
import type { DocJSON } from './index'

const nl = (md: string) => md.replace(/\n+$/, '') + '\n'

const cases: Record<string, string> = {
  'inline math': 'The area is $a^2$ here.',
  'inline math with a subscript': 'Take $x_1 + x_2$ and $y_{i}$.',
  'inline math with a backslash command': 'Sum $\\alpha + \\beta$ and $\\{a, b\\}$.',
  'inline math with a backslash before punctuation': 'Spacing $x\\,y$ and $a\\;b$ and $a\\!b$.',
  'inline math with asterisks': 'Convolution $f * g$ and $a*b*c$.',
  'inline math with a pipe': 'Absolute value $|x|$.',
  'display math': 'Before.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nAfter.',
  'multi-line display math': '$$\n\\begin{aligned}\na &= b + c \\\\\n  &= d_1 * d_2\n\\end{aligned}\n$$',
  'one-line display math': '$$x^2 + y^2 = z^2$$',
  'escaped dollars': '\\$5 and \\$6',
  prices: '$5 and $6',
  'a price range with a space': 'It costs $ 5 or $ 6.',
  'a dollar and a digit after the closing dollar': 'Costs $5 or $6.50 today.',
  'math in a code span': 'Use `$a^2$` and `$$x$$` literally.',
  'math in a code block': '```\n$a^2$\n$$\n\\int_0^1 x\\,dx\n$$\n```',
  'math in a list': '- one $a_1$\n- two $\\frac{1}{2}$',
  'math in a table cell': '| a | b |\n| --- | --- |\n| $x_1$ | $\\alpha$ |',
  'math in a quote': '> The sum $\\sum_i x_i$ holds.',
  'math in a heading': '## About $\\pi$',
  'math next to Chinese text': '圆的面积是$\\pi r^2$，周长是$2\\pi r$。',
}

describe('math: Markdown round trip', () => {
  for (const [name, source] of Object.entries(cases)) {
    it(`${name} comes back byte for byte`, () => {
      expect(roundtrip(source)).toBe(nl(source))
    })
  }
})

describe('math: editing a nearby paragraph', () => {
  const source = 'Intro text.\n\nInline $x_1 + \\alpha\\,y$ here.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nPrice \\$5 and $6.\n'
  it('leaves the bytes of the math untouched', () => {
    const doc = fromMarkdown(source)
    const first = doc.content![0]
    const edited: DocJSON = {
      ...doc,
      content: [{ ...first, content: [{ type: 'text', text: 'Intro text, edited.' }] }, ...doc.content!.slice(1)],
    }
    expect(toMarkdown(edited)).toBe(source.replace('Intro text.', 'Intro text, edited.'))
  })
})

const more: Record<string, string> = {
  'display math in a quote': '> Before\n>\n> $$\n> a_1 \\\\ b\\,c\n> $$',
  'display math in a list item': '- item\n\n  $$\n  \\frac{a}{b}\n  $$\n\n- next',
  'inline math over two lines': 'A formula $a +\nb$ in a paragraph.',
  'inline math with two dollar signs': 'Text $$a_1 + b\\,c$$ more.',
  'math in a table cell with a pipe': '| a |\n| --- |\n| $\\|x\\|$ |',
  'an escaped dollar inside math': 'It is $a \\$ b$ done.',
  'math with a line starting with a hash': '$$\n# not a heading\n- not a list\n$$',
  'math with a dollar line inside': '$$$\na\n$$\nb\n$$$',
  'bold around math': 'Some **bold $x_1$ text** here.',
  'math with underscores that look like emphasis': 'Both $a_b c_d$ and $*x* _y_$ stay.',
  'escaped dollar next to math': '\\$5 costs $x^2$ and \\$6.',
  'escaped dollar at the start of a list item': '- \\$5\n- \\$6',
  'empty display block': '$$\n$$',
}

describe('math: more places and shapes', () => {
  for (const [name, source] of Object.entries(more)) {
    it(`${name} comes back byte for byte`, () => {
      expect(roundtrip(source)).toBe(nl(source))
    })
  }
})

describe('math: what the document holds', () => {
  const inline = (md: string) => fromMarkdown(md).content![0].content!
  it('reads a formula as one node with its text unchanged', () => {
    expect(inline('a $x\\,y_1$ b')[1]).toEqual({ type: 'mathInline', attrs: { value: 'x\\,y_1', display: false } })
    expect(inline('a $$x$$ b')[1]).toEqual({ type: 'mathInline', attrs: { value: 'x', display: true } })
  })
  it('keeps prices as text', () => {
    expect(inline('$5 and $6')).toEqual([{ type: 'text', text: '$5 and $6' }])
    expect(inline('$5-$6')).toEqual([{ type: 'text', text: '$5-$6' }])
  })
  it('reads a block formula with its lines and indentation', () => {
    const doc = fromMarkdown('$$\n\\begin{a}\n  x\n\\end{a}\n$$')
    expect(doc.content![0]).toEqual({ type: 'mathBlock', attrs: { value: '\\begin{a}\n  x\n\\end{a}', meta: '' } })
  })
  it('reads an escaped dollar as a dollar that remembers its escape', () => {
    expect(inline('\\$5')).toEqual([
      { type: 'text', text: '$', marks: [{ type: 'escapedDollar' }] },
      { type: 'text', text: '5' },
    ])
  })
  it('does not read math inside code', () => {
    expect(inline('`$a$`')[0].marks).toEqual([{ type: 'code' }])
  })
})

describe('math: text typed in the editor stays text', () => {
  const para = (...content: DocJSON[]): DocJSON => ({ type: 'doc', content: [{ type: 'paragraph', content }] })
  const t = (text: string): DocJSON => ({ type: 'text', text })
  it('escapes a pair of dollar signs that would read as a formula', () => {
    expect(toMarkdown(para(t('see $E=mc^2$ here')))).toBe('see \\$E=mc^2$ here\n')
  })
  it('leaves prices alone', () => {
    expect(toMarkdown(para(t('costs $5 or $6.50')))).toBe('costs $5 or $6.50\n')
  })
  it('writes a formula that a digit follows with two dollar signs', () => {
    const doc = para({ type: 'mathInline', attrs: { value: 'x', display: false } }, t('5 apples'))
    expect(toMarkdown(doc)).toBe('$$x$$5 apples\n')
  })
  it('writes a formula Markdown cannot read back as the text it is', () => {
    const doc = para({ type: 'mathInline', attrs: { value: ' a $$ b ', display: false } })
    expect(toMarkdown(doc)).toBe('\\$ a \\$\\$ b \\$\n')
  })
  it('text of any dollar signs, spaces, digits and backslashes reads back as the same text', () => {
    // A small deterministic generator, so a failure can be repeated.
    let seed = 12345
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const alphabet = ['$', '$', 'a', '1', ' ', '\\', '*', '_', 'x']
    for (let n = 0; n < 6000; n++) {
      const len = 1 + Math.floor(next() * 14)
      let s = ''
      for (let i = 0; i < len; i++) s += alphabet[Math.floor(next() * alphabet.length)]
      s = s.trim()
      if (!s) continue
      const back = fromMarkdown(toMarkdown(para(t(s)))).content![0].content ?? []
      expect(
        back.every((c) => c.type === 'text'),
        JSON.stringify(s),
      ).toBe(true)
      expect(back.map((c) => c.text).join(''), JSON.stringify(s)).toBe(s)
    }
  })
})
