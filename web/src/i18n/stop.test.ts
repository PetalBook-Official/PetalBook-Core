import { describe, expect, it } from 'vitest'
import { publishEn } from './publish/en-US'
import { publishZhCN } from './publish/zh-CN'

// A reason is what an administrator wrote: often a whole sentence, which keeps its own full stop.
describe('the reason of a takedown', () => {
  const texts = (r: string) => [
    publishEn.panel.takenDown(r),
    publishEn.panel.takenDownBySite(r),
    publishEn.notify.takenDown.body(r),
    publishZhCN.panel.takenDown(r),
    publishZhCN.panel.takenDownBySite(r),
    publishZhCN.notify.takenDown.body(r),
  ]
  it('ends in one full stop, whether or not it was written with one', () => {
    for (const text of [...texts('Spam'), ...texts('Spam.'), ...texts('垃圾信息。'), ...texts('Why? ')])
      expect(text).not.toMatch(/[.。?] ?[.。]/)
    expect(publishEn.panel.takenDownBySite('Spam')).toContain('Spam. Nothing')
    expect(publishEn.panel.takenDownBySite('Spam.')).toContain('Spam. Nothing')
    expect(publishZhCN.panel.takenDownBySite('垃圾信息')).toContain('垃圾信息。在')
    expect(publishZhCN.panel.takenDownBySite('Spam.')).toContain('Spam. 在')
  })
})
