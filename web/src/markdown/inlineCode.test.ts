// Pieces of inline code beside each other: what a save writes reads back as the same pieces, and a small gap is drawn
// between two that touch.

import { afterEach, describe, expect, it } from 'vitest'
import { DOMSerializer } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/core'
import type { DocJSON } from './types'
import { canonical, fromMarkdown, normalize, toMarkdown } from './testHarness'
import { makeEditor, runsOf, typeText } from './testTyping'

type Marks = NonNullable<DocJSON['marks']>
const mark = (type: string): Marks[number] =>
  type === 'link' ? { type, attrs: { href: 'https://example.com' } } : { type }
const t = (text: string, ...marks: string[]): DocJSON => ({ type: 'text', text, marks: marks.map(mark) })
const c = (text: string, ...marks: string[]) => t(text, ...marks, 'code')
const p = (...content: DocJSON[]): DocJSON => ({ type: 'paragraph', content })
const h = (...content: DocJSON[]): DocJSON => ({ type: 'heading', attrs: { level: 2 }, content })
const li = (...content: DocJSON[]): DocJSON => ({
  type: 'bulletList',
  content: [{ type: 'listItem', content: [p(...content)] }],
})
const cell = (...content: DocJSON[]): DocJSON => ({
  type: 'table',
  content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [p(...content)] }] }],
})
const doc = (...content: DocJSON[]): DocJSON => ({ type: 'doc', content })

// Each character that is seen, with whether it is code and what else it has.
function seen(json: DocJSON): string[] {
  const out: string[] = []
  const visit = (n: DocJSON) => {
    n.content?.forEach(visit)
    if (n.type !== 'text') return
    const marks = (n.marks ?? []).map((m) => m.type).filter((m) => m !== 'escapedDollar')
    for (const ch of n.text!) if (ch.trim() || marks.includes('code')) out.push([ch, ...marks].join(' '))
  }
  visit(json)
  return out
}

describe('inline code in the file', () => {
  it('two pieces with different marks stay two', () => {
    const document = doc(p(c('one', 'bold', 'italic', 'strike'), c(' two', 'italic')))
    const written = toMarkdown(document)
    expect(written).toBe('***~~`one`~~**` two`*\n')
    expect(fromMarkdown(written)).toEqual(canonical(document))
  })

  // `$``5` would read back as one piece with two backticks in it.
  it('an escaped dollar sign made code does not cut it', () => {
    for (const block of [p, h, li, cell]) {
      const document = doc(block(c('a'), c('$', 'escapedDollar'), c('5')))
      const written = toMarkdown(document)
      expect(written).toContain('`a$5`')
      expect(fromMarkdown(written)).toEqual(normalize(document))
    }
  })

  it('a line break in the code of a heading is a space of the code', () => {
    const document = doc(h(c('a'), { type: 'hardBreak', marks: [mark('code')] }, c('b')))
    expect(toMarkdown(document)).toBe('## `a b`\n')
  })

  it('keeps every character and its marks, in any combination', () => {
    const TEXTS = ['w', ' ', '中', '，', ' x', 'x ', '.', '(']
    const CODES = ['a', 'b c', '`', 'x`', '`y', 'a``b', ' a', 'a ', ' a ', ' ', '  ', '中文', '*', 'p|q', '\\', '$5']
    CODES.push('<b>', '**x**', 'a_b')
    let seed = 20
    const pick = (n: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return Math.floor((seed / 2 ** 32) * n)
    }
    const run = (): DocJSON => {
      const marks = ['bold', 'italic', 'strike', 'link'].filter(() => pick(3) === 0)
      const kind = pick(12)
      if (kind === 0) return { type: 'hardBreak', marks: [...marks, 'code'].map(mark) }
      if (kind === 1) return c('$', ...marks, 'escapedDollar')
      return kind < 9 ? c(CODES[pick(CODES.length)], ...marks) : t(TEXTS[pick(TEXTS.length)], ...marks)
    }
    for (let i = 0; i < 250; i++) {
      const document = doc([p, h, li, cell][pick(4)](...Array.from({ length: 1 + pick(4) }, run)))
      const written = toMarkdown(document)
      const read = fromMarkdown(written)
      expect(seen(read), written).toEqual(seen(normalize(document)))
      // Marks on a space alone may move at the first save; then the text stays as it is.
      const again = toMarkdown(read)
      expect(toMarkdown(fromMarkdown(again)), written).toBe(again)
    }
  })
})

describe('the gap between two pieces that touch', () => {
  // The text of the pieces that have a gap after them.
  const gaps = (editor: Editor) =>
    [...editor.view.dom.querySelectorAll('code')]
      .filter((e) => e.querySelector('.pb-code-gap'))
      .map((e) => e.textContent)
  let editor: Editor
  afterEach(() => editor.destroy())

  it.each<[string, DocJSON[], string[]]>([
    ['different marks', [c('a', 'bold', 'italic', 'strike'), c('b', 'italic')], ['a']],
    ['the same outer mark', [c('a', 'bold'), c('b', 'bold', 'strike'), c('c')], ['a', 'b']],
    ['a link beside code', [c('a', 'link'), c('b')], ['a']],
    ['a space between', [c('a', 'bold'), t(' '), c('b')], []],
    ['text between', [c('a', 'bold'), t('和'), c('b')], []],
    ['a line break between', [c('a', 'bold'), { type: 'hardBreak' }, c('b')], []],
    ['text beside code', [t('x', 'bold'), c('a'), t('，')], []],
    ['one piece with an escaped dollar sign', [c('a'), c('$', 'escapedDollar'), c('5')], []],
  ])('%s', (_, content, want) => {
    editor = makeEditor(doc(p(...content)))
    expect(gaps(editor)).toEqual(want)
  })

  it('does not go over to the next paragraph', () => {
    editor = makeEditor(doc(p(c('a', 'bold')), p(c('b'))))
    expect(gaps(editor)).toEqual([])
  })

  it('comes and goes with the text, and is no part of it', () => {
    editor = makeEditor(doc(p(t('x')), p(c('one', 'bold'), c('two', 'italic'))))
    expect(gaps(editor)).toEqual(['one'])
    // Between the two: the text goes on in the first.
    editor.commands.setTextSelection(7)
    typeText(editor, '拼')
    expect(runsOf(editor, 1)).toEqual([
      { text: 'one拼', marks: ['bold', 'code'] },
      { text: 'two', marks: ['italic', 'code'] },
    ])
    expect(gaps(editor)).toEqual(['one拼'])
    expect(editor.getText()).toBe('x\n\none拼two')
    const { doc: held, schema } = editor.state
    const copied = document.createElement('div')
    copied.append(DOMSerializer.fromSchema(schema).serializeFragment(held.content))
    expect(copied.innerHTML).not.toContain('pb-code-gap')
    // A plain character between them, and gone again.
    editor.view.dispatch(editor.state.tr.insert(8, schema.text(' ')))
    expect(gaps(editor)).toEqual([])
    editor.commands.deleteRange({ from: 8, to: 9 })
    expect(gaps(editor)).toEqual(['one拼'])
    editor.chain().setTextSelection({ from: 8, to: 11 }).unsetItalic().setBold().run()
    expect(gaps(editor)).toEqual([])
    // Paragraphs joined.
    editor.commands.setContent(doc(p(c('a', 'bold')), p(c('b'))))
    editor.view.dispatch(editor.state.tr.join(3))
    expect(gaps(editor)).toEqual(['a'])
  })
})
