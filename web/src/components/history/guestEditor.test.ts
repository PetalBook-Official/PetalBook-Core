// In a comparison by editor, those without an account are one editor, and never a member of the same name.
import { describe, expect, it } from 'vitest'
import type { HistoryItem } from '@/api/types'
import { stepsOf } from './useEditorAttribution'

const version = (commit: string, author: string, via?: HistoryItem['via']): HistoryItem => ({
  commit,
  time: '2027-01-01T00:00:00Z',
  author,
  path: 'a.md',
  rev: commit,
  change: 'edit',
  via,
})

describe('who made the versions of a page', () => {
  it('takes guests for one editor', () =>
    expect(stepsOf([version('1', 'Guest', 'link'), version('2', 'Guest', 'link')]).several).toBe(false))
  it('tells them from a member called Guest', () =>
    expect(stepsOf([version('1', 'Guest', 'link'), version('2', 'Guest')]).several).toBe(true))
})
