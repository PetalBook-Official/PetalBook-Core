import { describe, expect, it } from 'vitest'
import { allowsHost, hostOfAddress, keptInFull, serviceOf, writesWithKey } from './gitHosts'

describe('the host of an address, as it is typed', () => {
  it('is known once it has ended', () => {
    for (const [typed, host] of [
      ['https://GitHub.com/a/b.git', 'github.com'],
      ['https://git.example.org:8443/a', 'git.example.org'],
      ['ssh://git@codeberg.org/a/b', 'codeberg.org'],
      ['ssh://git.example.org:2222/a/b', 'git.example.org'],
      ['git@gitlab.com:', 'gitlab.com'],
      ['git.sr.ht:~a/b', 'git.sr.ht'],
      ['  git@Example.org.:a/b ', 'example.org'],
    ])
      expect(hostOfAddress(typed), typed).toBe(host)
  })
  it('is not guessed before that', () => {
    for (const typed of [
      '',
      'git',
      'github.com',
      'https:',
      'https://git',
      'https://github.com',
      'ssh://git@git',
      'a/b',
    ])
      expect(hostOfAddress(typed), typed).toBe('')
  })
})

describe('what a site accepts', () => {
  const list = [{ host: 'github.com' }, { host: 'Git.Example.org.', partialSync: 'no' as const }]
  it('refuses nothing while the list is not known', () => {
    expect(allowsHost(undefined, 'anything.test')).toBe(true)
  })
  it('matches as the server does, and * allows any', () => {
    expect(allowsHost(list, 'git.example.org')).toBe(true)
    expect(allowsHost(list, 'gitlab.com')).toBe(false)
    expect(allowsHost([{ host: '*' }], 'gitlab.com')).toBe(true)
  })
  it('names the services, and another host by itself', () => {
    expect(serviceOf('github.com')).toEqual({ name: 'GitHub', brand: 'github' })
    expect(serviceOf('bitbucket.org')).toEqual({ name: 'Bitbucket' })
    expect(serviceOf('git.example.org')).toEqual({ name: 'git.example.org' })
  })
  it('a key writes only where that is known', () => {
    expect(writesWithKey('github.com')).toBe(true)
    expect(writesWithKey('bitbucket.org')).toBe(false)
    expect(writesWithKey('git.example.org')).toBe(false)
  })
  it('a complete copy is said of sourcehut and of a host the server found so', () => {
    expect(keptInFull('git.sr.ht', undefined, [])).toBe(true)
    expect(keptInFull('git.example.org', list, [])).toBe(true)
    expect(keptInFull('github.com', list, [])).toBe(false)
    const providers = [{ host: 'code.test:3000', capabilities: { partialSync: 'no' } }]
    expect(keptInFull('code.test', undefined, providers)).toBe(true)
    expect(keptInFull('', list, providers)).toBe(false)
  })
})
