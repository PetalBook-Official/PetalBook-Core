import { describe, expect, it } from 'vitest'

// A switch between a few choices is the shared Segmented (components/ui/segmented.tsx): one capsule, one sliding
// highlight, one set of keys. A radio group built by hand stands here only with its reason.

const sources = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })
const files = Object.entries(sources)
  .map(([f, s]) => [f.slice('/src/'.length), s] as const)
  .filter(([f]) => !/\.test\.tsx$/.test(f))

// With the reason.
const EXCEPT: Record<string, string> = {
  'components/admin/announcements/LevelChoice.tsx': 'each level wears its own color',
  'components/admin/StorageLevels.tsx': 'four levels, each with what it does',
  'components/admin/daily/DefaultEditor.tsx': 'a list of radio buttons, each with more under it',
  'components/admin/settings/signinRows.tsx': 'the ways the sign-in page can be laid out, each with a sentence',
  'components/files/MoveItemsDialog.tsx': 'a tree of folders',
  'components/icons/ColorSwatches.tsx': 'swatches of colors',
  'components/onboarding/CopyAsk.tsx': 'radio buttons beside sentences',
  'components/settings/ConnectForm.tsx': 'the two ways of access through GitHub, each with a sentence',
  'components/settings/DeleteAccountSection.tsx': 'two choices with what each does',
  'components/settings/HomePanel.tsx': 'a list of radio buttons, some held by the administrators',
  'components/settings/PreferencesPanel.tsx': 'swatches of the palettes',
  'components/ui/segmented.tsx': 'the shared control',
}

const count = (s: string) => s.match(/role="radiogroup"/g)?.length ?? 0

describe('a short choice is the shared Segmented', () => {
  it('no other radio group is built by hand', () => {
    const found = files.filter(([, s]) => count(s) > 0).map(([f]) => f)
    expect(found.sort()).toEqual(Object.keys(EXCEPT).sort())
  })
  it('the files that keep one for another choice keep only that one', () => {
    for (const f of ['components/settings/ConnectForm.tsx', 'components/settings/PreferencesPanel.tsx'])
      expect(count(files.find(([name]) => name === f)![1]), f).toBe(1)
  })
  it('nor a pair of pressed buttons for the density of a table', () => {
    expect(files.find(([f]) => f === 'components/ui/data-table.tsx')![1]).not.toContain('aria-pressed={density')
  })
})
