// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { chunks } from '@/lib/preload'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// The settings chunk is read ahead only by the signed-in app: its shell asks for it when idle, a page outside it
// (sign-in, public pages) does not.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  delete (window as { requestIdleCallback?: unknown }).requestIdleCallback
  await m?.unmount()
  m = undefined
})

describe('reading the settings ahead when idle', () => {
  it('is asked for by the app shell, and by nothing outside it', async () => {
    const idle: (() => void)[] = []
    ;(window as { requestIdleCallback?: unknown }).requestIdleCallback = (f: () => void) => idle.push(f)
    vi.spyOn(chunks, 'settings').mockImplementation(() => Promise.resolve({ default: () => null }) as never)
    m = await mount(
      <Routes>
        <Route path="/login" element={<p data-testid="login">sign in</p>} />
        <Route element={<AppShell />}>
          <Route path="/" element={<p data-testid="home">home</p>} />
        </Route>
      </Routes>,
      { entries: ['/login'], fixtures: { mode: 'accounts' } },
    )
    await settle(() => document.querySelector('[data-testid="login"]') !== null, 'sign-in page')
    expect(idle).toHaveLength(0)
    await m.unmount()
    m = await mount(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<p data-testid="home">home</p>} />
        </Route>
      </Routes>,
      { entries: ['/'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => idle.length > 0, 'the shell asking to read ahead when idle')
    idle.forEach((f) => f())
    await settle(() => vi.mocked(chunks.settings).mock.calls.length > 0, 'the chunk being read')
  })
})
