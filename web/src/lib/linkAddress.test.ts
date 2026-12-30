import { describe, expect, it } from 'vitest'
import { addressShown, addressTyped, isLinkAddress, isPage, LINK_ADDRESS_MAX } from './linkAddress'

describe('the address of a link', () => {
  it.each(['https://help.example.test/', 'https://example.test/a?b=c#d', 'mailto:it@example.test'])(
    'takes %s',
    (url) => {
      expect(isLinkAddress(url)).toBe(true)
    },
  )

  it.each([
    '',
    'http://example.test/',
    'javascript:alert(1)',
    'data:text/html,x',
    '//example.test/',
    'https://',
    'https://me@example.test/',
    'https://me:secret@example.test/',
    'https://exa mple.test/',
    'https://example.test/\nx',
    'https:\\\\example.test',
    'mailto:',
    'mailto:nobody',
    'mailto:it@example.test?bcc=all@example.test',
    `https://example.test/${'a'.repeat(LINK_ADDRESS_MAX)}`,
  ])('refuses %j', (url) => {
    expect(isLinkAddress(url)).toBe(false)
  })

  it('is a page only as https: the content rules forward to it', () => {
    expect(isPage('https://example.test/rules')).toBe(true)
    expect(isPage('mailto:it@example.test')).toBe(false)
  })

  it('takes an e-mail address as it is typed, and shows it so', () => {
    expect(addressTyped(' it@example.test ')).toBe('mailto:it@example.test')
    expect(addressTyped('https://example.test/')).toBe('https://example.test/')
    expect(addressTyped('')).toBe('')
    expect(addressShown('mailto:it@example.test')).toBe('it@example.test')
    expect(addressShown('https://example.test/')).toBe('https://example.test/')
  })
})
