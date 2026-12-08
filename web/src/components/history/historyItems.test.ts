import { describe, expect, it } from 'vitest'
import type { HistoryItem } from '@/api/types'
import { historyItems } from './historyItems'

const item = (commit: string): HistoryItem => ({
  commit,
  time: '2026-12-01T00:00:00Z',
  author: 'Ann',
  path: 'a.md',
  change: 'edit',
})

describe('historyItems', () => {
  it('lists a version that comes again on a later page once, where it came first', () => {
    const pages = [{ items: [item('c'), item('b')] }, { items: [item('a'), item('b')] }, { items: [item('z')] }]
    expect(historyItems(pages).map((i) => i.commit)).toEqual(['c', 'b', 'a', 'z'])
  })
  it('is empty before anything is read', () => {
    expect(historyItems(undefined)).toEqual([])
  })
})
