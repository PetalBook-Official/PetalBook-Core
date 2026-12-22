// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import {
  has,
  hasEvent,
  inShell,
  onAppFocus,
  onInsets,
  onKeyboardFrame,
  onNavSelect,
  popupMenu,
  setNavBar,
  setShellTheme,
  setTitleBar,
} from './shell'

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

describe('the keyboard', () => {
  it('is handed on where the shell sends it, and nothing of another shape', () => {
    expect(onKeyboardFrame(() => {})).toBeNull()
    fake = installFakeShell({ events: ['insets'] })
    expect(onKeyboardFrame(() => {})).toBeNull()
    fake.remove()
    fake = installFakeShell({ events: ['keyboard.frame'] })
    const seen = vi.fn()
    const off = onKeyboardFrame(seen)!
    fake.emit('keyboard.frame', { bottom: 280, duration: 250 })
    fake.emit('keyboard.frame', { bottom: 0, duration: 0 })
    for (const wrong of [{ bottom: -1 }, { bottom: NaN }, { bottom: '280' }, {}, null])
      fake.emit('keyboard.frame', wrong)
    off()
    fake.emit('keyboard.frame', { bottom: 300, duration: 0 })
    expect(seen.mock.calls).toEqual([[280], [0]])
  })
})

describe('the bar at the bottom', () => {
  const state = { active: 'home', visible: true, unread: 2, canCreate: true }

  it('is told to a shell that draws it, and to no other', () => {
    fake = installFakeShell({ calls: ['theme.set'] })
    setNavBar(state)
    expect(fake.calls).toEqual([])
    fake.remove()
    fake = installFakeShell({ calls: ['nav.bar'] })
    setNavBar(state)
    expect(fake.calls).toEqual([{ name: 'nav.bar', payload: state }])
  })

  it('hands on a press and the room at the bottom, and nothing of another shape', () => {
    expect(onNavSelect(() => {})).toBeNull()
    expect(onInsets(() => {})).toBeNull()
    fake = installFakeShell({ events: ['nav.select', 'insets'] })
    const pressed = vi.fn()
    const room = vi.fn()
    const offs = [onNavSelect(pressed)!, onInsets(room)!]
    fake.emit('nav.select', { id: 'me' })
    fake.emit('nav.select', { id: 3 })
    fake.emit('nav.select', null)
    fake.emit('insets', { top: 0, right: 0, bottom: 83, left: 0 })
    fake.emit('insets', { bottom: -1 })
    fake.emit('insets', {})
    offs.forEach((off) => off())
    fake.emit('nav.select', { id: 'home' })
    fake.emit('insets', { bottom: 1 })
    expect(pressed.mock.calls).toEqual([['me']])
    expect(room.mock.calls).toEqual([[83]])
  })
})
