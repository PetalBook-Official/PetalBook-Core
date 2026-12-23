// What is copied from the page comes back when it is pasted: one example of every node and mark of the editor.

import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { paste } from '@/markdown/testTyping'
import { cleanup, markdownOf, mount, pageEditor, settle } from './pageTestKit'

afterEach(cleanup)

const EXAMPLES: Record<string, string> = {
  paragraph: 'text',
  heading: '### Title',
  blockquote: '> quoted',
  bulletList: '- one\n- two',
  orderedList: '3. three\n4. four',
  taskList: '- [x] done\n- [ ] not done',
  codeBlock: '```js title=a.js\nlet a = 1\n\nlet b\n```',
  horizontalRule: 'a\n\n---\n\nb',
  hardBreak: 'one\\\ntwo',
  table: '| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |',
  image: '![alt](assets/x.png "title")',
  rawBlock: '<p align="center">\n  <img src="a.png">\n</p>',
  rawInline: 'press <kbd>K</kbd>',
  'a link round raw HTML': '<a href="https://example.com"><img src="assets/x.png" width="200"></a>',
  'a Markdown link round raw HTML': '[<img src="x.png">](https://example.com "t")',
  'a Markdown link round an image': '[![x](y.png)](https://example.com "t")',
  mathInline: 'so $a<b$ and $$c$$ here',
  mathBlock: '$$\nx^2\n$$',
  footnote: 'foot[^1] and[^long-name]\n\n[^1]: note\n\n[^long-name]: **other** note',
  link: '[a link](https://example.com "title")',
  bold: '**bold**',
  italic: '*italic*',
  strike: '~~struck~~',
  code: '`code`',
  escapedDollar: '\\$5 and \\$6',
}

async function open(markdown: string) {
  const editor = pageEditor(markdown)
  await mount(editor)
  await settle()
  return editor
}

async function copied(editor: Editor): Promise<string> {
  editor.commands.selectAll()
  const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content())
  const to = await open('')
  paste(to, { html: dom.innerHTML, text })
  await settle()
  return markdownOf(to)
}

describe('copy and paste', () => {
  it.each(Object.entries(EXAMPLES))('%s comes back as it was', async (_, markdown) => {
    const editor = await open(`${markdown}\n`)
    expect(markdownOf(editor)).toBe(`${markdown}\n`)
    expect(await copied(editor)).toBe(`${markdown}\n`)
  })

  it('has an example of every node and mark', () => {
    const seen = new Set<string>()
    for (const markdown of Object.values(EXAMPLES)) {
      const editor = pageEditor(markdown)
      editor.state.doc.descendants((node) => {
        seen.add(node.type.name)
        for (const mark of node.marks) seen.add(mark.type.name)
      })
    }
    const { nodes, marks } = pageEditor().schema
    const all = [...Object.keys(nodes), ...Object.keys(marks)].filter((name) => name !== 'doc')
    expect(all.filter((name) => !seen.has(name))).toEqual([])
  })
})
