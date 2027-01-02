// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import type { PetalbookShell } from './shell'
import {
  browserOs,
  clientHeader,
  clientIdName,
  clientName,
  deviceOf,
  VERSION_WAIT_MS,
  versionSettled,
  versionToCome,
  webBuild,
} from './clientInfo'

let fake: FakeShell | null = null
afterEach(() => {
  fake?.remove()
  fake = null
})

const client = (patch: object) => ({ platform: '', os: '', browser: '', version: '', build: '', ...patch })

describe('the header', () => {
  it('names a browser with the interface build as its version', () => {
    expect(webBuild).toBe('dev')
    expect(clientHeader()).toMatch(/^web\/dev \(os (windows|macos|linux|ios|android|chromeos|other); web dev\)$/)
  })

  it.each(['1.4.0', '2', '1.2.3.4', '1.4.0-beta.2'])('says %s at once where the shell says it', (version) => {
    fake = installFakeShell({ version, calls: ['shell.info'], answers: { 'shell.info': { app: '9.9.9', bridge: 1 } } })
    expect(clientHeader()).toBe(`desktop/${version} (os linux; bridge 1; web dev)`)
    expect(versionToCome()).toBeNull()
    expect(versionSettled()).toBeNull()
    expect(fake.calls).toEqual([])
  })

  it.each(['', 'v1', '1.2.3.4.5', '1.0 beta', '1.0-', 7 as unknown as string])(
    'asks shell.info where the shell says %j, which is no version',
    async (version) => {
      fake = installFakeShell({
        version,
        calls: ['shell.info'],
        answers: { 'shell.info': { app: '1.2.0', bridge: 1 } },
      })
      expect(clientHeader()).toContain('desktop/unknown ')
      await versionSettled()
      expect(clientHeader()).toContain('desktop/1.2.0 ')
    },
  )

  it('waits for a shell that does not answer, but not for good', async () => {
    vi.useFakeTimers()
    try {
      fake = installFakeShell({ calls: ['shell.info'] })
      ;(window as unknown as { petalbookShell: PetalbookShell }).petalbookShell.call = () => new Promise(() => {})
      let over = false
      void versionSettled()!.then(() => (over = true))
      await vi.advanceTimersByTimeAsync(VERSION_WAIT_MS - 100)
      expect(over).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      expect(over).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('says version unknown in a shell before shell.info has answered, and the version after', async () => {
    fake = installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': { app: '1.2.0', bridge: 1 } } })
    expect(clientHeader()).toBe('desktop/unknown (os linux; bridge 1; web dev)')
    await vi.waitFor(() => expect(clientHeader()).toBe('desktop/1.2.0 (os linux; bridge 1; web dev)'))
    // Asked once for this shell.
    expect(fake.calls.filter((c) => c.name === 'shell.info')).toHaveLength(1)
  })

  it('keeps version unknown where the shell has no shell.info, or answers with what the header cannot carry', async () => {
    fake = installFakeShell({ calls: [] })
    expect(clientHeader()).toBe('desktop/unknown (os linux; bridge 1; web dev)')
    fake.remove()
    fake = installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': { app: 'a b\n;x' } } })
    clientHeader()
    await Promise.resolve()
    await Promise.resolve()
    expect(clientHeader()).toBe('desktop/unknown (os linux; bridge 1; web dev)')
  })

  it('tells the system from the browser', () => {
    expect(browserOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('windows')
    expect(browserOs('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe('ios')
    expect(browserOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('macos')
    expect(browserOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios')
    expect(browserOs('Mozilla/5.0 (Linux; Android 15; Pixel)', 5)).toBe('android')
    expect(browserOs('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 0)).toBe('chromeos')
    expect(browserOs('Mozilla/5.0 (X11; Linux x86_64)', 0)).toBe('linux')
    expect(browserOs('curl/8', 0)).toBe('other')
  })
})

describe('the names of clients', () => {
  it('names apps with system and version, web clients with system', () => {
    expect(clientName(client({ platform: 'desktop', os: 'windows', version: '1.2.0' }))).toBe(
      'PetalBook for Windows 1.2.0',
    )
    expect(clientName(client({ platform: 'ios', os: 'ios' }))).toBe('PetalBook for iOS')
    expect(clientName(client({ platform: 'web', os: 'windows', browser: 'chrome', build: 'x' }))).toBe(
      'Chrome · Windows',
    )
    expect(clientName(client({ platform: 'web', os: 'other', browser: '' }))).toBe('网页端')
    expect(clientName(null)).toBe('')
    expect(clientName(client({}))).toBe('')
  })

  it('names the ids of the overview', () => {
    expect(clientIdName('desktop.macos')).toBe('PetalBook for macOS')
    expect(clientIdName('android')).toBe('PetalBook for Android')
    expect(clientIdName('web.firefox')).toBe('Firefox')
    expect(clientIdName('web.other')).toBe('其他网页端')
    expect(clientIdName('unknown')).toBe('未知客户端')
  })

  it('reads a user agent where nothing else is known', () => {
    expect(deviceOf('Mozilla/5.0 (X11; Linux x86_64; rv:1) Gecko/2010 Firefox/1')).toBe('Firefox · Linux')
    expect(deviceOf('')).toBe('')
  })
})
