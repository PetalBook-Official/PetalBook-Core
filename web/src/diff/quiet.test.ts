import { describe, expect, it } from 'vitest'
import { DEL, diffVersions, INS } from '.'
import type { Node } from './doc'
import { quietDoc } from './quiet'

const of = (a: string, b: string) => quietDoc(diffVersions({ meta: {}, body: a }, { meta: {}, body: b }).doc)
// "[-old-]{+new+}" for what is marked, and "<kind …>" for a block that is.
const shown = (n: Node): string => {
  if (n.type === 'text') {
    const is = (type: string) => n.marks?.some((m) => m.type === type)
    return is(INS) ? `{+${n.text}+}` : is(DEL) ? `[-${n.text}-]` : n.text!
  }
  const inside = (n.content ?? []).map(shown).join(n.type === 'paragraph' ? '' : '|')
  return n.attrs?.diff ? `<${n.attrs.diff}${n.attrs.diffMove ? ' moved' : ''} ${inside}>` : inside
}

describe('a comparison for a short look', () => {
  it('marks whole words, and not the letters of them that differ', () => {
    expect(shown(of('周三下午和设计组开会。\n', '周四上午和设计组开会。\n'))).toBe(
      '[-周三下午-]{+周四上午+}和设计组开会。',
    )
  })

  it('leaves out short text between two changes', () => {
    expect(shown(of('We met at two on the hill today.\n', 'We met by six on the hill today.\n'))).toBe(
      'We met [-at two-]{+by six+} on the hill today.',
    )
  })

  it('marks an added and a removed block by its text', () => {
    expect(shown(of('- 一\n- 二\n\n旧的一段话在这里。\n', '- 一\n- 二\n- 三\n'))).toBe(
      '一|二|{+三+}|[-旧的一段话在这里。-]',
    )
  })

  it('has a passage that moved only where it is now', () => {
    const long = (c: string) => `${c}这一段很长，写的是图书馆里读到的东西和路上想到的事。`
    const doc = of(
      `${long('甲')}\n\n${long('乙')}\n\n${long('丙')}\n`,
      `${long('乙')}\n\n${long('丙')}\n\n${long('甲')}\n`,
    )
    const text = shown(doc)
    expect(text.match(/甲/g)).toHaveLength(1)
    expect(text).toContain('<ins moved ')
  })

  it('keeps the formatting of what it marks, and code as a block', () => {
    const doc = of('**很重要**的事情。\n', '**很紧急**的事情。\n')
    expect(doc.content![0].content!.filter((n) => n.marks?.some((m) => m.type === 'bold')).length).toBe(3)
    expect(shown(of('字。\n', '字。\n\n```\nx\n```\n'))).toContain('<ins x>')
  })

  it('leaves what did not change', () => {
    const doc = diffVersions({ meta: {}, body: '一。\n' }, { meta: {}, body: '一。\n' }).doc
    expect(quietDoc(doc)).toEqual(doc)
  })

  it('keeps a sign of each change, also of what has no text', () => {
    for (const [a, b] of [
      ['一\n\n二\n', '一\n\n#\n\n二\n'],
      ['- 一\n- 二\n', '- 一\n-\n- 二\n'],
      ['- 一\n- 二\n', '1. 一\n2. 二\n'],
      ['一\n\n二\n', '一\n\n---\n\n二\n'],
      ['- [ ] 一\n', '- [x] 一\n'],
      ['一\n\n<div>x</div>\n', '一\n'],
    ])
      expect(shown(of(a, b)), `${a} / ${b}`).toMatch(/<(ins|del|fmt)/)
  })

  it('reads the cells of a table like other text', () => {
    const table = (cell: string) => `| 甲 | 乙 |\n| --- | --- |\n| ${cell} | 二 |\n`
    expect(shown(of(table('周三下午开会'), table('周四上午开会')))).toContain('[-周三下午-]{+周四上午+}开会')
  })
})
