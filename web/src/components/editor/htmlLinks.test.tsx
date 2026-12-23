// Links round images and other raw HTML, through the page editor: open, edit elsewhere, read what is saved.

import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { cleanup, cursorIn, markdownOf, mount, pageEditor, settle } from './pageTestKit'

afterEach(cleanup)

const IMG = '<img src="assets/x.png" alt="x" width="200">'
const A = `<a href="https://example.com" title="t" target="_blank" rel="noopener">${IMG}</a>`

async function open(body: string) {
  const editor = pageEditor(`Edit me.\n\n${body}\n`)
  const { host } = await mount(editor)
  await settle()
  return { editor, host }
}
const editElsewhere = (editor: Editor) => {
  cursorIn(editor, 'Edit me.')
  editor.commands.insertContent('X')
}
const PAGES: Record<string, string> = {
  alone: A,
  'with text beside it': `See ${A} here.`,
  'in a centered paragraph': `<p align="center">\n  ${A}\n</p>`,
  'between the tags of a centered paragraph': `<p align="center">\n\n${A}\n\n</p>`,
  badges: `${A} <a href="https://b.example"><img src="b.svg"></a>\n<a href="https://c.example"><img src="c.svg"></a>`,
  'round a Markdown image': '<a href="https://example.com">![x](y.png)</a>',
  'round a picture': '<a href="https://example.com"><picture><source srcset="d.png"><img src="l.png"></picture></a>',
  'a Markdown link round an image': '[![x](y.png)](https://example.com "t")',
  'a Markdown link round an HTML image': `[${IMG}](https://example.com "t")`,
  'a Markdown link round an HTML image with no width': '[<img src="x.png">](https://example.com)',
  'Markdown badges with HTML images': '[<img src="a.svg">](https://a.example) [<img src="b.svg">](https://b.example)',
  'a Markdown link round HTML and text': '[<kbd>K</kbd> key](https://example.com)',
  'bold round HTML': '**<kbd>K</kbd>**',
  'a link round HTML in a table': '| a |\n| --- |\n| [<img src="x.png">](https://example.com) |',
}

describe('a link round raw HTML', () => {
  for (const [name, body] of Object.entries(PAGES)) {
    it(`${name}: kept byte for byte when something else is edited`, async () => {
      const { editor } = await open(body)
      editElsewhere(editor)
      expect(markdownOf(editor)).toBe(`EXdit me.\n\n${body}\n`)
    })
  }

  it('shows as a link round the chip, as round an image', async () => {
    const { host } = await open(`[${IMG}](https://example.com)`)
    expect(host.querySelector('a[href="https://example.com"] code[data-raw-inline]')?.textContent).toBe(IMG)
  })

  it('does not make a javascript: address clickable', async () => {
    const body = '[<img src="x.png">](javascript:alert)\n\n<a href="javascript:alert"><img src="x.png"></a>'
    const { editor, host } = await open(body)
    expect(host.querySelector('[href^="javascript"]')).toBeNull()
    editElsewhere(editor)
    expect(markdownOf(editor)).toBe(`EXdit me.\n\n${body}\n`)
  })

  it('goes with the HTML when that is deleted, and only then', async () => {
    const { editor } = await open(`[<img src="x.png"> text](https://example.com)`)
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'rawInline') at = pos
    })
    editor.commands.deleteRange({ from: at, to: at + 1 })
    expect(markdownOf(editor)).toBe('Edit me.\n\n[ text](https://example.com)\n')
  })
})
