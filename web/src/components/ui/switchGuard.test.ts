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
  'components/admin/daily/DefaultEditor.tsx': 'a list of radio buttons, each with more under it',
  'components/files/MoveItemsDialog.tsx': 'a tree of folders',
  'components/icons/ColorSwatches.tsx': 'swatches of colors',
  'components/onboarding/CopyAsk.tsx': 'radio buttons beside sentences',
  'components/settings/ConnectForm.tsx': 'the way of connecting, and the two ways of access through GitHub',
  'components/settings/LocalRemote.tsx': 'the way of connecting',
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
  it('the preferences keep one for the palettes only', () => {
    expect(count(files.find(([name]) => name === 'components/settings/PreferencesPanel.tsx')![1])).toBe(1)
  })
  it('nor a pair of pressed buttons for the density of a table', () => {
    expect(files.find(([f]) => f === 'components/ui/data-table.tsx')![1]).not.toContain('aria-pressed={density')
  })
})
