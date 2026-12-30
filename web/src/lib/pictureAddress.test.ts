import { describe, expect, it } from 'vitest'
import { pictureAddress } from './pictureAddress'

describe('what may be a picture’s address', () => {
  it('takes http, https, a path to a file and a picture written into the address', () => {
    for (const address of [
      'https://example.com/a.png',
      'HTTP://example.com/a b.png',
      '//example.com/a.png',
      '/assets/p/a.png',
      '../图.png',
      'assets/a.png',
      'data:image/png;base64,iVBORw0KGgo=',
    ])
      expect(pictureAddress(` ${address} `), address).toEqual({ value: address })
  })

  it('refuses an address with another scheme, also one broken up by blanks or controls', () => {
    for (const address of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'java\tscript:alert(1)',
      '\u0001javascript:alert(1)',
      'vbscript:x',
      'data:text/html,<script>',
      'file:///etc/passwd',
      'C:\\photos\\a.png',
    ])
      expect(pictureAddress(address), address).toEqual({ why: 'refused' })
  })

  it('says of nothing that it is empty', () => {
    expect(pictureAddress('  ')).toEqual({ why: 'empty' })
  })
})
