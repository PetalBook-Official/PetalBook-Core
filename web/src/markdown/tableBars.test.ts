import { describe, expect, it } from 'vitest'
import type { DocJSON } from './types'
import { fromMarkdown, normalize, toMarkdown } from './testHarness'

const p = (n: DocJSON): DocJSON => ({ type: 'paragraph', content: [n] })
const row = (type: string, ...cells: DocJSON[]): DocJSON => ({
  type: 'tableRow',
  content: cells.map((c) => ({ type, content: [p(c)] })),
})
const text = (t: string, code = false): DocJSON => ({
  type: 'text',
  text: t,
  ...(code ? { marks: [{ type: 'code' }] } : {}),
})
const formula = (value: string): DocJSON => ({ type: 'mathInline', attrs: { value, display: false } })
const table = (n: DocJSON): DocJSON => ({
  type: 'doc',
  content: [{ type: 'table', content: [row('tableHeader', n, text('h')), row('tableCell', n, text('b'))] }],
})

describe('a bar in a cell of a table', () => {
  it.each<[string, DocJSON, string]>([
    ['a condition', formula('P(A|B)'), '$P(A\\|B)$'],
    ['an absolute value', formula('|x|'), '$\\|x\\|$'],
    ['a norm', formula('\\|x\\|'), '$\\\\|x\\\\|$'],
    ['a new line before a bar', formula('a\\\\|b'), '$a\\\\\\|b$'],
    ['code', text('a|b', true), '`a\\|b`'],
    ['code with a backslash', text('a\\|b', true), '`a\\\\|b`'],
    ['code with two', text('a\\\\|b', true), '`a\\\\\\|b`'],
    ['code that ends with one', text('a\\', true), '`a\\`'],
    ['text', text('a|b'), 'a\\|b'],
    ['text with a backslash', text('a\\|b'), 'a\\\\\\|b'],
    ['text that ends with one', text('a\\'), 'a\\\\'],
  ])('%s stays in its cell', (_name, node, written) => {
    const md = toMarkdown(table(node))
    expect(md).toBe(`| ${written} | h |\n| --- | --- |\n| ${written} | b |\n`)
    expect(fromMarkdown(md)).toEqual(normalize(table(node)))
  })

  it('is not one outside a table', () => {
    const md = 'A norm $\\|x\\|$ and `a\\|b`.\n\n$\\|x\\|$ | b\n'
    expect(toMarkdown(fromMarkdown(md))).toBe(md)
    expect(fromMarkdown(md).content![0].content![1].attrs!.value).toBe('\\|x\\|')
  })

  it('leaves what follows the table as it is', () => {
    const md = '| a\\\\|b | c |\n| --- | --- |\n| d | e |\n\nf \\* g\\\nh\n\n- `i\\|j`\n'
    const doc = fromMarkdown(md)
    expect(doc.content!.map((n) => n.type)).toEqual(['table', 'paragraph', 'bulletList'])
    expect(toMarkdown(doc)).toBe(md.replace('a\\\\|b', 'a\\\\\\|b'))
  })
})
