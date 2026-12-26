import { describe, expect, it } from 'vitest'
import { addressesIn, splitAddresses } from './addresses'

describe('the whole addresses in what was typed or pasted', () => {
  it('finds each once, whatever stands between them', () => {
    expect(addressesIn(' a@example.org,B@example.org；c@example.org\nA@EXAMPLE.org ')).toEqual([
      'a@example.org',
      'B@example.org',
      'c@example.org',
    ])
  })

  it('takes nothing that is not whole: a part, a name, a username', () => {
    expect(addressesIn('sam@example sam @sam sam@')).toEqual([])
  })

  it('takes an address out of what a mail client puts around it, and keeps the other words', () => {
    expect(splitAddresses('"Li Na" <li@example.org>, mailto:wang@example.org. 王芳（fang@example.org）。')).toEqual({
      addresses: ['li@example.org', 'wang@example.org', 'fang@example.org'],
      rest: '"Li Na" 王芳',
    })
  })
})
