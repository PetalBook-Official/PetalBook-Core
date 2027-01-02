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
  })

  it('takes several words apart where they are not side by side', () => {
    expect(rank(entry(['Default page width']), 'width default')).not.toBeNull()
    expect(rank(entry(['Default page width']), 'width zebra')).toBeNull()
  })

  it('puts a match across the border of two words last, and only where nothing better is found', () => {
    // 个人|数据: the letters of 人数 stand in two words there.
    const across = entry(['以他人身份查看和导出个人数据需另一位管理员同意'])
    const word = entry(['组织的人数'])
    const inside = entry(['Onepassword'])
    expect(search([across, word], '人数')).toEqual([word])
    expect(search([across], '人数')).toEqual([across])
    expect(search([inside, across], 'password')).toEqual([inside])
  })

  it('puts a title before the other words, and those before the description', () => {
    const inside = entry(['Onequota'])
    const words = entry(['Limits'], ['quota'])
    const description = entry(['Other'], [], ['The quota'])
    expect(search([description, words, inside], 'quota')).toEqual([inside, words, description])
  })
})
