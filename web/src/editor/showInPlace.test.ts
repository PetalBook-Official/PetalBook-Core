import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { docToMarkdown, extensions, markdownToDoc } from '@/markdown'
import { showInPlace } from './showInPlace'

const make = (md: string, onUpdate = vi.fn()) => new Editor({ extensions, content: markdownToDoc(md), onUpdate })
const written = (ed: Editor) => docToMarkdown(ed.getJSON())
// The place just after `text` in the document.
const after = (ed: Editor, text: string) => {
  let at = -1
  ed.state.doc.descendants((n, pos) => {
    if (n.isText && n.text!.includes(text)) at = pos + n.text!.indexOf(text) + text.length
  })
  return at
}

const PAGE =
  '# 标题\n\n第一段。\n\n- 甲\n- 乙\n- 丙\n\n第二段。\n\n| 名 | 值 |\n| --- | --- |\n| 一 | 1 |\n\n第三段。\n'

describe('showInPlace', () => {
  it('ends with the new document, whatever changed', () => {
    const pages = [
      PAGE,
      '',
      '第一段。\n',
      PAGE.replace('第一段。', '第一段，改过。').replace('第三段。', '第三段。\n\n第四段。'),
      PAGE.replace('- 乙\n', ''),
      PAGE.replace('- 甲', '- 零\n- 甲').replace('| 1 |', '| 1 |\n| 二 | 2 |'),
      PAGE.replace('第二段。', '**第二**段。\n\n```js\nlet a\n```'),
      '第三段。\n\n第一段。\n\n第一段。\n',
      '- [ ] 事\n- [x] 完\n\n> 引\n',
      '- [x] 事\n- [x] 完\n\n> 引用\n>\n> 二\n',
      '一一一\n',
      '一一\n',
      '一一一一\n\n一一\n',
    ]
    for (const from of pages)
      for (const to of pages) {
        const ed = make(from)
        showInPlace(ed, markdownToDoc(to))
        expect(written(ed), `${from} -> ${to}`).toBe(docToMarkdown(markdownToDoc(to)))
        ed.destroy()
      }
  })

  it('leaves the caret in its text when others wrote before and after it, and reports nothing', () => {
    for (const [text, to] of [
      ['第二', PAGE.replace('第一段。', '第一段，改过。').replace('第三段。', '新。\n\n第三段，也改过。')],
      // In the very list, table or paragraph that changed.
      ['乙', PAGE.replace('- 甲', '- 零\n- 甲').replace('- 丙', '- 丙丁')],
      ['一', PAGE.replace('| 名 |', '| 名字 |').replace('| 1 |', '| 100 |').replace('第一段', '首段')],
      ['第二段', PAGE.replace('第二段。', '第二段。又一句。')],
    ]) {
      const onUpdate = vi.fn()
      const ed = make(PAGE, onUpdate)
      ed.commands.setTextSelection(after(ed, text))
      showInPlace(ed, markdownToDoc(to))
      expect(ed.state.selection.empty).toBe(true)
      expect(ed.state.selection.from, to).toBe(after(ed, text))
      expect(onUpdate).not.toHaveBeenCalled()
      ed.destroy()
    }
  })

  // Markdown has no empty paragraph and no space at the end of one: they are not in what the server sends.
  it('keeps the empty paragraph and the space where the person is typing', () => {
    for (const [name, type, to, then] of [
      [
        'an empty last paragraph',
        (ed: Editor) => ed.commands.splitBlock(),
        'One, theirs.\n\nTwo.\n',
        'One, theirs.\n\nTwo.\n\nnext\n',
      ],
      [
        'a space at the end',
        (ed: Editor) => ed.commands.insertContent(' '),
        'One, theirs.\n\nTwo.\n',
        'One, theirs.\n\nTwo. next\n',
      ],
      [
        'with text by others behind it',
        (ed: Editor) => ed.commands.splitBlock(),
        'One.\n\nTwo.\n\nThree, theirs.\n',
        'One.\n\nTwo.\n\nnext\n\nThree, theirs.\n',
      ],
      [
        'a space, and text behind it',
        (ed: Editor) => ed.commands.insertContent(' '),
        'One.\n\nTwo.\n\nThree, theirs.\n',
        'One.\n\nTwo. next\n\nThree, theirs.\n',
      ],
      [
        'both',
        (ed: Editor) => ed.chain().splitBlock().insertContent(' ').run(),
        'One, theirs.\n\nTwo.\n',
        'One, theirs.\n\nTwo.\n\n&#x20;next\n',
      ],
    ] as [string, (ed: Editor) => void, string, string][]) {
      const ed = make('One.\n\nTwo.\n')
      ed.commands.setTextSelection(after(ed, 'Two.'))
      type(ed)
      showInPlace(ed, markdownToDoc(to))
      expect(written(ed).replace('<br>\n\n', ''), name).toBe(docToMarkdown(markdownToDoc(to)))
      ed.commands.insertContent('next')
      expect(written(ed), name).toBe(docToMarkdown(markdownToDoc(then)))
      ed.destroy()
    }
  })

  it('keeps them inside a list and a quote', () => {
    for (const [from, at, to, then] of [
      ['- a\n- b\n', 'b', '- a, theirs\n- b\n', '- a, theirs\n- b\n- next\n'],
      ['> a\n>\n> b\n', 'b', '> a, theirs\n>\n> b\n', '> a, theirs\n>\n> b\n>\n> next\n'],
    ]) {
      const ed = make(from)
      ed.commands.setTextSelection(after(ed, at))
      if (from.startsWith('-')) ed.commands.splitListItem('listItem')
      else ed.commands.splitBlock()
      showInPlace(ed, markdownToDoc(to))
      ed.commands.insertContent('next')
      expect(written(ed)).toBe(docToMarkdown(markdownToDoc(then)))
      ed.destroy()
    }
  })

  it('takes them away where the caret is not', () => {
    const ed = make('One.\n\nTwo.\n')
    ed.commands.setTextSelection(after(ed, 'Two.'))
    ed.commands.splitBlock()
    ed.commands.setTextSelection(after(ed, 'One.'))
    showInPlace(ed, markdownToDoc('One.\n\nTwo, theirs.\n'))
    expect(ed.state.doc.childCount).toBe(2)
    ed.destroy()
  })

  it('undo takes back what the person typed and nothing of the others', () => {
    const ed = make(PAGE)
    ed.commands.insertContentAt(after(ed, '第二段'), '，我的')
    showInPlace(ed, markdownToDoc(PAGE.replace('第一段。', '第一段，他的。').replace('第二段。', '第二段，我的。')))
    ed.commands.undo()
    expect(written(ed)).toBe(docToMarkdown(markdownToDoc(PAGE.replace('第一段。', '第一段，他的。'))))
    ed.commands.undo()
    expect(written(ed)).toContain('他的')
    ed.commands.redo()
    expect(written(ed)).toContain('我的')
    ed.destroy()
  })

  it('a page of thousands of paragraphs is quick', () => {
    const page = (n: number) =>
      Array.from({ length: 5000 }, (_, i) => `第 ${i === n ? 'x' : i} 段。`).join('\n\n') + '\n'
    const ed = make(page(10))
    const next = markdownToDoc(page(4000))
    const t = performance.now()
    showInPlace(ed, next)
    expect(performance.now() - t).toBeLessThan(3000)
    expect(ed.state.doc.childCount).toBe(5000)
    ed.destroy()
  })
})
