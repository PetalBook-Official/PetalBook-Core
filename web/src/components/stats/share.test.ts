import { describe, expect, it } from 'vitest'
import { shareOf } from './share'

describe('a share of people', () => {
  it('is a whole percent', () => {
    expect([shareOf(27, 33), shareOf(1, 3), shareOf(1, 2)]).toEqual(['82%', '33%', '50%'])
  })

  it('says "<1%" for somebody who would round to none', () => {
    expect([shareOf(1, 1000), shareOf(1, 101), shareOf(1, 100)]).toEqual(['<1%', '<1%', '1%'])
  })

  it('says 100% of everybody only, and 0% of nobody', () => {
    expect([shareOf(999, 1000), shareOf(1000, 1000)]).toEqual(['99%', '100%'])
    expect([shareOf(0, 5), shareOf(0, 0)]).toEqual(['0%', '0%'])
  })
})
