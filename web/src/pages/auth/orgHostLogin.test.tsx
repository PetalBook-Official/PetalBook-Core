// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { hostNav } from '@/lib/orgHost'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import LoginPage from './LoginPage'

// The sign-in page of an organisation that has an address of its own (5.14): asked for from another host it goes to the
// organisation's, and on the organisation's own host it is the organisation's without `?tenant=`.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const routes = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const passwordForm = () => document.querySelector('input[type="password"]')
const providerReads = () => m!.requests.filter((r) => r.url.startsWith('/api/auth/providers')).map((r) => r.url)

async function open(path: string, scene?: (d: FixtureData) => void) {
  const replace = vi.spyOn(hostNav, 'replace').mockImplementation(() => undefined)
  m = await mount(routes, { entries: [path], fixtures: { mode: 'accounts', data: (d) => void scene?.(d) } })
  return replace
}
const onAcme = (d: FixtureData) => {
  d.auth.host = { tenant: '01TNACME', slug: 'acme', name: 'Acme', app: 'app.notes.example.test' }
}

describe('the sign-in page of an organisation that has an address of its own', () => {
  it('goes to its sign-in there, and shows no form here', async () => {
    const replace = await open('/login?tenant=acme', (d) => {
      d.auth.providerHosts.acme = 'https://acme.example'
    })
    await settle(() => replace.mock.calls.length > 0, 'the move')
    expect(replace.mock.calls).toEqual([['https://acme.example/login']])
    expect(passwordForm()).toBeNull()
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=acme'])
  })

  it('takes a host given with a slash at its end the same way', async () => {
    const replace = await open('/login?tenant=acme', (d) => {
      d.auth.providerHosts.acme = 'https://acme.example:8443/'
    })
    await settle(() => replace.mock.calls.length > 0, 'the move')
    expect(replace.mock.calls).toEqual([['https://acme.example:8443/login']])
  })

  it('stays when the organisation has none, and when a page names no organisation', async () => {
    const replace = await open('/login?tenant=acme')
    await settle(() => passwordForm() !== null, 'the form')
    expect(replace).not.toHaveBeenCalled()
    await m!.unmount()
    const again = await open('/login', (d) => {
      d.auth.providerHosts.acme = 'https://acme.example'
    })
    await settle(() => passwordForm() !== null, 'the plain form')
    expect(again).not.toHaveBeenCalled()
    expect(providerReads()).toEqual(['/api/auth/providers'])
  })

  it("is the organisation's own on its host: no ?tenant= needed, its name on the page, and no move", async () => {
    const replace = await open('/login', (d) => {
      onAcme(d)
      d.auth.providerHosts.acme = 'https://acme.example'
    })
    await settle(() => passwordForm() !== null, 'the form')
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=acme'])
    expect(document.querySelector('[data-slot="auth-org"]')!.textContent).toBe('Acme')
    expect(document.title).toContain('Acme')
    expect(replace).not.toHaveBeenCalled()
  })

  it('has the address name another organisation first, and no name on the page of the app', async () => {
    await open('/login?tenant=globex', onAcme)
    await settle(() => passwordForm() !== null, 'the form')
    expect(providerReads()).toEqual(['/api/auth/providers?tenant=globex'])
    await m!.unmount()
    await open('/login')
    await settle(() => passwordForm() !== null, 'the plain form')
    expect(document.querySelector('[data-slot="auth-org"]')).toBeNull()
  })
})
