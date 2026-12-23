// @vitest-environment jsdom
// Raw HTML, formulas and the rest put into a table cell, and copied HTML that only claims to be raw.

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { paste } from '@/markdown/testTyping'
import { parser } from '@/markdown/processors'
import { destroyEditors } from '@/testing/editors'
import { cursorIn, markdownOf, pageEditor } from './pageTestKit'

afterEach(destroyEditors)

const TABLE = '| a | b |\n| - | - |\n| cell | 2 |\n'

function inCell() {
  const editor = pageEditor(TABLE)
  cursorIn(editor, 'cell')
  return editor
}

function copyOf(markdown: string) {
  const editor = pageEditor(markdown)
  editor.commands.selectAll()
  const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content())
  return { html: dom.innerHTML, text }
}

const values = (editor: Editor, type: string) => {
  const out: string[] = []
  editor.state.doc.descendants((n) => {
    if (n.type.name === type) out.push(String(n.attrs.value ?? n.attrs.id))
  })
  return out
}

// The saved page reads back as the same table, two cells wide, and saves the same again.
function sameTableOnReopening(editor: Editor) {
  const saved = markdownOf(editor)
  const again = markdownToDoc(saved)
  expect(again.content).toHaveLength(1)
  const rows = again.content![0].content!
  expect(rows.map((r) => r.content!.length)).toEqual([2, 2])
  expect(docToMarkdown(again)).toBe(saved)
  return saved
}

describe('raw HTML in a table cell', () => {
  const chips = {
    'a newline in a tag': '<img\nsrc="x.png">',
    'a pipe in an attribute': '<img alt="a|b" src="x">',
    'a pipe after backslashes': '<img alt="a\\\\|b" src="x">',
  }
  for (const [name, value] of Object.entries(chips)) {
    for (const [around, marks] of Object.entries({
      alone: [],
      'in a link': [{ type: 'link', attrs: { href: 'https://example.com' } }],
      bold: [{ type: 'bold' }],
    })) {
      it(`${name}, ${around}, keeps the table`, () => {
        const editor = inCell()
        editor.commands.insertContent({ type: 'rawInline', attrs: { value }, marks })
        sameTableOnReopening(editor)
        expect(values(pageEditor(markdownOf(editor)), 'rawInline')).toEqual([value.replace('\n', ' ')])
      })
    }
  }

  it('a pipe already written `\\|` is read as the pipe and written the same', () => {
    const md = '| a | b |\n| --- | --- |\n| <img alt="a\\|b"> | 2 |\n'
    const editor = pageEditor(md)
    expect(values(editor, 'rawInline')).toEqual(['<img alt="a|b">'])
    expect(markdownOf(editor)).toBe(md)
  })
})

// One example of each block the schema has, with a word that must survive the paste.
const BLOCKS: Record<string, [string, string]> = {
  paragraph: ['word', 'word'],
  heading: ['## word', 'word'],
  blockquote: ['> word', 'word'],
  bulletList: ['- word', 'word'],
  orderedList: ['1. word', 'word'],
  listItem: ['- word', 'word'],
  taskList: ['- [ ] word', 'word'],
  taskItem: ['- [x] word', 'word'],
  codeBlock: ['```\nword\n```', 'word'],
  horizontalRule: ['one\n\n---\n\ntwo', '---'],
  rawBlock: ['<div>\nword\n</div>', 'word'],
  mathBlock: ['$$\nword\n+1\n$$', 'word'],
  footnoteDef: ['[^1]: word', 'word'],
  table: ['| word |\n| - |\n| 1 |', 'word'],
  tableRow: ['| word |\n| - |\n| 1 |', 'word'],
  tableCell: ['| h |\n| - |\n| word |', 'word'],
  tableHeader: ['| word |\n| - |\n| 1 |', 'word'],
}

describe('pasting blocks into a table cell', () => {
  it('has an example of every block of the schema', () => {
    const { nodes } = pageEditor().schema
    const blocks = Object.values(nodes).filter((n) => n.isBlock && n.name !== 'doc')
    expect(blocks.map((n) => n.name).filter((name) => !(name in BLOCKS))).toEqual([])
  })

  it.each(Object.entries(BLOCKS))('%s does not vanish', (_, [markdown, word]) => {
    const editor = inCell()
    editor.commands.setTextSelection({ from: editor.state.selection.from - 1, to: editor.state.selection.from + 3 })
    paste(editor, copyOf(`${markdown}\n`))
    const saved = markdownOf(editor)
    // Below the delimiter row, which has dashes of its own.
    expect(saved.split('\n').slice(2).join('\n')).toContain(word)
    const again = markdownToDoc(saved)
    expect(docToMarkdown(again)).toBe(saved)
  })

  it('a raw block becomes its lines', () => {
    const editor = inCell()
    paste(editor, copyOf('<div a="x|y">\nword\n</div>\n'))
    const saved = sameTableOnReopening(editor)
    expect(saved).toContain('<br>word<br>')
  })
})

describe('copied HTML that is not what it says', () => {
  const into = (html: string) => {
    const editor = pageEditor()
    paste(editor, { html, text: 'x' })
    return editor
  }

  it.each([
    ['<pre data-raw-block># H</pre>', 'rawBlock'],
    ['<pre data-raw-block value="# H">&lt;p&gt;a&lt;/p&gt;\n\n# H</pre>', 'rawBlock'],
    ['<pre data-raw-block><kbd>K</kbd></pre>', 'rawBlock'],
    ['<p>a <code data-raw-inline>**b**</code></p>', 'rawInline'],
    ['<p>a <code data-raw-inline>&lt;i&gt;b&lt;/i&gt;</code></p>', 'rawInline'],
  ])('%s is read as code', (html, type) => {
    const editor = into(html)
    expect(values(editor, type)).toEqual([])
    expect(editor.state.doc.textContent).not.toBe('')
  })

  it.each(['', ' ', 'a b', 'a]b', '[a', 'a\\', 'a|b', 'a&b'])('a footnote id %j is refused', (id) => {
    const editor = into(`<p>t<sup data-footnote-ref="${id}">n</sup></p><aside data-footnote-def="${id}">d</aside>`)
    expect(values(editor, 'footnoteRef')).toEqual([])
    expect(values(editor, 'footnoteDef')).toEqual([])
    expect(editor.state.doc.textContent).toContain('d')
  })

  it.each([
    'a <img\nsrc="x.png"> b',
    'a </span> <!-- c --> <div> b',
    'a <!--> b <?php x ?> c <!DOCTYPE html> d <![CDATA[x]]> e',
    'a <a b c=d e="f>g" h=\'i\' /> b',
    `a <img src="data:image/png;base64,${'A'.repeat(20000)}"> b`,
    '  <div>\n  x\n  </div>',
    '<!-- a\n\nb -->',
    '<pre>\n\nx\n</pre>',
  ])('%j still comes back', (markdown) => {
    const from = pageEditor(`${markdown}\n`)
    const editor = pageEditor()
    paste(editor, copyOf(`${markdown}\n`))
    expect(markdownOf(editor)).toBe(markdownOf(from))
  })
})

// The Markdown parser takes much longer than the text is long on some of it, so pasted text is not given to it.
describe('crafted text claiming to be raw', () => {
  const crafted = `<${'![*_'.repeat(50)}>`
  it.each([
    ['code data-raw-inline', 'code', crafted],
    ['pre data-raw-block', 'pre', crafted],
    ['pre data-raw-block after a block of HTML', 'pre', `<div>\n\n${crafted}`],
  ])('in a %s is refused without the full parser', (_, tag, value) => {
    const parse = vi.spyOn(parser, 'parse')
    const el = document.createElement(tag)
    el.setAttribute(tag === 'pre' ? 'data-raw-block' : 'data-raw-inline', '')
    el.textContent = value
    const editor = pageEditor()
    paste(editor, { html: el.outerHTML, text: 'x' })
    expect(parse).not.toHaveBeenCalled()
    expect(values(editor, tag === 'pre' ? 'rawBlock' : 'rawInline')).toEqual([])
    parse.mockRestore()
  })
})

describe('a formula put on one line', () => {
  it.each([
    ['a % c\nb', 'a  b'],
    ['a % c\n% d\nb', 'a   b'],
    ['50\\% of\nb', '50\\% of b'],
    ['a \\\\% c\nb', 'a \\\\ b'],
  ])('%j loses its comments, not what follows them', (value, line) => {
    const block = inCell()
    const el = document.createElement('div')
    el.setAttribute('data-math-block', '')
    el.setAttribute('data-value', value)
    paste(block, { html: el.outerHTML, text: 'x' })
    expect(values(block, 'mathInline')).toEqual([line])
    const inline = inCell()
    inline.commands.insertContent({ type: 'mathInline', attrs: { value, display: true } })
    expect(markdownOf(inline)).toContain(`$$${line}$$`)
  })
})

describe('a footnote label typed with a backslash', () => {
  it.each(['x[^a\\\\]\n\n[^a\\\\]: n\n', 'x[^x\\\\y]\n\n[^x\\\\y]: n\n'])('%j does not grow at each save', (md) => {
    const once = docToMarkdown(markdownToDoc(md))
    expect(once.length).toBeLessThanOrEqual(md.length)
    expect(docToMarkdown(markdownToDoc(once))).toBe(once)
  })
})

describe('marks round a footnote or a line break', () => {
  it.each(['**a[^1] b**\n\n[^1]: n\n', '[a[^1]](u)\n\n[^1]: n\n', '| **a<br>b** |\n| --- |\n| [c<br>d](u) |\n'])(
    '%j is unchanged',
    (md) => {
      expect(markdownOf(pageEditor(md))).toBe(md)
    },
  )

  it.each(['bold', 'italic', 'strike'])('a %s line break at the edge of a run stays in the row', (mark) => {
    const editor = inCell()
    editor.commands.insertContent([
      { type: 'text', text: 'x', marks: [{ type: mark }] },
      { type: 'hardBreak', marks: [{ type: mark }] },
      { type: 'text', text: 'y' },
    ])
    const saved = sameTableOnReopening(editor)
    expect(saved).toContain('<br>')
    expect(values(pageEditor(saved), 'hardBreak')).toHaveLength(1)
  })
})
