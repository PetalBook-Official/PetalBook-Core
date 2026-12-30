import { describe, expect, it } from 'vitest'
import { rank, search, type Findable } from './match'

const entry = (titles: string[], words: string[] = [], descriptions: string[] = []): Findable => ({
  titles,
  words,
  descriptions,
})

describe('what finds an entry', () => {
  it('ignores case, width and spaces', () => {
    const e = entry(['API tokens', 'API 令牌'])
    for (const q of ['api tokens', 'APITOKENS', 'ＡＰＩ　ｔｏｋｅｎｓ', 'api令牌', ' Api  To '])
      expect(rank(e, q), q).not.toBeNull()
    expect(rank(e, 'passwords')).toBeNull()
    expect(rank(e, '   ')).toBeNull()
  })

  it('finds other words people use, in either language', () => {
    const e = entry(['Security', '安全'], ['2FA 通行密钥'])
    expect(rank(e, '2fa')).not.toBeNull()
    expect(rank(e, '通行密钥')).not.toBeNull()
  })

  it('puts a title before a description, and the start of a word before the middle', () => {
    const inDescription = entry(['Other'], [], ['Your password'])
    const inWords = entry(['Else'], ['password'])
    const middle = entry(['Onepassword'])
    const start = entry(['Reset password'])
    expect(search([inDescription, inWords, middle, start], 'pass')).toEqual([start, middle, inWords, inDescription])
    expect(search([entry(['修改密码']), entry(['密码'])], '密码')[0]!.titles[0]).toBe('密码')
  })

  it('takes several words apart where they are not side by side', () => {
    expect(rank(entry(['Default page width']), 'width default')).not.toBeNull()
    expect(rank(entry(['Default page width']), 'width zebra')).toBeNull()
  })
})
