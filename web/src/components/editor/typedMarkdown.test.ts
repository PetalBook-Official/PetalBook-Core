// Markdown typed out by hand becomes what the same text is when a page is read, and Backspace gives the typed text back.

import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { docToMarkdown, markdownToDoc, type DocJSON } from '@/markdown'
import { makeEditor, typeText } from '@/markdown/testTyping'
import { createPageExtensions } from './pageExtensions'

let editor: Editor
const open = (markdown = '') => {
  editor = makeEditor(
    markdown ? markdownToDoc(markdown) : undefined,
    createPageExtensions({ space: 's', getFolder: () => '' } as never),
  )
  editor.commands.focus('end')
}
const enter = () =>
  editor.view.someProp('handleKeyDown', (f) =>
    f(editor.view, new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 })),
  )
const back = () =>
  editor.view.someProp('handleKeyDown', (f) =>
    f(editor.view, new KeyboardEvent('keydown', { key: 'Backspace', keyCode: 8 })),
  )
const type = (text: string) => text.split('\n').forEach((line, i) => (i && enter(), typeText(editor, line)))
const written = () => docToMarkdown(editor.getJSON() as DocJSON)
const typed = (text: string, markdown?: string) => (open(markdown), type(text), written())
afterEach(() => editor?.destroy())

describe('what becomes Markdown while it is typed', () => {
  it.each([
    ['- [ ] a', '- [ ] a\n'],
    ['- [x] a', '- [x] a\n'],
    ['* [X] a', '- [x] a\n'],
    ['- [] a', '- [ ] a\n'],
    ['- [ ] a\nb', '- [ ] a\n- [ ] b\n'],
    ['3. [ ] a', '3. [ ] a\n'],
    ['1) a\nb', '1. a\n2. b\n'],
    ['看[这里](https://b.c/d)吧', '看[这里](https://b.c/d)吧\n'],
    ['[a](https://b.c "t") x', '[a](https://b.c "t") x\n'],
    ['[a](https://b.c/x_(y)) z', '[a](https://b.c/x_(y)) z\n'],
    ['[a](other.md)', '[a](other.md)\n'],
    ['这是***重点***的', '这是***重点***的\n'],
    ['> [!NOTE] a', '> [!NOTE]\n> a\n'],
    ['> [!tip]\na', '> [!TIP]\n> a\n'],
    ['字[^1]注', '字[^1]\n\n[^1]: 注\n'],
    ['| a | 二 |\n1', '| a | 二 |\n| --- | --- |\n| 1 | |\n'],
  ])('%j', (text, want) => expect(typed(text)).toBe(want))

  it('an item among others: those round it stay a list', () => {
    open('- a\n- b\n- c')
    editor.state.doc.descendants((n, pos) => void (n.text === 'b' && editor.commands.setTextSelection(pos)))
    type('[ ] x')
    const kinds = editor.getJSON().content!.map((n) => n.type)
    expect(kinds).toEqual(['bulletList', 'taskList', 'bulletList'])
    expect(editor.state.doc.textContent).toBe('axbc')
  })

  it('a second reference to a note leads on in the text', () =>
    expect(typed('又[^1]说', 'a[^1]\n\n[^1]: n\n\nb').match(/\[\^1\]:/g)).toHaveLength(1))
})

it('bold and italic between Chinese characters are there when the page is read again', () => {
  const again = markdownToDoc(typed('这是***重点***的'))
  expect(again.content![0].content!.map((n) => [n.text, (n.marks ?? []).map((m) => m.type).sort()])).toEqual([
    ['这是', []],
    ['重点', ['bold', 'italic']],
    ['的', []],
  ])
})

describe('what stays text', () => {
  it.each([
    '[a](javascript:alert(1))',
    '[a]()',
    '\\[a](https://b.c)',
    '[^a-z]',
    '[^1]',
    '[!NOTE] a',
    '| a |',
    'a | b | c',
  ])('%j', (text) => {
    open()
    type(text)
    expect(editor.state.doc.textContent).toBe(text)
    expect(editor.getJSON().content!.map((n) => n.type)).toEqual(['paragraph'])
  })

  it('in code and in a cell', () => {
    open('```\na\n```')
    type('[a](https://b.c)')
    expect(editor.state.doc.textContent).toBe('a[a](https://b.c)')
    editor.destroy()
    open('| a | b |\n| --- | --- |\n| c | d |')
    type(' [ ] x| y | z |')
    expect(editor.state.doc.textContent).toBe('abcd [ ] x| y | z |')
  })
})

describe('Backspace right after', () => {
  it.each(['- [ ] ', '1) ', '[a](https://b.c)', '***a***', '> [!NOTE] ', 'x[^1]'])('%j', (text) => {
    open()
    type(text)
    back()
    expect(editor.state.doc.textContent).toBe(text.replace(/^(- |> )/, ''))
  })
})
