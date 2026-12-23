import { describe, expect, it } from 'vitest'
import { tsh } from '@/i18n/sharing'
import { widening, type Layer } from './widening'

const at = (value: string, mode: Layer['lower']['mode'] = 'allow', options?: string[]): Layer => ({
  value,
  lower: { mode, ...(options ? { options } : {}) },
})
const title = (key: string, before: Layer, after: Layer, org?: string) =>
  widening(key, before, after, org)?.title ?? null

describe('the question before a sharing setting opens something', () => {
  it('asks before a limit is loosened, not before it is tightened', () => {
    for (const key of ['sharing.maxOpen', 'sharing.maxEdit']) {
      expect(title(key, at('members', 'tighten'), at('organization', 'tighten'))).toBe(tsh.loosenTitle)
      expect(title(key, at('organization', 'tighten'), at('members', 'tighten'))).toBeNull()
    }
  })

  it('asks before existing spaces are forced open, naming the organization', () => {
    const key = 'sharing.spaceDefault'
    expect(title(key, at('members'), at('organizationRead', 'lock'), 'Acme')).toBe(tsh.forceTitle('Acme'))
    expect(title(key, at('organizationRead', 'lock'), at('organizationEdit', 'lock'))).toBe(tsh.forceTitleSite)
    // Forcing closed, and lifting a lock that opened, only narrow.
    expect(title(key, at('organizationRead'), at('members', 'lock'))).toBeNull()
    expect(title(key, at('organizationEdit', 'lock'), at('organizationEdit', 'allow'))).toBeNull()
    expect(title(key, at('organizationEdit', 'lock'), at('organizationRead', 'lock'))).toBeNull()
  })

  it('asks before choices that were held back count again, and not for a new default', () => {
    const key = 'sharing.spaceDefault'
    expect(title(key, at('members', 'lock'), at('members', 'allow'))).toBe(tsh.loosenTitle)
    expect(title(key, at('organizationRead', 'tighten'), at('organizationRead', 'allow'))).toBe(tsh.loosenTitle)
    expect(title(key, at('members', 'tighten'), at('organizationRead', 'tighten'))).toBe(tsh.loosenTitle)
    expect(title(key, at('members'), at('organizationEdit'))).toBeNull()
  })
})
