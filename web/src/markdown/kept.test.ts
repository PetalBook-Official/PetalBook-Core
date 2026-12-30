// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { fromMarkdown, toMarkdown } from './testHarness'
import { docToMarkdown, extensions, markdownToDoc, type DocJSON } from './index'
import { forReading } from './kept'

// What Markdown holds and a page does not show as such must still be in the file after it was edited.

// The page is edited somewhere else and saved: the whole body is written anew.
function edited(markdown: string): string {
  const doc = fromMarkdown(markdown)
  const more: DocJSON = { type: 'paragraph', content: [{ type: 'text', text: '新' }] }
  return toMarkdown({ ...doc, content: [...doc.content!, more] })
}
const kept = (markdown: string) => expect(edited(markdown)).toBe(`${markdown}\n\n新\n`)

describe('a link definition that nothing refers to', () => {
  it('stays as it is written, in its place', () => {
    kept('[r]: https://example.com "title"')
    kept("前\n\n   [r]: <my file.md> 'title'\n\n后")
    kept('[a]: https://example.com/a\n[b]: b.md (B)\n\n后')
    kept('[r]: https://example.com\n"title on its own line"')
    kept('[r]: https://example.com/?a=1&b=2')
  })
  it('stays inside a quote and a list item', () => {
    kept('> 引\n>\n> [r]: u')
    kept('- 项\n\n  [r]: u "t"')
    expect(edited('> [r]: u\n> "t"')).toBe('> [r]: u\n> "t"\n\n新\n')
  })
  it('stays where another of the same name is the one in use', () => {
    expect(edited('[a]\n\n[a]: u1\n[a]: u2')).toBe('[a](u1)\n\n[a]: u2\n\n新\n')
  })
  it('stays beside one in use, which goes into its link', () => {
    expect(edited('[x][a]\n\n[a]: u1\n[b]: u2')).toBe('[x](u1)\n\n[b]: u2\n\n新\n')
  })
})

describe('a link without a text', () => {
  it('keeps its address', () => {
    kept('[](https://example.com)')
    kept('前 [](u "t") 后')
    kept('[](<a b.md>)')
    kept('- [](u)')
    kept('| a |\n| --- |\n| [](u?x\\|y) |')
    kept('[ ](u)')
  })
  it('is not kept where it has neither address nor title: it is what is written to hold a paragraph together', () => {
    expect(edited('[](<>)<script> 字')).toBe('[]()<script> 字\n\n新\n')
  })
})

describe('an address', () => {
  it('is written without backslashes that Markdown does not need', () => {
    for (const source of [
      '[a](https://example.com/?a=1&b=2)',
      '![a](https://example.com/?a=1&b=2&amp)',
      '![](<a b.png?x=1&y=2>)',
      '[a](https://e.com/x_(y)_(z(1)))',
      '![a](a_(1).png "t")',
    ])
      kept(source)
  })
  it('keeps the backslash where the address would read otherwise without it', () => {
    for (const source of [
      '[a](u?x=\\&amp;)',
      '[a](u\\&#38;)',
      '[a](u\\))',
      '[a](u\\(v)',
      '[a](\\(\\(\\(\\(x\\)\\)\\)\\))',
    ])
      kept(source)
  })
})

describe('a task in a numbered list', () => {
  it('keeps its number', () => {
    kept('1. [ ] a\n2. [x] b')
    kept('3. [ ] a\n4. [ ] b')
    expect(edited('1. [ ] a\n2. b')).toBe('1. [ ] a\n\n2) b\n\n新\n')
  })
})

describe('a heading of two lines', () => {
  it('does not join the words on either side of its hard break', () => {
    for (const source of ['one  \ntwo\n===', 'one\\\ntwo\n---', '**one**\\\ntwo\n===', 'one\\\n**two**\n==='])
      expect(edited(source), source).toMatch(/one\*{0,2}[ \n]\*{0,2}two/)
  })
})

describe('what is kept, copied within the editor', () => {
  it('is read back as what it was, from the HTML of the copy', () => {
    for (const source of ['[r]: https://example.com "t"', 'a [](u) b', '3. [ ] a']) {
      const editor = new Editor({ element: document.createElement('div'), extensions, content: fromMarkdown(source) })
      const copy = new Editor({ element: document.createElement('div'), extensions, content: editor.getHTML() })
      expect(toMarkdown(copy.getJSON()), source).toBe(`${source}\n`)
      editor.destroy()
      copy.destroy()
    }
  })
  it('a numbered list turned into tasks is not numbered', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: fromMarkdown('1. a') })
    editor.commands.setTextSelection(3)
    editor.commands.toggleTaskList()
    expect(toMarkdown(editor.getJSON())).toBe('- [ ] a\n')
    editor.destroy()
  })
})

// Saved, read and saved again.
const saved = (markdown: string) => {
  const once = toMarkdown(fromMarkdown(markdown))
  expect(toMarkdown(fromMarkdown(once)), JSON.stringify(markdown)).toBe(once)
  expect(fromMarkdown(once), JSON.stringify(markdown)).toEqual(fromMarkdown(once))
  return once
}

describe('what stands beside a link without a text', () => {
  it('an exclamation mark does not make a picture of it', () => {
    expect(saved('\\![](u)')).toBe('\\![](u)\n')
    expect(saved('&#33;[](u)')).toBe('\\![](u)\n')
    expect(saved('**\\![](u)**')).toBe('**\\![](u)**\n')
    expect(saved('# \\![](u)')).toBe('# \\![](u)\n')
    expect(saved('| \\![](u) |\n| --- |')).toBe('| \\![](u) |\n| --- |\n')
    expect(saved('[a!](v)[](u)')).toBe('[a!](v)[](u)\n')
  })
  it('stays text, whatever it is, and leaves the link as it is', () => {
    for (const before of ['!', '!!', '\\', '\\!', ']', '[a]', '[', '(', '^', '[^', '`', '*', '_', '~~', '<', '&', ':'])
      for (const after of ['', '(v)', '[v]', '[]', ':', ': v', '!', '{', ')', ']', '\\', '*', '`'])
        for (const type of ['paragraph', 'heading']) {
          const text = (value: string) => (value ? [{ type: 'text', text: value }] : [])
          const content = [...text(before), { type: 'rawInline', attrs: { value: '[](u)' } }, ...text(after)]
          const doc = {
            type: 'doc',
            content: [{ type, ...(type === 'heading' ? { attrs: { level: 2 } } : {}), content }],
          }
          const back = fromMarkdown(toMarkdown(doc)).content![0]
          expect(back.content, before + '[](u)' + after).toEqual(content)
        }
  })
  it('a link round it goes on after it: a link cannot stand in another', () => {
    const link = [{ type: 'link', attrs: { href: 'v' } }]
    const content = [
      { type: 'text', text: 'a', marks: link },
      { type: 'rawInline', attrs: { value: '[](u)' }, marks: link },
      { type: 'text', text: 'b', marks: link },
    ]
    expect(toMarkdown({ type: 'doc', content: [{ type: 'paragraph', content }] })).toBe('[a](v)[](u)[b](v)\n')
  })
})

describe('a definition in the place it has', () => {
  it('does not move into the list before it, which became narrower', () => {
    expect(saved('-    a\n\n   [r]: u\n\n-    b')).toBe('- a\n\n[r]: u\n\n- b\n')
    expect(saved('-    a\n\n   [r]: u\n   [s]: "v"\n\n-    b')).toBe('- a\n\n[r]: u\n[s]: "v"\n\n- b\n')
    expect(saved('10.    a\n\n   [r]: u "x\n     - y"')).toBe('10. a\n\n[r]: u "x\n     - y"\n')
  })
  it('keeps the lines of its title in a quote, a note and a list item', () => {
    for (const source of [
      '>    [r]: u "a\n>     - b"',
      '[^n]: x\n\n    [r]: u "a\n        - b"',
      '-   [r]: u "a\n        - b"',
      '1. a\n\n   > [r]: u "a\n   >     # b"',
      '>\t[r]: u "a\n>\t\t- b"',
      '> [r]: u "a\n    > b"',
      '- [r]: u "a\n b"',
    ]) {
      const definitions = (doc: DocJSON): string[] =>
        doc.type === 'rawBlock' ? [doc.attrs!.value.replace(/\s+/g, ' ')] : (doc.content ?? []).flatMap(definitions)
      const words = source.slice(source.indexOf('[r]'), source.lastIndexOf('"') + 1)
      const plain = words.replace(/\n[ \t]*(?:>(?=\t|\s{5}))?\s*/g, ' ')
      expect(definitions(fromMarkdown(source)), source).toEqual([plain])
      expect(definitions(fromMarkdown(saved(source))), source).toEqual([plain])
    }
  })
  it('is written without its indent in a quote it was moved into', () => {
    const content = [{ type: 'rawBlock', attrs: { value: '   [r]: u "a\n\t- b"\n  [s]: v' } }]
    const once = toMarkdown({ type: 'doc', content: [{ type: 'blockquote', content }] })
    expect(once).toBe('> [r]: u "a\n>     - b"\n> [s]: v\n')
    expect(saved(once)).toBe(once)
  })
  it('stays after another in a note', () => {
    expect(saved('[^n]: [a]: u\n       [b]: v')).toBe('[^n]: [a]: u\n    [b]: v\n')
  })
  it('stays out of a note in the note it is in', () => {
    expect(saved('[^a]: [^b]: x\n\n    [r]: u')).toBe('[^a]: [^b]: x\n\n    [r]: u\n')
    expect(saved('[^a]: [^b]: x\n\n    y')).toBe('[^a]: [^b]: x\n\n    y\n')
  })
  it('does not take in the list after it', () => {
    expect(fromMarkdown(saved('- [r]: u\n\n  2. b')).content![0].content![0].content!.map((n) => n.type)).toEqual([
      'paragraph',
      'rawBlock',
      'orderedList',
    ])
  })
})

describe('the number of an item', () => {
  it('never has more digits than Markdown takes', () => {
    expect(saved('999999999. [ ] a\n1. b')).toBe('999999999. [ ] a\n\n999999999) b\n')
    expect(saved('999999998. a\n1. b\n1. c')).toBe('999999998. a\n999999999. b\n999999999. c\n')
  })
})

describe('a page as it is read', () => {
  const source = '前\n\n[//]: # (内部备注)\n\n[](u)\n\na [](u) b\n\n> [r]: u\n\n- [s]: v\n\n<!-- html -->'
  const shown = '前\n\na  b\n\n> <br>\n\n-\n\n<!-- html -->\n'
  it('is without what Markdown shows nothing of', () => {
    expect(docToMarkdown(forReading(markdownToDoc(source)))).toBe(shown)
    const plain = markdownToDoc('a\n\n<br>\n\n<b>x</b>')
    expect(forReading(plain)).toBe(plain)
    expect(forReading(markdownToDoc('[r]: u'))).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })
  it('has no such text in an editor that takes no typing, from the moment it does not, nor in a copy of it', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: markdownToDoc(source) })
    const text = () => editor.view.dom.textContent
    const copied = () => {
      editor.commands.selectAll()
      const { dom, text: words } = editor.view.serializeForClipboard(editor.state.selection.content())
      return dom.innerHTML + words
    }
    expect(text()).toContain('内部备注')
    expect(copied()).toContain('内部备注')
    editor.setEditable(false)
    expect(text()).toBe('前a  b<!-- html -->')
    expect(copied()).not.toMatch(/内部备注|\]\(|\]:/)
    expect(copied()).toContain('html')
    editor.setEditable(true)
    expect(text()).toContain('[//]: # (内部备注)')
    editor.destroy()
  })
})
