// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { click, installDomShims, settle } from '@/testing/harness'
import { addTenant, setSite } from '@/testing/adminScene'

// The page that asks for agreement to terms that changed (5.14): shown in place of the app whenever a request answers
// 403 terms_required, whichever layer's terms they are; with the links of the layer, the version, "I agree" and a way
// out. The real route table against the fixture server.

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

async function boot(scene: (d: FixtureData) => void, scoped?: () => string): Promise<FixtureServer> {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: scene })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  // A sign-in ends a session's scope; this one is made for one organization after it.
  if (scoped) fx.data.auth.scoped = scoped()
  window.history.pushState({}, '', '/')
  // The client module the app uses is the one loaded after the reset: its state is the app's.
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}
const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const link = (label: string) => [...document.querySelectorAll('a')].find((a) => a.textContent?.includes(label)) ?? null
const posts = (fx: FixtureServer) => fx.requests.filter((r) => r.method === 'POST' && r.url === '/api/account/terms')

const siteTerms = (d: FixtureData) => {
  setSite(d, 'legal.version', '2026-12')
  setSite(d, 'legal.termsUrl', 'https://example.test/terms')
  setSite(d, 'legal.privacyUrl', 'https://example.test/privacy')
}
// The administrator is in Acme, whose terms have a version; the site's do not.
const member = (d: FixtureData, slug: string, name: string) => {
  const org = addTenant(d, slug, name)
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
  return org
}
const orgTerms = (d: FixtureData) => {
  const org = member(d, 'acme', 'Acme')
  d.admin.tenantRules[org.id] = {
    'legal.version': { value: 'v7', lower: null, inEffect: true, siteLocked: false },
    'legal.termsUrl': { value: 'https://acme.example.test/terms', lower: null, inEffect: true, siteLocked: false },
  }
  return org
}

describe('the terms page', () => {
  it("shows the site's terms in place of the app, with both links in new tabs, and agreeing goes on", async () => {
    const fx = await boot(siteTerms)
    await settle(() => text().includes(ts.terms.title), 'the page')
    expect(text()).toContain(ts.terms.introSite)
    expect(text()).toContain(ts.terms.version('2026-12'))
    const terms = link(ts.terms.termsLink)!
    expect(terms.getAttribute('href')).toBe('https://example.test/terms')
    expect(terms.getAttribute('target')).toBe('_blank')
    expect(terms.getAttribute('rel')).toContain('noopener')
    expect(link(ts.terms.privacyLink)!.getAttribute('href')).toBe('https://example.test/privacy')
    await click(button(ts.terms.agree))
    await settle(() => !text().includes(ts.terms.title), 'the app')
    expect(posts(fx).map((r) => JSON.parse(r.body!))).toEqual([{ layer: 'site', version: '2026-12' }])
    await settle(() => window.location.pathname.startsWith('/s/'), 'a space')
  })

  it('leaves out a link the layer has not set', async () => {
    await boot((d) => {
      setSite(d, 'legal.version', 'x')
      setSite(d, 'legal.privacyUrl', 'https://example.test/privacy')
    })
    await settle(() => text().includes(ts.terms.title), 'the page')
    expect(link(ts.terms.termsLink)).toBeNull()
    expect(link(ts.terms.privacyLink)).not.toBeNull()
  })

  it("names an organization's terms by the organization, and agrees to that layer", async () => {
    let id = ''
    const fx = await boot((d) => void (id = orgTerms(d).id))
    await settle(() => text().includes(ts.terms.title), 'the page')
    expect(text()).toContain(ts.terms.introOrg('Acme'))
    expect(text()).toContain(ts.terms.version('v7'))
    expect(link(ts.terms.termsLink)!.getAttribute('href')).toBe('https://acme.example.test/terms')
    await click(button(ts.terms.agree))
    await settle(() => !text().includes(ts.terms.title), 'the app')
    expect(posts(fx).map((r) => JSON.parse(r.body!))).toEqual([{ layer: id, version: 'v7' }])
  })

  it('shows the page again with the new version when the terms changed while it was open (409)', async () => {
    const fx = await boot(siteTerms)
    await settle(() => text().includes(ts.terms.version('2026-12')), 'the page')
    // The administrators publish another version before the person agrees to the one they were shown.
    setSite(fx.data, 'legal.version', '2027-01')
    await click(button(ts.terms.agree))
    await settle(() => text().includes(ts.terms.version('2027-01')), 'the new version')
    expect(text()).toContain(ts.terms.changedAgain)
    expect(posts(fx)).toHaveLength(1)
    await click(button(ts.terms.agree))
    await settle(() => !text().includes(ts.terms.title), 'the app')
    expect(
      posts(fx)
        .map((r) => JSON.parse(r.body!))
        .at(-1),
    ).toEqual({ layer: 'site', version: '2027-01' })
  })

  it('can be left by signing out', async () => {
    const fx = await boot(siteTerms)
    await settle(() => text().includes(ts.terms.title), 'the page')
    await click(button(ts.held.signOut))
    await settle(() => window.location.pathname === '/login', 'the sign-in page')
    expect(fx.requests.some((r) => r.method === 'POST' && r.url === '/api/logout')).toBe(true)
  })

  it('has a text for the refusal in both languages, and the account, session, meta and sign-out answer it', async () => {
    expect(apiErrorsEn.terms_required).toBeTruthy()
    expect(apiErrorsZhCN.terms_required).toBeTruthy()
    const fx = await boot(siteTerms)
    await settle(() => text().includes(ts.terms.title), 'the page')
    for (const [method, path] of [
      ['GET', '/api/account'],
      ['GET', '/api/session'],
      ['GET', '/api/meta'],
    ] as const)
      expect(fx.call(method, path).status).toBe(200)
    expect(fx.call('GET', '/api/spaces').body).toMatchObject({
      error: 'terms_required',
      layer: 'site',
      version: '2026-12',
      termsUrl: 'https://example.test/terms',
      privacyUrl: 'https://example.test/privacy',
    })
  })

  describe('continuing elsewhere from an organization', () => {
    const places = () => [...document.querySelectorAll<HTMLElement>('[data-slot="terms-elsewhere"] button')]
    it('offers the personal home and each other organization, and switching names the target', async () => {
      let globex = ''
      const fx = await boot((d) => {
        orgTerms(d)
        globex = member(d, 'globex', 'Globex').id
      })
      await settle(() => text().includes(ts.terms.title), 'the page')
      expect(places().map((b) => b.textContent)).toEqual([t.tenantSwitcher.home, 'Globex'])
      await click(places()[1])
      await settle(() => !text().includes(ts.terms.title), 'the app')
      const put = fx.requests.find((r) => r.method === 'PUT' && r.url === '/api/session/tenant')!
      expect(JSON.parse(put.body!)).toEqual({ tenant: globex })
      expect(put.tenant).toBe(globex)
      expect(posts(fx)).toHaveLength(0)
    })

    it('goes to the personal home with the home named in the header', async () => {
      const fx = await boot((d) => void orgTerms(d))
      await settle(() => text().includes(ts.terms.title), 'the page')
      await click(places()[0])
      await settle(() => !text().includes(ts.terms.title), 'the app')
      const put = fx.requests.find((r) => r.method === 'PUT' && r.url === '/api/session/tenant')!
      expect(put.tenant).toBe('0000000000')
      expect(JSON.parse(put.body!)).toEqual({ tenant: '0000000000' })
    })

    it('shows the page again for the target when its own terms are due', async () => {
      await boot((d) => {
        orgTerms(d)
        const g = member(d, 'globex', 'Globex')
        d.admin.tenantRules[g.id] = { 'legal.version': { value: 'g1', lower: null, inEffect: true, siteLocked: false } }
      })
      await settle(() => text().includes(ts.terms.version('v7')), 'the page')
      await click(places()[1])
      await settle(() => text().includes(ts.terms.version('g1')), "the target's terms")
      expect(text()).toContain(ts.terms.introOrg('Globex'))
    })

    it('offers nothing for the site layer', async () => {
      await boot(siteTerms)
      await settle(() => text().includes(ts.terms.title), 'the page')
      expect(places()).toHaveLength(0)
    })

    it('offers nothing in a session that is one organization’s alone', async () => {
      let id = ''
      await boot(
        (d) => void (id = orgTerms(d).id),
        () => id,
      )
      await settle(() => text().includes(ts.terms.title), 'the page')
      expect(places()).toHaveLength(0)
    })
  })
})
