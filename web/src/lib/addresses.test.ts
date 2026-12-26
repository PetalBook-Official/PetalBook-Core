import { describe, expect, it } from 'vitest'
import { addressesIn } from './addresses'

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
})
