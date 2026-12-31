import { describe, expect, it } from 'vitest'
import { linkOf, noticeDoc, noticeMarkdown } from './noticeDoc'

const again = (md: string) => noticeMarkdown(noticeDoc(md))

describe('the body of an announcement as a document', () => {
  it('comes back as it was written', () => {
    for (const md of [
      '旧版本可能存不上更改。**请更新后继续使用。**\n\n- 已保存的内容不受影响\n- 更新方法见 [帮助](https://help.example.com/a)',
      '于**【日期和时间】**开始，*预计*两小时。',
      '# 一\n\n## 二\n\n1. 甲\n2. 乙\n   - 丙',
      '第一行\n第二行',
      '[https://example.com](https://example.com)',
    ])
      expect(again(md)).toBe(md)
  })

  it('writes nothing an announcement may not hold: no HTML for an empty line, an item without words, or a last break', () => {
    const p = (text?: string) => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })
    const doc = {
      type: 'doc',
      content: [
        p('a'),
        p(),
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [p('b')] },
            { type: 'listItem', content: [p()] },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'c' }, { type: 'hardBreak' }] },
      ],
    }
    expect(noticeMarkdown(doc)).toBe('a\n\n- b\n\nc')
  })

  it('keeps signs that were typed as signs', () => {
    const typed = '2 * 3 * 4 <b> [x] C:\\'
    const md = noticeMarkdown({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: typed }] }],
    })
    expect(noticeDoc(md).content![0]!.content![0]!.text).toBe(typed)
  })

  it('reads what an older draft holds beside it as plain words', () => {
    const md = again('> 引用\n\n### 三\n\n~~旧~~\n\n```\ncode\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |')
    for (const word of ['引用', '三', '旧', 'code', 'a b', '1 2']) expect(md).toContain(word)
    expect(md).not.toMatch(/^>|###|~~|```|\|/m)
  })

  it('takes the addresses an announcement may lead to', () => {
    expect(linkOf('example.com/a')).toBe('https://example.com/a')
    expect(linkOf('help@example.com')).toBe('mailto:help@example.com')
    expect(linkOf('/settings/security')).toBe('/settings/security')
    for (const bad of ['', 'http://example.com', 'javascript:alert(1)', '//example.com', 'mailto:a@b.c?cc=d'])
      expect(linkOf(bad)).toBeNull()
  })
})
