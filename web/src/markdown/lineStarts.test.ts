// What the first characters of a line would open where the line belongs to the text before it, or is the first of an
// item: a save writes them so that they read back as what they were.

import { describe, expect, it } from 'vitest'
import { fromMarkdown, normalize, roundtrip } from './testHarness'

const within = (first: string, text: string, further = ' '.repeat(first.length)) =>
  text
    .split('\n')
    .map((line, i) => (i === 0 ? first + line : line ? further + line : further.trimEnd()))
    .join('\n')

// Alone, and in everything that can hold it.
const places = (text: string) => [
  text,
  within('- ', text),
  within('3. ', text),
  within('- [ ] ', text, '  '),
  within('> ', text, '> '),
  `x[^1]\n\n${within('[^1]: ', text, '    ')}`,
]

function kept(text: string) {
  for (const source of places(text)) {
    expect(roundtrip(source)).toBe(`${source}\n`)
    expect(fromMarkdown(roundtrip(source))).toEqual(normalize(fromMarkdown(source)))
  }
}

describe('a list that no text can be followed by without an empty line', () => {
  it.each([
    ['a number other than 1 first in an item', 'b\n\n- 3. x'],
    ['the same, deeper', 'b\n\n- - 3. x'],
    ['the same in a quote', 'b\n\n- > 3. x'],
    ['an empty numbered item first in an item', 'b\n\n- 1.\n- c'],
    ['the same in a numbered item', 'b\n\n1. 1.'],
    ['an empty item with another after it', 'b\n\n- 1.\n  2. x'],
    ['an empty item of a plain list', 'b\n\n- -'],
  ])('keeps its empty line (%s)', (_, text) => kept(text))

  it('does not part the other items', () => {
    const text = '- a\n- b\n\n  - 3. x\n- c\n  - d\n  - 1. e'
    expect(roundtrip(text)).toBe(`${text}\n`)
  })
})

describe('HTML at the start of a further line of a text', () => {
  it.each([
    ['a comment', 'a\n    <!-- c -->'],
    ['a comment after a line break', 'a\\\n    <!-- c --> b'],
    ['a block', 'a\n    <div>b</div>'],
    ['the end of a block', 'a\n    </div>\nb'],
    ['an instruction', 'a\n    <?p?>'],
    ['a tag with text that is not Markdown', 'a\n    <pre>b'],
    ['bold round it', '**a\n    <!-- c --> b**'],
    ['a link round it', '[a\\\n    <!-- c -->](u)'],
    ['two of them', 'a\n    <!-- c -->\n    <hr>\nb'],
    ['a comment over lines that would open something', 'a\n    <!-- c\n    - one\n    # two\n    ``` -->\nb'],
    ['the same in the middle of a line', 'a <!-- c\n    - one\n     > two -->\nb'],
    ['the same inside bold', 'a\n**<!-- c\n    - d -->**'],
    ['a tag over lines', 'a <b\n    id="x">b</b>'],
    ['a tag that ends no text', 'a\n<b>b</b>\n<br>\nc'],
  ])('stays in the text (%s)', (_, text) => kept(text))

  it('is one comment still where its lines end in a bare return', () => {
    const once = roundtrip('a\n    <!-- c\r    - d -->\nz')
    expect(roundtrip(once)).toBe(once)
    expect(fromMarkdown(once).content).toHaveLength(1)
  })

  it('gets no spaces where the line break is written as a character', () => {
    const once = roundtrip('a\n&#10;<div>')
    expect(once).not.toContain('    <div>')
    expect(roundtrip(once)).toBe(once)
  })
})
