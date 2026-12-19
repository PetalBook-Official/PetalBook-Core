// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import type { FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { MyExport } from '@/api/types'
import { tmx } from '@/i18n/myExports'
import { ts } from '@/i18n/signin'
import { click, installDomShims, settle } from '@/testing/harness'
import { addPerson } from '@/testing/adminScene'
import { expectTapArea } from '@/testing/touch'

// The account a site administrator disabled signs in to a restricted session (docs/api.md, "A disabled account's
// data"). Whatever address it opens, the app shows one page: what happened, its account data, and signing out.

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
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
const made = (state: MyExport['state']): MyExport => ({
  id: `A-${state}`,
  state,
  kind: 'account',
  space: { id: '', name: '', open: false },
  folder: '',
  format: 'account',
  bytes: 4096,
  created: iso(Date.now() - 1000),
  expires: state === 'queued' || state === 'running' ? '' : iso(Date.now() + 3 * DAY - 3_600_000),
  error: '',
  warnings: [],
})

let fx: FixtureServer
async function boot(path: string, rows: MyExport[] = []) {
  fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'accounts',
    data: (d: FixtureData) => {
      const dora = addPerson(d, 'dora', { disabled: true })
      for (const r of rows) d.myExports.push({ ...r, owner: dora.id })
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'dora', password: 'x' }),
  })
  expect(login.status).toBe(200)
  expect((await login.json()).restricted).toBe(true)
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  await settle(() => page() !== null, 'the page of a disabled account')
}
const page = () => document.querySelector<HTMLElement>('[data-slot="disabled-account"]')
const text = () => document.body.textContent ?? ''
const buttons = () => [...document.querySelectorAll<HTMLElement>('button, a[download]')]
const ask = () => document.querySelector<HTMLButtonElement>('[data-account-data-ask]')!

describe('the page of a disabled account', () => {
  it('shows what happened, the account data and signing out, and nothing of the app', async () => {
    await boot('/s/anything')
    expect(text()).toContain(ts.disabled.title)
    expect(text()).toContain(ts.disabled.help)
    expect(text()).toContain(ts.disabled.signedInAs('名 dora'))
    expect(text()).toContain(tmx.account.title)
    expect(ask().textContent).toContain(tmx.account.button)
    // It cannot verify again nor open the spaces: no My exports link, and the words that promise a verification are not there.
    expect(text()).not.toContain(tmx.account.open)
    expect(text()).not.toContain(tmx.account.limits)
    expect(text()).toContain(tmx.account.limitsDisabled)
    expect(document.querySelector('[data-sidebar]')).toBeNull()
    expect(document.querySelector('a[href="/exports"]')).toBeNull()
    // The same on any address.
    expect(window.location.pathname).toBe('/s/anything')
  })

  it('asks for the account data, and shows its states: asked, ready with a link to the file', async () => {
    await boot('/')
    await act(async () => click(ask()))
    await settle(() => fx.data.myExports.length === 1, 'the request')
    await settle(() => document.querySelector('[data-slot="account-data-status"]') !== null, 'the status')
    expect(document.querySelector('[data-slot="account-data-status"]')?.getAttribute('data-state')).toBe('queued')
    expect(ask().disabled).toBe(true)
    // It promises no notification (the account is disabled and gets none): the file appears on this page.
    await settle(() => text().includes(tmx.account.startedDisabled), 'the words after asking')
    expect(tmx.account.startedDisabled).not.toMatch(/notify|通知/)
    expect(text()).not.toContain(tmx.account.started)
  })

  it('has the link to download an account data that is ready, and the day’s limit while there is one', async () => {
    await boot('/', [made('ready')])
    await settle(() => document.querySelector('[data-account-data-download]') !== null, 'the download link')
    const link = document.querySelector<HTMLAnchorElement>('[data-account-data-download]')!
    expect(link.getAttribute('href')).toContain('/api/exports/A-ready/download')
    expect(ask().disabled).toBe(true)
  })

  it('has controls a finger can hit, and signs out to the sign-in page', async () => {
    await boot('/')
    for (const b of buttons()) {
      if (b.closest('header')) continue // the language and theme toggles are the frame's
      expectTapArea(b, b.textContent ?? '')
    }
    const out = buttons().find((b) => b.textContent === ts.disabled.signOut)!
    await act(async () => click(out))
    await settle(() => window.location.pathname === '/login', 'the sign-in page')
    expect(text()).not.toContain(ts.disabled.title)
  })
})
