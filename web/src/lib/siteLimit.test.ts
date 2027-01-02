import { describe, expect, it } from 'vitest'
import { openChoices } from './siteLimit'

describe('what can still be chosen of a setting held from above', () => {
  const levels = ['off', 'read', 'write']
  const within = (v: string, floor: string) => levels.indexOf(v) <= levels.indexOf(floor)

  it('is what is as strict as the floor of a rule that asks to tighten', () => {
    expect(openChoices(levels, { reason: { mode: 'tighten', floor: 'read', by: 'site' } }, within)).toEqual([
      'off',
      'read',
    ])
    // @ts-expect-error: who asks says what "as strict as" means for the setting.
    void (() => openChoices(levels, {}))
  })

  it('is the value in effect alone where the setting is locked', () => {
    expect(openChoices(levels, { locked: true, effective: 'read' }, within)).toEqual(['read'])
  })
})
