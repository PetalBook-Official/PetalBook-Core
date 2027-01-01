// The whole app in a window with no title bar of its own, or in a browser, for tests: the fixture server, the stand-in
// shell (testing/fakeShell) and the app booted as main.tsx boots it.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import { markSignedIn } from '@/api/client'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureData } from '@/api/fixtures/data/model'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer } from '@/api/fixtures/server'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'

export async function bootApp(options: {
  shell?: Parameters<typeof installFakeShell>[0]
  path?: string
  signIn?: boolean
  phone?: boolean
  // Changes the fixture server's data once the person is signed in.
  data?: (d: FixtureData) => void
}) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  const realFetch = globalThis.fetch
  const realMedia = window.matchMedia
  if (options.phone)
    window.matchMedia = ((query: string) => ({
      ...realMedia(query),
      matches: query.includes('max-width: 767px'),
    })) as typeof window.matchMedia
  const fake: FakeShell | null = options.shell ? installFakeShell(options.shell) : null
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  globalThis.fetch = fixtureFetch(fx)
  if (options.signIn !== false)
    await globalThis.fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
    })
  options.data?.(fx.data)
  window.history.pushState({}, '', options.path ?? '/')
  const { installTitleBar } = await import('@/lib/titleBar')
  const uninstall = installTitleBar()
  const { installWindowEdges } = await import('@/lib/windowEdges')
  const uninstallEdges = installWindowEdges()
  const { default: App } = await import('@/App')
  const host = document.createElement('div')
  host.id = 'root'
  document.body.appendChild(host)
  const root: Root = createRoot(host)
  await act(async () => root.render(<App />))
  return {
    fake,
    stop: async () => {
      await act(async () => root.unmount())
      uninstall()
      uninstallEdges()
      fake?.remove()
      host.remove()
      document.body.innerHTML = ''
      localStorage.clear()
      globalThis.fetch = realFetch
      window.matchMedia = realMedia
      markSignedIn()
      vi.restoreAllMocks()
      // What is still being read is read whole first (appScene, closeApp).
      await vi.dynamicImportSettled()
      vi.resetModules()
    },
  }
}
