// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { has, hasEvent, inShell, onAppFocus, popupMenu, setShellTheme, setTitleBar } from './shell'

let fake: FakeShell | null = null
afterEach(() => {
  fake?.remove()
  fake = null
})

const bar = { height: 55, color: '#ffffff', symbolColor: '#000000' }

describe('in a browser', () => {
  it('has no calls, and each wrapper does nothing', async () => {
    expect(inShell()).toBe(false)
    expect(has('titlebar.set')).toBe(false)
    expect(hasEvent('app.focus')).toBe(false)
    await expect(setTitleBar(bar)).resolves.toBeUndefined()
    await expect(popupMenu({ x: 1, y: 2 })).resolves.toBeUndefined()
    expect(() => setShellTheme('dark')).not.toThrow()
    expect(onAppFocus(() => {})).toBeNull()
  })

  it('is what an object of another bridge or shape counts as', () => {
    fake = installFakeShell({ bridge: 2 })
    expect(inShell()).toBe(false)
    expect(has('titlebar.set')).toBe(false)
    ;(window as { petalbookShell?: unknown }).petalbookShell = { bridge: 1 }
    expect(inShell()).toBe(false)
  })
})

describe('in a shell', () => {
  it('makes only the calls the shell lists', async () => {
    fake = installFakeShell({ calls: ['theme.set'] })
    expect(inShell()).toBe(true)
    await setTitleBar(bar)
    setShellTheme('dark')
    expect(fake.calls).toEqual([{ name: 'theme.set', payload: { mode: 'dark' } }])
  })

  it('swallows a call that fails', async () => {
    fake = installFakeShell({ reject: true })
    await expect(setTitleBar(bar)).resolves.toBeUndefined()
    await expect(popupMenu({ x: 1, y: 2 })).resolves.toBeUndefined()
    expect(() => setShellTheme('light')).not.toThrow()
    expect(fake.calls).toHaveLength(3)
  })

  it('hands on app.focus when the shell sends it, and stops when asked', () => {
    fake = installFakeShell({ events: ['app.focus'] })
    const seen = vi.fn()
    const off = onAppFocus(seen)!
    fake.emit('app.focus', { focused: false })
    fake.emit('app.focus', { nonsense: 1 })
    off()
    fake.emit('app.focus', { focused: true })
    expect(seen.mock.calls).toEqual([[false]])
  })
})
