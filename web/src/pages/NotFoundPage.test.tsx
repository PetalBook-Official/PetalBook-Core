// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'

// The not-found page on the routes that have no app around them, through the real route table: a single-user server
// offers no content rules and no reports.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch

beforeEach(() => localStorage.clear())
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  root = host = undefined
  vi.restoreAllMocks()
  vi.resetModules()
})

async function boot(path: string) {
  globalThis.fetch = fixtureFetch(createFixtureServer({ now: () => Date.now(), mode: 'single' }))
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
}

describe.each(['/rules', '/report'])('%s on a single-user server', (path) => {
  it('is the not-found page, with no sidebar button and a way home', async () => {
    await boot(path)
    await settle(() => document.body.textContent!.includes(t.notFound), 'the not-found page')
    expect(document.querySelectorAll('main')).toHaveLength(1)
    expect([...document.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([t.notFound])
    expect(document.querySelector(`[aria-label="${t.nav.toggleSidebar}"]`)).toBeNull()
    const home = [...document.querySelectorAll('a')].find((a) => a.textContent === t.editor.backToList)!
    await click(home)
    await settle(() => window.location.pathname.startsWith('/s/'), 'a space')
    await settle(() => document.querySelector('[data-slot="sidebar-wrapper"]') !== null, 'the app')
  })
})
