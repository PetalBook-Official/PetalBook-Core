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
  'inline math with a backslash before punctuation': 'Spacing $x\\,y$ and $a\;b$ and $a\\!b$.',
  'inline math with asterisks': 'Convolution $f * g$ and $a*b*c$.',
  'inline math with a pipe': 'Absolute value $|x|$.',
  'display math': 'Before.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nAfter.',
  'multi-line display math': '$$\n\\begin{aligned}\na &= b + c \\\\\n  &= d_1 * d_2\n\\end{aligned}\n$$',
  'one-line display math': '$$x^2 + y^2 = z^2$$',
  'escaped dollars': '\\$5 and \\$6',
  'prices': '$5 and $6',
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
