// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { space } from '@/testing/sharedWorld'
import { fileMisfit, firstChoice, remember, startsWith, targetsFor, textMisfit, type Places } from './shareTo'
import type { SharedItem } from './shell'

beforeEach(() => localStorage.clear())

const places = (more: Partial<Places> = {}): Places => ({
  drop: { maxFile: 100, days: 7 },
  // The space that happens to be open comes first in the list.
  spaces: [space('team', { personal: false }), space('mine')],
  maxFile: 10,
  ...more,
})
const inbox = { kind: 'space', space: 'mine' } as const
const drop = { kind: 'drop' } as const
const text: SharedItem = { id: 't', at: 0, checked: false, files: [], text: 'x' }
const files: SharedItem = { ...text, id: 'f', files: [{ n: 0, name: 'a.pdf', type: 'application/pdf', size: 5 }] }

describe('where it starts', () => {
  it('is the drop area for files and the own inbox for text', () => {
    expect(firstChoice('files', places())).toEqual(drop)
    expect(firstChoice('text', places())).toEqual(inbox)
    expect(firstChoice('files', places({ drop: null }))).toEqual(inbox)
    expect(firstChoice('text', places({ spaces: [] }))).toEqual(drop)
    expect(firstChoice('text', places({ spaces: [], drop: null }))).toBeUndefined()
  })

  it('is what was chosen last for that kind, for this person, while it is there', () => {
    remember('me', 'files', { kind: 'space', space: 'team', folder: 'Trips' })
    expect(startsWith(files, 'me', places())).toEqual({ kind: 'space', space: 'team', folder: 'Trips' })
    expect(startsWith(text, 'me', places())).toEqual(inbox)
    expect(startsWith(files, 'another', places())).toEqual(drop)
    remember('me', 'text', drop)
    expect(startsWith(text, 'me', places())).toEqual(drop)
    expect(startsWith(text, 'me', places({ drop: null }))).toEqual(inbox)
    expect(startsWith(files, 'me', places({ spaces: [space('mine')] }))).toEqual(drop)
    // What the item itself starts with comes first.
    expect(startsWith({ ...files, to: inbox }, 'me', places())).toEqual(inbox)
  })
})

describe('what fits', () => {
  const file = (size: number, name = 'a.pdf', type = 'application/pdf') => ({ n: 0, name, type, size })

  it('judges the drop area by its own limit, and takes no empty file or long text', () => {
    expect(fileMisfit(file(101), drop, places())).toBe('too_large')
    expect(fileMisfit(file(60), drop, places())).toBeNull()
    expect(fileMisfit(file(0), drop, places())).toBe('empty')
    expect(textMisfit('x'.repeat(20_000), drop)).toBeNull()
    expect(textMisfit('x'.repeat(20_001), drop)).toBe('text_long')
    expect(textMisfit('x'.repeat(20_001), inbox)).toBeNull()
  })

  it('judges a space by its limit and types, and a picture only once it was made smaller', () => {
    expect(fileMisfit(file(11), inbox, places())).toBe('too_large')
    expect(fileMisfit(file(11, 'a.jpg', 'image/jpeg'), inbox, places())).toBeNull()
    const spaces = [space('mine', { attachmentTypes: ['png'] })]
    expect(fileMisfit(file(1), inbox, places({ spaces }))).toBe('type')
  })
})

it('tells a shell’s sheet the spaces to write in, the own first, and no folder of another', () => {
  remember('me', 'files', { kind: 'space', space: 'gone', folder: 'x' })
  remember('me', 'text', { kind: 'space', space: 'team', folder: 'Trips' })
  const told = targetsFor('me', places({ spaces: [...places().spaces, space('ro', { permissions: ['read'] })] }))
  expect(told).toEqual({
    drop: { maxFile: 100, days: 7 },
    spaces: [
      { id: 'mine', name: 'mine' },
      { id: 'team', name: 'team' },
    ],
    folders: [{ space: 'team', folder: 'Trips' }],
    chosen: { text: { kind: 'space', space: 'team', folder: 'Trips' } },
    maxFile: 10,
  })
})
