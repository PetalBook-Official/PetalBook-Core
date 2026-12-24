// Texts that a save must not damage: what is written reads back as the same document, and a second save writes the
// same text again. Each case stands alone and in every container that can hold it.

import { describe, expect, it } from 'vitest'
import type { DocJSON } from './types'
import { fromMarkdown, normalize, toMarkdown } from './testHarness'

type Child = string | DocJSON
const inline = (c: Child[]) => c.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x))
const p = (...c: Child[]): DocJSON => ({ type: 'paragraph', ...(c.length ? { content: inline(c) } : {}) })
const doc = (...content: DocJSON[]): DocJSON => ({ type: 'doc', content })
const li = (...content: DocJSON[]): DocJSON => ({ type: 'listItem', content })
const ul = (...content: DocJSON[]): DocJSON => ({ type: 'bulletList', content })
const task = (...content: DocJSON[]): DocJSON => ({
  type: 'taskList',
  content: [{ type: 'taskItem', attrs: { checked: false }, content }],
})
const quote = (...content: DocJSON[]): DocJSON => ({ type: 'blockquote', content })
const note = (...content: DocJSON[]): DocJSON => ({ type: 'footnoteDef', attrs: { id: '1' }, content })
const noteRef: DocJSON = { type: 'footnoteRef', attrs: { id: '1' } }

// Writes the document, and checks that nothing changes when it is read and written again.
function saved(document: DocJSON): string {
  const written = toMarkdown(document)
  expect(fromMarkdown(written)).toEqual(normalize(document))
  expect(toMarkdown(fromMarkdown(written))).toBe(written)
  return written
}

// Writes a document whose text may gain a backslash, and checks that this happens only once.
const settled = (document: DocJSON): string => saved(fromMarkdown(toMarkdown(document)))

describe('an email address that Markdown takes only without angle brackets', () => {
  const long = `a@${'x'.repeat(64)}.com`
  const mail = (address: string, ...marks: string[]): DocJSON => ({
    type: 'text',
    text: address,
    marks: [{ type: 'link', attrs: { href: `mailto:${address}`, title: null } }, ...marks.map((type) => ({ type }))],
  })
  const bold = (text: string): DocJSON => ({ type: 'text', text, marks: [{ type: 'bold' }] })

  it.each(['root@web_1.local', 'a@b-.com', 'git@.git', long])('%s stays as it is in the file', (address) => {
    for (const text of [
      address,
      `Ask ${address}, or ${address}.`,
      `(${address})`,
      `邮箱：${address}。`,
      `mailto:${address}`,
      `xmpp:${address}`,
      `- ${address}`,
      `- [ ] ${address}`,
      `> ${address}`,
      `# ${address}`,
      `| a |\n| --- |\n| ${address} |`,
      `x[^1]\n\n[^1]: ${address}`,
      `**Ask ${address}** now`,
    ]) {
      const document = fromMarkdown(text)
      expect(JSON.stringify(document)).toContain(`"mailto:${address}"`)
      expect(saved(document)).toBe(`${text}\n`)
    }
  })

  it('is written with its target where the bare form would not read back as this link', () => {
    const link = '[a@b_c.com](mailto:a@b_c.com)'
    const a = mail('a@b_c.com')
    expect(saved(doc(p('x', a)))).toBe(`x${link}\n`)
    expect(saved(doc(p(a, 'x')))).toBe(`${link}x\n`)
    expect(saved(doc(p(a, '.org')))).toBe(`${link}.org\n`)
    expect(saved(doc(p('n/', a)))).toBe(`n/${link}\n`)
    expect(saved(doc(p({ type: 'mathInline', attrs: { value: 'x', display: false } }, mail('1@b_c.com'))))).toBe(
      '$x$[1@b_c.com](mailto:1@b_c.com)\n',
    )
    expect(saved(doc(p(bold('x'), a)))).toBe(`**x**${link}\n`)
    expect(saved(doc(p(a, { type: 'image', attrs: { src: 's', alt: 'i', title: null } })))).toBe(`${link}![i](s)\n`)
    // An underscore first would open emphasis.
    expect(saved(doc(p(mail('_x@y_.org'))))).toMatch(/^\[.*\]\(mailto:_x@y_.org\)\n$/)
    // Not an address at all: "<ann>" would be an HTML tag.
    expect(saved(doc(p(mail('ann'))))).toBe('[ann](mailto:ann)\n')
    expect(saved(doc(p(mail('b'))))).toBe('[b](mailto:b)\n')
  })

  it('leaves other addresses as they were written before', () => {
    expect(saved(fromMarkdown('Ask a@b.com now'))).toBe('Ask <a@b.com> now\n')
    expect(saved(doc(p(mail('a@b_c.com', 'bold'))))).toBe('[**a@b_c.com**](mailto:a@b_c.com)\n')
  })

  it('does not add to a file that already has brackets too many', () => {
    const once = saved(fromMarkdown('<<root@web_1.local>>'))
    expect(once.replaceAll('\\', '')).toBe('<<root@web_1.local>>\n')
  })
})

describe('a display formula with line breaks at the start of a line', () => {
  const tex = '\\begin{aligned}\n    a\n    \\end{aligned}'
  const math = (value: string): DocJSON => ({ type: 'mathInline', attrs: { value, display: true } })
  const within = (first: string, rest: string, text: string) =>
    text
      .split('\n')
      .map((line, i) => (i === 0 ? first + line : line ? rest + line : rest.trimEnd()))
      .join('\n')

  it.each([
    ['text, and an empty formula', 'n\n    $$\n    $$\n\nafter'],
    ['a hard break', 'so\\\n    $$\n    a$$ x\n\nafter'],
  ])('keeps the indent that makes it part of the line before (%s)', (_, text) => {
    for (const source of [
      text,
      within('- ', '  ', text),
      within('- [ ] ', '  ', text),
      within('> ', '> ', text),
      `x[^1]\n\n${within('[^1]: ', '    ', text)}`,
    ])
      expect(saved(fromMarkdown(source))).toBe(`${source}\n`)
  })

  it('needs no indent where text follows its first dollar signs', () => {
    expect(saved(fromMarkdown(`so\n    $$${tex}$$\n\nafter`))).toBe(`so\n$$${tex}$$\n\nafter\n`)
  })

  // A formula first in a paragraph, a list item, a quote and a note: what is written, and what is read.
  const first = (value: string, written: string, read: string) => {
    const at = (tex: string) => [p(math(tex), ' x'), p('after')]
    const text = `${written} x\n\nafter`
    const places: [(b: DocJSON[]) => DocJSON, string][] = [
      [(b) => doc(...b), text],
      [(b) => doc(ul(li(...b), li(p('z')))), `${within('- ', '  ', text)}\n\n- z`],
      [(b) => doc(quote(...b), p('z')), `${within('> ', '> ', text)}\n\nz`],
      [(b) => doc(p('x', noteRef), note(...b)), `x[^1]\n\n${within('[^1]: ', '    ', text)}`],
    ]
    for (const [place, whole] of places) {
      expect(toMarkdown(place(at(value)))).toBe(`${whole}\n`)
      expect(fromMarkdown(whole)).toEqual(normalize(place(at(read))))
      expect(toMarkdown(fromMarkdown(whole))).toBe(`${whole}\n`)
    }
  }

  it.each([
    ['an aligned formula', '\n\\begin{aligned}\n    a &= b\n\\end{aligned}', ' \\begin{aligned} a &= b \\end{aligned}'],
    ['an escaped percent sign', '\n5\\%\n+ b', ' 5\\% + b'],
    ['a percent sign in an address', '\n\\url{a%b}\nc', ' \\url{a%b} c'],
    ['a backslash at the end of a line', '\na\\\n  b', ' a\\ b'],
    ['a line of a list', 'a\n- b', 'a - b'],
    ['nothing in it', '\n    ', ' '],
  ])('is one line where it comes first and would open a block or end the paragraph (%s)', (_, value, joined) => {
    first(value, `$$${joined}$$`, joined)
  })

  it('keeps its lines behind an empty link where it comes first and has a comment', () => {
    for (const value of ['\na % why\n  b', '\na \\\\% why\nb']) first(value, `[]()$$${value}$$`, value)
    first('a % why\n  b', '$$a % why\n  b$$', 'a % why\n  b')
  })

  it('is one line where a heading begins with it', () => {
    for (const level of [1, 3]) {
      const heading: DocJSON = { type: 'heading', attrs: { level }, content: [math('a\nb')] }
      const written = toMarkdown(doc(heading, p('z')))
      expect(written).toBe(`${'#'.repeat(level)} $$a b$$\n\nz\n`)
      expect(toMarkdown(fromMarkdown(written))).toBe(written)
    }
  })

  it('needs nothing in a task, whose box stands before it', () => {
    expect(saved(doc(task(p(math('a\nb')), p('after'))))).toBe('- [ ] $$a\n  b$$\n\n  after\n')
  })

  it('stays on one line in a table cell', () => {
    const cell = (type: string, ...c: Child[]): DocJSON => ({
      type: 'tableRow',
      content: [{ type, content: [p(...c)] }],
    })
    const table = doc({ type: 'table', content: [cell('tableHeader', 'h'), cell('tableCell', math('a\nb'))] }, p('z'))
    expect(toMarkdown(table)).toBe('| h |\n| --- |\n| $$a b$$ |\n\nz\n')
  })

  it('does not open a block with its closing dollar signs', () => {
    const written = toMarkdown(doc(p('x ', math('a\n')), p('after')))
    expect(written).toBe('x $$a\n    $$\n\nafter\n')
    expect(saved(fromMarkdown(written))).toBe(written)
    // A dollar sign later in the line keeps it from being a block.
    expect(saved(fromMarkdown('x $$a\n$$ costs 5$'))).toBe('x $$a\n$$ costs 5$\n')
  })

  it('keeps its bytes when a dollar sign follows on its last line, wherever that stands', () => {
    for (const text of [
      '**x $$a\n$$** costs 5$',
      '*x $$a\n$$* and $b$',
      'x $$a\n$$ **$b$**',
      'x $$a\n$$ **\\$5**',
      'x $$a\n$$ [$b$](u)',
      '[x $$a\n$$](u$)',
      'x $$a\n$$ ![i](s$)',
      '*x $$a\n$$* $$b\n    c$$',
      '[x $$a\n$$](u) $$b\n    $$',
      '- **x $$a\n  $$** costs 5$',
    ])
      expect(saved(fromMarkdown(text))).toBe(`${text}\n`)
  })

  it('opens no block when the dollar sign after it stands on a later line', () => {
    const strong = (...c: Child[]) => inline(c).map((n) => ({ ...n, marks: [{ type: 'bold' }] }))
    const link: DocJSON = {
      type: 'text',
      text: 'l\n5$',
      marks: [{ type: 'link', attrs: { href: 'u', title: null } }],
    }
    const tag: DocJSON = { type: 'rawInline', attrs: { value: '<b title="\n$">' } }
    for (const later of [strong('y', { type: 'hardBreak' }, '5$ z'), [link], [tag]]) {
      const written = toMarkdown(doc(p('x ', math('a\n'), ' ', ...later), p('after')))
      expect(written).toMatch(/^x \$\$a\n {4}\$\$ /)
      expect(saved(fromMarkdown(written))).toBe(written)
      expect(fromMarkdown(written).content).toHaveLength(2)
    }
  })

  it('counts a tab from the edge of the page', () => {
    expect(saved(fromMarkdown('x $$a\n\t$$\n\nafter'))).toBe('x $$a\n\t$$\n\nafter\n')
    const blocks = [p('x ', math('a\n\t')), p('after')]
    for (const [document, start] of [
      [doc(ul(li(...blocks)), p('z')), '- x $$a\n      $$\n\n  after\n'],
      [doc(quote(...blocks), p('z')), '> x $$a\n>     $$\n>\n> after\n'],
      [doc(p('x', noteRef), note(...blocks)), 'x[^1]\n\n[^1]: x $$a\n    \t$$\n\n    after\n'],
    ] as const) {
      const written = toMarkdown(document)
      expect(written.startsWith(start), written).toBe(true)
      expect(saved(fromMarkdown(written))).toBe(written)
      expect(JSON.stringify(fromMarkdown(written))).not.toContain('mathBlock')
    }
  })

  it('is one line everywhere in a heading of level 3 to 6', () => {
    const strong = { ...math('a\n  b'), marks: [{ type: 'bold' }] }
    const single: DocJSON = { type: 'mathInline', attrs: { value: 'a\nb', display: false } }
    for (const [content, text] of [
      [['x ', math('a\nb')], 'x $$a b$$'],
      [[math('a% c\nb')], '$$a b$$'],
      [['x ', math('a\n')], 'x $$a $$'],
      [[strong], '**$$a b$$**'],
      [['x ', single, ' y'], 'x $a b$ y'],
    ] as [Child[], string][])
      for (const level of [3, 6]) {
        const heading: DocJSON = { type: 'heading', attrs: { level }, content: inline(content) }
        const written = toMarkdown(doc(heading, p('after')))
        expect(written).toBe(`${'#'.repeat(level)} ${text}\n\nafter\n`)
        expect(saved(fromMarkdown(written))).toBe(written)
      }
  })

  it('is written as before where no block could open', () => {
    for (const text of ['x $$a\nb$$ y', '$$a$b\nc$$ y', '$$a$$ y', '**$$a\nb$$** y'])
      expect(saved(fromMarkdown(text))).toBe(`${text}\n`)
  })
})

describe('an HTML block without its end mark', () => {
  const raw = (value: string): DocJSON => ({ type: 'rawBlock', attrs: { value } })
  const kinds: [string, string][] = [
    ['<!-- todo', '<!-- todo -->'],
    ['<!--\ntodo\n', '<!--\ntodo\n-->'],
    ['<pre>\n\n  a', '<pre>\n\n  a</pre>'],
    ['<PRE class="x"', '<PRE class="x"></PRE>'],
    ['<script>\nlet a // b', '<script>\nlet a // b</script>'],
    ['<style>\na {}', '<style>\na {}</style>'],
    ['<textarea>a', '<textarea>a</textarea>'],
    ['<?php a', '<?php a ?>'],
    ['<!x', '<!x>'],
    ['<![CDATA[a', '<![CDATA[a]]>'],
  ]
  const places: Record<string, (...blocks: DocJSON[]) => DocJSON> = {
    'at the top level': (...b) => doc(...b),
    'in a list item': (...b) => doc(ul(li(p('i'), ...b), li(p('j')))),
    'in a list item with an empty first line': (...b) => doc(ul(li(p(), ...b), li(p('j')))),
    'in a task': (...b) => doc(task(p('i'), ...b)),
    'in a quote': (...b) => doc(quote(...b), p('j')),
    'in a note': (...b) => doc(p('x', noteRef), note(...b)),
  }
  const after: DocJSON[][] = [
    [p('z'), p('more')],
    [p(), p('z')],
    [ul(li(p('z')))],
    [{ type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'z' }] }, p('z')],
    [raw('<!-- b -->'), p('z')],
  ]

  for (const [place, at] of Object.entries(places)) {
    it(`gets its end mark when something follows it ${place}`, () => {
      for (const [open, closed] of kinds)
        for (const rest of after) {
          const written = toMarkdown(at(raw(open), ...rest))
          expect(fromMarkdown(written)).toEqual(normalize(at(raw(closed), ...rest)))
          expect(toMarkdown(fromMarkdown(written))).toBe(written)
        }
    })
  }

  it('adds only the end mark to the text', () => {
    expect(toMarkdown(doc(raw('<!-- todo'), p('z'), p('more')))).toBe('<!-- todo -->\n\nz\n\nmore\n')
  })

  it('is left as it is when nothing follows it, or when it has its end', () => {
    for (const [open, closed] of kinds) {
      const last = open.replace(/\n$/, '')
      expect(toMarkdown(doc(p('a'), raw(last)))).toBe(`a\n\n${last}\n`)
      expect(saved(doc(raw(closed), p('z')))).toBe(`${closed}\n\nz\n`)
    }
    for (const html of ['<div>\na', '<details>', '<b>', '<pre>a</pre> b', '<!-->', '<?>', '<pre-x>'])
      expect(saved(doc(raw(html), p('z')))).toBe(`${html}\n\nz\n`)
  })

  it('does not grow when it comes last in a list item, a task, a quote or a note', () => {
    for (const [text, written] of [
      ['- <!-- a\n- b', '- <!-- a\n- b\n'],
      ['- <!-- a\n\nz', '- <!-- a\n\nz\n'],
      ['1. x\n\n   <pre>\n   q\n2. b', '1. x\n\n   <pre>\n   q\n\n2. b\n'],
      ['- [ ] x\n\n  <!-- a\n- [ ] b', '- [ ] x\n\n  <!-- a\n\n- [ ] b\n'],
      ['x[^1]\n\n[^1]: <!-- n\n\nz', 'x[^1]\n\n[^1]: <!-- n\n\nz\n'],
      ['- > <!-- a\n- b', '- > <!-- a\n- b\n'],
      ['> <!-- a\n\nz', '> <!-- a\n\nz\n'],
    ])
      expect(saved(fromMarkdown(text))).toBe(written)
    // What a page held before, with the lines that had been added.
    const grown = doc(ul(li(p('i'), raw('<pre>\n a \n\n \n\n')), li(p('j'))))
    expect(saved(grown)).toBe('- i\n\n  <pre>\n   a \n\n- j\n')
  })

  it('has the brackets of its end in pairs, as the reader takes them', () => {
    for (const [open, closed] of [
      ['<![CDATA[a]', '<![CDATA[a] ]]>'],
      ['<![CDATA[x[0]', '<![CDATA[x[0] ]]>'],
      ['<![CDATA[a]]]>', '<![CDATA[a]]]>]]>'],
      ['<![CDATA[a]\n]]>', '<![CDATA[a]\n]]>'],
    ]) {
      const written = toMarkdown(doc(raw(open), p('z'), p('y')))
      expect(written).toBe(`${closed}\n\nz\n\ny\n`)
      expect(saved(fromMarkdown(written))).toBe(written)
      expect(fromMarkdown(written).content).toHaveLength(3)
    }
  })
})

it('a formula with a long run of spaces is written at once', () => {
  const value = `a${' '.repeat(300_000)}\n b\n`
  const formula: DocJSON = { type: 'mathInline', attrs: { value, display: true } }
  expect(toMarkdown(doc(p('x ', formula, ' y')))).toBe(`x $$${value}    $$ y\n`)
})

describe('a paragraph that begins with a tag which opens an HTML block', () => {
  it.each(['pre', 'script', 'style', 'textarea'])('stays a paragraph (%s)', (tag) => {
    const first = p({ type: 'rawInline', attrs: { value: `<${tag}>` } }, 'q')
    expect(saved(doc(first, p('z')))).toBe(`[]()<${tag}>q\n\nz\n`)
    expect(saved(doc(ul(li(first, p('z')))))).toBe(`- []()<${tag}>q\n\n  z\n`)
    expect(saved(doc(quote(first), p('z')))).toBe(`> []()<${tag}>q\n\nz\n`)
    expect(saved(doc(p('x', noteRef), note(first, p('z'))))).toBe(`x[^1]\n\n[^1]: []()<${tag}>q\n\n    z\n`)
    // The box of a task stands before it.
    expect(saved(doc(task(first, p('z'))))).toBe(`- [ ] <${tag}>q\n\n  z\n`)
  })
})

describe('two dollar signs with text after them', () => {
  const aligned = '$$\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}$$'
  const after = '\n\n## Next\n\nMore.'
  const within = (first: string, rest: string, text: string) =>
    text
      .split('\n')
      .map((line, i) => (i === 0 ? first + line : line ? rest + line : rest.trimEnd()))
      .join('\n')
  const everywhere = (text: string) => [
    text,
    within('- ', '  ', text),
    within('1. ', '   ', text),
    within('- [ ] ', '  ', text),
    within('> ', '> ', text),
    within('- > ', '  > ', text),
    `x[^1]\n\n${within('[^1]: ', '    ', text)}`,
  ]

  it('are a formula of the paragraph where others close it there, and nothing after it is taken in', () => {
    for (const formula of [aligned, `So:\n${aligned}`, `${aligned} as said`, '$$a\n= b$$', '$$ a\nb $$'])
      for (const text of everywhere(formula + after)) {
        const document = fromMarkdown(text)
        expect(JSON.stringify(document), text).toContain('"mathInline"')
        expect(JSON.stringify(document), text).not.toContain('"mathBlock"')
        expect(JSON.stringify(document), text).toContain('"heading"')
        expect(saved(document)).toBe(`${text}\n`)
      }
  })

  it('are text where nothing closes them, and hide nothing', () => {
    for (const text of ['$$ a night', '$$$ a night', '$$\\begin{x}\na\n\nb\\end{x}$$', '$$ a night\n\n$$\nx\n$$'])
      for (const whole of everywhere(text + after)) {
        const document = fromMarkdown(whole)
        expect(JSON.stringify(document), whole).toContain('"heading"')
        expect(settled(document).replaceAll('\\$', '$')).toBe(`${whole}\n`)
      }
  })

  it('open a block where a line of dollar signs closes it, as before', () => {
    for (const block of ['$$\\begin{x}\na\n\\end{x}\n$$', '$$$x\na $$ b\n\nc\n$$$', '$$\na\n\nb\n$$'])
      // The box of a task stands before the dollar signs, which so open no block.
      for (const text of everywhere(block + after).filter((t) => !t.startsWith('- [ ]'))) {
        const document = fromMarkdown(text)
        expect(JSON.stringify(document), text).toContain('"mathBlock"')
        expect(saved(document)).toBe(`${text}\n`)
      }
    // An empty line in a formula that has a text after its two dollar signs needs three.
    const block: DocJSON = { type: 'mathBlock', attrs: { value: 'a\n\nb', meta: 'x' } }
    expect(saved(doc(block, p('z')))).toBe('$$$x\na\n\nb\n$$$\n\nz\n')
  })

  it('are not closed by a line outside their quote or list item', () => {
    for (const text of ['> $$a\n$$\nb\n$$\n\nz', '- $$a\n$$\nb\n$$\n\nz']) {
      const document = fromMarkdown(text)
      expect(document.content!.map((n) => n.type).slice(1)).toEqual(['mathBlock', 'paragraph'])
      expect(JSON.stringify(document.content![0])).toContain('$$a')
      expect(settled(document).replaceAll('\\$', '$')).toBe(`${text.replace('$$a\n', '$$$$a\n\n')}\n`)
    }
  })

  it('stand on one line where a line of the formula would end the paragraph', () => {
    const math = (value: string): DocJSON => ({ type: 'mathInline', attrs: { value, display: true } })
    for (const line of ['- b', '+ b', '# b', '> b', '1. b', '===', '---', '<b', '```'])
      expect(saved(fromMarkdown(toMarkdown(doc(p(math(`a\n${line}`)), p('z')))))).toBe(`$$a ${line}$$\n\nz\n`)
  })

  it('are found at once in a long page', () => {
    const start = performance.now()
    fromMarkdown('$$a\n\n'.repeat(3000))
    fromMarkdown('$$$a\n\n'.repeat(3000))
    fromMarkdown('$$a\n'.repeat(3000))
    expect(performance.now() - start).toBeLessThan(20_000)
  })
})

describe('an address with dollar signs', () => {
  const url = 'https://h.com/odata/Items?$filter=a&$top=5'
  const link = (text: string, href: string): DocJSON => ({
    type: 'text',
    text,
    marks: [{ type: 'link', attrs: { href, title: null } }],
  })
  it('is written whole when it is its own text', () => {
    for (const address of [url, 'https://h.com/?$a=1'])
      for (const [before, after] of [
        ['API: ', ' ok'],
        ['- ', ''],
        ['# ', ''],
        ['| a |\n| --- |\n| ', ' |'],
      ])
        expect(saved(fromMarkdown(before + address + after))).toContain(`<${address}>`)
  })
  it('does not close a formula with a dollar sign of the text', () => {
    const text = (node: DocJSON): string => (node.text ?? '') + (node.content ?? []).map(text).join('')
    const long = link(url, url)
    for (const [content, written] of [
      [
        [link('www.h.com?$a=1&$b', 'http://www.h.com?$a=1&$b'), ' ok'],
        '[www.h.com?$a=1&$b](http://www.h.com?$a=1&$b) ok',
      ],
      [[link('www.h.com?$a=1', 'http://www.h.com?$a=1'), ' ok'], '[www.h.com?$a=1](http://www.h.com?$a=1) ok'],
      [['costs $5 ', link('q', 'https://x?$a'), ' ok'], 'costs $5 [q](https://x?$a) ok'],
      [['costs $5 ', long, ' or 6$'], `costs $5 <${url}> or 6$`],
      [[link('q $5', 'u?$a'), link('r', 'v?$b')], '[q $5](u?$a)[r](v?$b)'],
    ] as [Child[], string][]) {
      const once = settled(doc(p(...content)))
      expect(once.replaceAll('\\$', '$')).toBe(`${written}\n`)
      expect(text(fromMarkdown(once))).toBe(text(doc(p(...content))))
    }
    expect(saved(fromMarkdown(`[q](${url}) ok`))).toBe(`[q](${url}) ok\n`)
  })
})

it('a dollar sign before a line break opens no formula with a later one', () => {
  expect(settled(doc(p('5 $', { type: 'hardBreak' }, 'or 6$')))).toBe('5 \\$\\\nor 6$\n')
})

it('a line of blanks in the code of a note does not grow', () => {
  const text = 'x[^1]\n\n[^1]: ```\n    a\n    \n    b\n    ```'
  expect(saved(fromMarkdown(text))).toBe(`${text.replace('\n    \n', '\n\n')}\n`)
  const deeper = 'x[^1]\n\n[^1]: ```\n    a\n      \n    b\n    ```'
  expect(saved(fromMarkdown(deeper))).toBe(`${deeper}\n`)
})

it('what follows a nested list that begins an item keeps its empty line', () => {
  for (const text of ['- - a\n  - b\n\n  | h |\n  | --- |\n  | c |', '- - a\n\n  z', '- 1. a\n\n  > z', '- - a\n- b'])
    expect(saved(fromMarkdown(text))).toBe(`${text}\n`)
})
