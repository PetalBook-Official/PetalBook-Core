// Text that is both bold and italic is written so that a reader that knows only the rules of CommonMark, such as
// GitHub, shows it as the editor does.

import { describe, expect, it } from 'vitest'
import { unified } from 'unified'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { buildSave, fieldsOf } from '@/editor/saveController'
import type { Page } from '@/api/types'
import { docToMarkdown, markdownToDoc } from './index'
import { parser } from './processors'
import { fromMarkdown, normalize, roundtrip, toMarkdown } from './testHarness'
import type { DocJSON } from './types'

// CommonMark and the additions of GitHub, without the rules for Chinese, Japanese and Korean text of processors.ts.
const standard = unified().use(remarkParse).use(remarkGfm, { singleTilde: false })

type Run = [text: string, marks: string]
const LETTER: Record<string, string> = { strong: 'b', emphasis: 'i', delete: 's' }
const MARK: Record<string, string> = { b: 'bold', i: 'italic', s: 'strike' }

// Each character with its marks, so that it does not matter how the text is split.
const spell = (runs: Run[]) =>
  runs.flatMap(([text, marks]) => [...text].map((c) => `${c}${[...marks].sort().join('')}`))
function runsOf(node: any, marks = ''): Run[] {
  if (node.type === 'text') return [[node.value, marks]]
  const own = LETTER[node.type]
  return (node.children ?? []).flatMap((c: any) => runsOf(c, own && !marks.includes(own) ? marks + own : marks))
}
const read = (by: { parse: (text: string) => unknown }, markdown: string) => spell(runsOf(by.parse(markdown)))

const docOf = (...runs: Run[]): DocJSON => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: runs
        .filter(([text]) => text)
        .map(([text, marks]) => ({ type: 'text', text, marks: [...marks].map((m) => ({ type: MARK[m] })) })),
    },
  ],
})

const SIDES = [
  ['中', '文'],
  ['a', 'b'],
  ['中', 'b'],
  ['，', '。'],
  ['“', '”'],
  ['（', '）'],
  ['(', ')'],
  ['中', '。'],
  ['。', '文'],
  [' ', ' '],
  ['', ''],
]

describe('what a reader with the rules of CommonMark alone takes for bold and italic', () => {
  const reads = (open: string, close: string) =>
    SIDES.filter(([before, after]) => {
      const want = spell([
        [`x${before}`, ''],
        ['重点', 'bi'],
        [`${after}x`, ''],
      ])
      return String(read(standard, `x${before}${open}重点${close}${after}x`)) === String(want)
    }).length

  it('asterisks, next to everything', () => expect(reads('***', '***')).toBe(SIDES.length))
  it.each([
    ['**_', '_**'],
    ['_**', '**_'],
    ['*__', '__*'],
    ['___', '___'],
  ])('%s%s not next to letters', (open, close) => expect(reads(open, close)).toBeLessThan(SIDES.length))
})

describe('bold and italic as it is written', () => {
  it.each<[string, Run[]]>([
    [
      '这是***重点***的',
      [
        ['这是', ''],
        ['重点', 'bi'],
        ['的', ''],
      ],
    ],
    [
      'a***b***c',
      [
        ['a', ''],
        ['b', 'bi'],
        ['c', ''],
      ],
    ],
    [
      '他说，***重点***。',
      [
        ['他说，', ''],
        ['重点', 'bi'],
        ['。', ''],
      ],
    ],
    [
      '这是**重*点***的',
      [
        ['这是', ''],
        ['重', 'b'],
        ['点', 'bi'],
        ['的', ''],
      ],
    ],
    [
      '这是***重*点**的',
      [
        ['这是', ''],
        ['重', 'bi'],
        ['点', 'b'],
        ['的', ''],
      ],
    ],
    [
      '这是***重**点*的',
      [
        ['这是', ''],
        ['重', 'bi'],
        ['点', 'i'],
        ['的', ''],
      ],
    ],
    [
      '这是*重**点***的',
      [
        ['这是', ''],
        ['重', 'i'],
        ['点', 'bi'],
        ['的', ''],
      ],
    ],
    [
      '这**是*重*点**的',
      [
        ['这', ''],
        ['是', 'b'],
        ['重', 'bi'],
        ['点', 'b'],
        ['的', ''],
      ],
    ],
  ])('%s', (markdown, runs) => {
    // In whatever order the editor holds the marks.
    for (const turned of [runs, runs.map(([text, marks]): Run => [text, [...marks].reverse().join('')])]) {
      expect(toMarkdown(docOf(...turned))).toBe(`${markdown}\n`)
      expect(docToMarkdown(docOf(...turned))).toBe(`${markdown}\n`)
    }
    expect(read(standard, markdown)).toEqual(spell(runs))
    for (const text of [`# ${markdown}`, `- ${markdown}`, `> ${markdown}`, `| a |\n| --- |\n| ${markdown} |`])
      expect(roundtrip(text)).toBe(`${text}\n`)
  })

  // Four mixes directly before a Chinese letter have no spelling that CommonMark reads: the `**` or `*` at their end has
  // the mark of the run before it on one side and a letter on the other, and closes nothing. They read back here.
  const HERE_ALONE = ['i b bi', 'bi b bi', 'b i bi', 'bi i bi']

  it('every mix of three runs reads back, here and by CommonMark alone', () => {
    const kinds = ['', 'b', 'i', 'bi']
    const alone = new Set<string>()
    for (const words of [
      ['重点', '文字', '说明'],
      ['one', 'two', 'six'],
    ])
      for (const [before, after] of SIDES.filter(([a]) => a !== ' '))
        for (let n = 0; n < 64; n++) {
          const runs: Run[] = [
            [before, ''],
            [words[0], kinds[n & 3]],
            [words[1], kinds[(n >> 2) & 3]],
            [words[2], kinds[n >> 4]],
            [after, ''],
          ]
          const document = docOf(...runs)
          const markdown = toMarkdown(document)
          expect(fromMarkdown(markdown)).toEqual(normalize(document))
          expect(toMarkdown(fromMarkdown(markdown))).toBe(markdown)
          const mix = runs.slice(1, 4).map(([, marks]) => marks)
          if (after === '文' && HERE_ALONE.includes(mix.join(' '))) {
            if (String(read(standard, markdown)) !== String(spell(runs))) alone.add(mix.join(' '))
          } else expect([markdown, read(standard, markdown)]).toEqual([markdown, spell(runs)])
        }
    expect([...alone].sort()).toEqual([...HERE_ALONE].sort())
  })

  // Next to the marks of struck-out text the writer may need a character reference for the letter at the edge, and
  // `***` between that and a letter neither opens nor closes.
  it.each<[string, Run[]]>([
    [
      'at the end',
      [
        ['中', ''],
        ['字', 'bi'],
        ['(x)', 'bis'],
        ['b', 'bi'],
        ['y', ''],
      ],
    ],
    [
      'at the start',
      [
        ['x', ''],
        ['a', 'bi'],
        ['(x)', 'bis'],
        ['词', 'bi'],
        ['，', ''],
      ],
    ],
    [
      'at both',
      [
        ['x', ''],
        ['a', 'bi'],
        ['!', 'bis'],
        ['bc', 'bi'],
        ['y', ''],
      ],
    ],
  ])('struck-out punctuation within, a letter %s', (_, runs) => {
    const document = docOf(...runs)
    const markdown = toMarkdown(document)
    expect(fromMarkdown(markdown)).toEqual(normalize(document))
    expect(toMarkdown(fromMarkdown(markdown))).toBe(markdown)
  })

  it('struck-out text beside it', () => {
    const runs: Run[] = [
      ['y', 's'],
      ['b', 'bi'],
      ['x', ''],
    ]
    expect(toMarkdown(docOf(...runs))).toBe('~~y~~***b***x\n')
    expect(read(standard, '~~y~~***b***x')).toEqual(spell(runs))
  })

  // CommonMark alone takes no asterisks between a letter and a punctuation mark for bold, whatever is written.
  it.each(['“重点”', '（重点）', '重点。', '~重点', '重点!', '(a)'])('%s, as far as bold alone goes', (text) => {
    for (const [before, after] of SIDES) {
      const written = (marks: string) => {
        const runs: Run[] = [
          [`x${before}`, ''],
          [text, marks],
          [`${after}x`, ''],
        ]
        const document = docOf(...runs)
        const markdown = toMarkdown(document)
        expect(fromMarkdown(markdown)).toEqual(normalize(document))
        expect(read(parser, markdown)).toEqual(spell(runs))
        return String(read(standard, markdown)) === String(spell(runs))
      }
      if (written('b')) expect([before, written('bi')]).toEqual([before, true])
    }
  })
})

describe('a page with the forms of before', () => {
  const body = '这是**_重点_**的，_**这**_ 也是。\n\n* 一\n* 二\n'
  const page = { rev: 'r1', meta: { id: 'p1', title: '页' }, body } as unknown as Page

  it('is read as it was', () => {
    const [first] = markdownToDoc(body).content!
    expect(first.content!.map((n) => [n.text, (n.marks ?? []).map((m) => m.type).sort()])).toEqual([
      ['这是', []],
      ['重点', ['bold', 'italic']],
      ['的，', []],
      ['这', ['bold', 'italic']],
      [' 也是。', []],
    ])
  })

  it('is not written again until its text is changed', () => {
    const shown = docToMarkdown(markdownToDoc(body))
    expect(shown).toContain('这是***重点***的')
    const fields = fieldsOf(page.meta)
    const norm = () => docToMarkdown(markdownToDoc(page.body))
    expect(buildSave(page, { ...fields, body: shown }, norm)).toBeNull()
    expect(buildSave(page, { ...fields, title: '新', body: shown }, norm)!.body).toBe(body)
  })
})
