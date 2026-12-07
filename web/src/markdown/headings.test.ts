// The headings of a page and their anchors, as the editor's Markdown pipeline and the port of the anchor rules
// give them, against the cases the server's parser is tested with (internal/headings): the two must agree.

import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { markdownToDoc, extensions } from './index'
import { trackEditor } from '@/testing/editors'
import { AnchorMaker, headingsOfDoc, slugOf } from '@/lib/anchors'
import fixtures from './__fixtures__/headings.json'

const docOf = (markdown: string) => {
  const editor = trackEditor(
    new Editor({ element: document.createElement('div'), extensions, content: markdownToDoc(markdown) }),
  )
  return editor.state.doc
}
const found = (markdown: string) =>
  headingsOfDoc(docOf(markdown)).map(({ level, text, anchor }) => ({ level, text, anchor }))

describe('headings, shared cases', () => {
  for (const c of fixtures.cases) {
    it(c.name, () => {
      expect(found(c.markdown)).toEqual(c.headings)
    })
  }
})

describe('anchors', () => {
  it('slugs as the server does', () => {
    const cases: Record<string, string> = {
      '': '',
      'Hello World': 'hello-world',
      '  padded ': '--padded-',
      'tab\there': 'tabhere',
      'A_B-C': 'a_b-c',
      日本語のテキスト: '日本語のテキスト',
      '한국어 제목': '한국어-제목',
      'C++ & C#': 'c--c',
      'émoji 😀 here': 'émoji--here',
      Ünïcödé: 'ünïcödé',
      İstanbul: 'istanbul',
    }
    for (const [text, anchor] of Object.entries(cases)) expect(slugOf(text), JSON.stringify(text)).toBe(anchor)
  })

  it('numbers each base on its own and counts what a number made', () => {
    const m = new AnchorMaker()
    expect(['x', 'y', 'x', 'y', 'x', '???', 'x'].map((s) => m.next(s)).join(' ')).toBe('x y x-1 y-1 x-2  x-3')
  })

  it('walks blocks only and keeps the positions of the headings', () => {
    const doc = docOf('text\n\n## One\n\n> ## Two\n')
    const hs = headingsOfDoc(doc)
    expect(hs.map((h) => h.anchor)).toEqual(['one', 'two'])
    expect(doc.nodeAt(hs[0].pos)?.type.name).toBe('heading')
    expect(doc.nodeAt(hs[1].pos)?.type.name).toBe('heading')
  })
})
