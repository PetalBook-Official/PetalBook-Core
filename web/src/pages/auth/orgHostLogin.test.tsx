// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { hostNav } from '@/lib/orgHost'
import { ts } from '@/i18n/signin'
import { addTenant } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import LoginPage from './LoginPage'

// The sign-in pages and an organization's own address (5.14): on the app's host the page is as it was (an organization's
// page is not sent anywhere); on the organization's host it is the organization's, and a passkey, which is the app host's,
// is reached by going there; the app's page takes a `return` to an organization's host and hands the session over.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let assigned: string[] = []
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const APP = 'app.notes.example.test'
const routes = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)
const passwordForm = () => document.querySelector('input[type="password"]')
const providerReads = () => m!.requests.filter((r) => r.url.startsWith('/api/auth/providers')).map((r) => r.url)
const handoffs = () => m!.requests.filter((r) => r.url === '/api/session/handoff')
const elsewhere = () => document.querySelector('[data-testid="elsewhere"]') !== null

async function open(
  path: string,
  scene?: (d: FixtureData) => void,
  signIn = false,
  here = 'acme.example',
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  assigned = []
  vi.spyOn(hostNav, 'assign').mockImplementation((url) => void assigned.push(url))
  vi.spyOn(hostNav, 'replace').mockImplementation((url) => void assigned.push(url))
  vi.spyOn(hostNav, 'here').mockReturnValue(here)
  m = await mount(routes, {
    entries: [path],
    signIn,
    ...(delay ? { delay } : {}),
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
  })
}
const onAcme = (d: FixtureData) => {
  d.auth.host = { tenant: '01TNACME', slug: 'acme', name: 'Acme', app: APP }
}
// The administrator is in Acme, which is served at acme.example.
const inAcme = (d: FixtureData) => {
  const org = addTenant(d, 'acme', 'Acme')
  d.admin.members[org.id] = [
    {
      userId: d.auth.users[0].id,
      role: 'admin',
      via: 'created',
      state: 'active',
      emergency: false,
      joined: '2026-11-01T09:00:00Z',
    },
  ]
  d.auth.tenantHosts[org.id] = 'acme.example'
}
const back = (url: string) => `/login?return=${encodeURIComponent(url)}`

describe("the app host's sign-in page", () => {
  it('is not sent anywhere for an organization that has an address of its own, and shows its form', async () => {
    await open('/login?tenant=acme', inAcme, false, APP)
    await settle(() => passwordForm() !== null, 'the form')
    expect(assigned).toEqual([])
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=acme'])
  })

  it('hands the session over to the host a return names, with the path inside it, when the host is theirs', async () => {
    await open(back('https://acme.example/s/abc?x=1'), inAcme, true, APP)
    await settle(() => assigned.length === 1, 'the handoff')
    expect(JSON.parse(handoffs()[0].body ?? '{}')).toEqual({ host: 'acme.example', next: '/s/abc?x=1' })
    expect(assigned[0]).toMatch(/^https:\/\/acme\.example\/auth\/handoff\?t=./)
  })

  it('never follows a return to a host that is not one of their organizations', async () => {
    await open(back('https://evil.example/s/abc'), inAcme, true, APP)
    await settle(elsewhere, 'the app')
    expect(handoffs()).toEqual([])
    expect(assigned).toEqual([])
  })

  it('stays in the app when the server refuses the handoff', async () => {
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    await open(back('https://acme.example/s/abc'), inAcme, true, APP, (_m, url) =>
      url === '/api/session/handoff' ? held : 0,
    )
    await settle(() => handoffs().length === 1, 'the request')
    m!.fx.fail('POST', '/api/session/handoff', 403, { code: 'forbidden' }, { times: 1 })
    release()
    await settle(elsewhere, 'the app')
    expect(assigned).toEqual([])
  })

  it('follows the return after a password sign-in too', async () => {
    await open(back('https://acme.example/s/abc'), inAcme, false, APP)
    await settle(() => passwordForm() !== null, 'the form')
    await type(document.querySelector<HTMLInputElement>('input[autocomplete^="username"]')!, 'admin')
    await type(passwordForm() as HTMLInputElement, 'petalbook-admin')
    await click(document.querySelector<HTMLElement>('button[type="submit"]'))
    await settle(() => assigned.length === 1, 'the handoff')
    expect(JSON.parse(handoffs()[0].body ?? '{}')).toEqual({ host: 'acme.example', next: '/s/abc' })
    expect(elsewhere()).toBe(false)
  })
})

describe("the sign-in page on an organization's own host", () => {
  it("is the organization's own: no ?tenant= needed, its name on the page", async () => {
    await open('/login', onAcme)
    await settle(() => passwordForm() !== null, 'the form')
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=acme'])
    expect(document.querySelector('[data-slot="auth-org"]')!.textContent).toBe('Acme')
    expect(document.title).toContain('Acme')
  })

  it('has the address name another organization first, and no name on the page of the app', async () => {
    await open('/login?tenant=globex', onAcme)
    await settle(() => passwordForm() !== null, 'the form')
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=globex'])
    await m!.unmount()
    await open('/login', undefined, false, APP)
    await settle(() => passwordForm() !== null, 'the plain form')
    expect(document.querySelector('[data-slot="auth-org"]')).toBeNull()
  })

  it("offers a passkey on the app's host though the server says none here, and goes there with the address to return to", async () => {
    await open('/login', onAcme)
    await settle(() => passwordForm() !== null, 'the form')
    vi.spyOn(hostNav, 'href').mockReturnValue('https://acme.example/s/abc?x=1')
    const button = [...document.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === ts.login.passkeyOnApp(APP),
    )!
    expect(button).toBeDefined()
    await click(button)
    expect(assigned).toEqual([
      `${window.location.protocol}//${APP}/login?tenant=acme&return=${encodeURIComponent('https://acme.example/s/abc?x=1')}`,
    ])
    expect(m!.requests.some((r) => r.url.includes('/passkey/'))).toBe(false)
  })

  it('has no such button on the app host, where the server says passkeys work', async () => {
    await open('/login', undefined, false, APP)
    await settle(() => passwordForm() !== null, 'the form')
    expect(
      [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === ts.login.passkeyOnApp(APP)),
    ).toBe(false)
    expect(
      [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === ts.login.passkeyButton),
    ).toBe(true)
  })
})
