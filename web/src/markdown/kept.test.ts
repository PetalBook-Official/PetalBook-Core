// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { fromMarkdown, toMarkdown } from './testHarness'
import { extensions, type DocJSON } from './index'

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
