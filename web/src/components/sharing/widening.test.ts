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

  it('knows the steps of links, which force no space open', () => {
    const key = 'sharing.maxOpen'
    const t = (v: string) => at(v, 'tighten')
    const forced = { value: 'organizationRead', maxOpen: 'anyone', maxEdit: 'organization' }
    expect(widening(key, t('organization'), t('signedIn'), 'Acme', forced)!.title).toBe(tsh.loosenTitle)
    expect(widening(key, t('signedIn'), t('anyone'))!.title).toBe(tsh.loosenTitle)
    expect(widening(key, t('members'), t('anyone'), 'Acme', forced)!.title).toBe(tsh.forceTitle('Acme'))
    expect(widening(key, t('anyone'), t('signedIn'))).toBeNull()
  })

  it('asks before existing spaces are forced open, naming the organization', () => {
    const key = 'sharing.spaceDefault'
    expect(title(key, at('members'), at('organizationRead', 'lock'), 'Acme')).toBe(tsh.forceTitle('Acme'))
    expect(title(key, at('organizationRead', 'lock'), at('organizationEdit', 'lock'))).toBe(tsh.forceEditTitleSite)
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

describe('the words of the question before spaces are forced open', () => {
  const key = 'sharing.spaceDefault'
  const lock = (v: string) => at(v, 'lock')

  it('says who can then read, or read and change', () => {
    expect(widening(key, at('members'), lock('organizationRead'), 'Acme')!.text).toBe(tsh.forceText('read', 'Acme'))
    expect(widening(key, lock('organizationRead'), lock('organizationEdit'), 'Acme')).toEqual({
      title: tsh.forceEditTitle('Acme'),
      text: tsh.forceText('edit', 'Acme'),
      confirm: tsh.forceEdit,
    })
    expect(widening(key, at('members'), lock('organizationEdit'))!.text).toBe(tsh.forceText('edit'))
    expect(tsh.forceText('read', 'Acme')).not.toBe(tsh.forceText('edit', 'Acme'))
  })

  it('asks it too when a limit is loosened over a forced default', () => {
    const loose = [at('members', 'tighten'), at('organization', 'tighten')] as const
    const forced = { value: 'organizationEdit', maxOpen: 'organization', maxEdit: 'organization' }
    expect(widening('sharing.maxOpen', ...loose, 'Acme', forced)!.text).toBe(tsh.forceText('edit', 'Acme'))
    expect(widening('sharing.maxOpen', ...loose, 'Acme', { ...forced, maxEdit: 'members' })!.text).toBe(
      tsh.forceText('read', 'Acme'),
    )
    expect(widening('sharing.maxEdit', ...loose, 'Acme', forced)!.text).toBe(tsh.forceText('edit', 'Acme'))
    expect(widening('sharing.maxEdit', ...loose, 'Acme', { ...forced, value: 'organizationRead' })!.title).toBe(
      tsh.loosenTitle,
    )
    expect(widening('sharing.maxOpen', ...loose, 'Acme', { ...forced, value: null })!.title).toBe(tsh.loosenTitle)
  })
})
