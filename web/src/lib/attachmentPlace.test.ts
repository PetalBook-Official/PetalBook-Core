import { describe, expect, it } from 'vitest'
import { keptInHistory } from './attachmentPlace'

describe('keptInHistory', () => {
  it('is said only of files of a repository', () => {
    expect(keptInHistory(undefined)).toBe(true)
    expect(keptInHistory({ assets: 'space' })).toBe(true)
    expect(keptInHistory({ assets: 'repository', removedBytes: 0 })).toBe(true)
    for (const assets of ['disk', 'bucket', 'elsewhere']) expect(keptInHistory({ assets })).toBe(false)
  })

  it('is not said while files removed before a move are still to be deleted', () => {
    expect(keptInHistory({ assets: 'repository', removedBytes: 1 })).toBe(false)
    expect(keptInHistory({ assets: 'space', removedBytes: 1 })).toBe(false)
  })
})
