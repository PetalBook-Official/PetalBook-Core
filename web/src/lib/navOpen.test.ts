// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installAppReady } from './appReady'
import { followNavOpen } from './navOpen'

let fake: FakeShell | undefined
afterEach(() => fake?.remove())

describe('nav.open', () => {
  it('is listened to before the page can be said to be shown, and waits for who follows', () => {
    fake = installFakeShell({ platform: 'ios', place: 'local', events: ['nav.open'], calls: ['app.shown'] })
    installAppReady(document.body)
    fake.emit('nav.open', { path: '/todos' })
    const to = vi.fn()
    const stop = followNavOpen(to)
    fake.emit('nav.open', { path: '/s/a/p/b' })
    expect(to.mock.calls).toEqual([['/todos'], ['/s/a/p/b']])
    stop()
  })
})
