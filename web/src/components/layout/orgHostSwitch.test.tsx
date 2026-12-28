// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { content, t } from '@/i18n'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { click, installDomShims, settle } from '@/testing/harness'
import { addTenant } from '@/testing/adminScene'

// Choosing an organization when organizations have addresses of their own (5.14): an organization served at another
// host is reached by a handoff (the session carried over by a ticket), not by a change of context inside the page; from
// an organization's host the personal home and the organizations without a host are reached through the app's host;
// in every other case the switch is what it was (PUT /api/session/tenant).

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
  vi.restoreAllMocks()
  vi.resetModules()
})

const APP = 'app.notes.example.test'
// What the browser says the page's host is, and the addresses the browser was sent to.
let assigned: string[] = []

async function boot(here: string, scene: (d: FixtureData) => void): Promise<FixtureServer> {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: (d) => void scene(d) })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  window.history.pushState({}, '', '/')
  const { default: App } = await import('@/App')
  // The same module instance the app uses (the registry was reset for this test).
  const { hostNav } = await import('@/lib/orgHost')
  assigned = []
  vi.spyOn(hostNav, 'here').mockReturnValue(here)
  vi.spyOn(hostNav, 'assign').mockImplementation((url) => void assigned.push(url))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const text = () => document.body.textContent ?? ''
const switcher = () => document.querySelector<HTMLElement>('[data-slot="switcher"]')
const items = () => [...document.querySelectorAll('[data-place]')]
async function choose(label: string) {
  await click(switcher())
  await settle(() => document.querySelector('[data-slot="space-org"]') !== null, 'the organization row')
  await click(document.querySelector('[data-slot="space-org"]'))
  await settle(() => items().length >= 3, 'the places')
  await click(items().find((e) => e.textContent?.includes(label)))
}
const puts = (fx: FixtureServer) => fx.requests.filter((r) => r.method === 'PUT' && r.url === '/api/session/tenant')
const handoffs = (fx: FixtureServer) => fx.requests.filter((r) => r.url === '/api/session/handoff')

// The administrator is in Acme, Globex and Plain; each has a space. `hosts`: the host each is served at.
function organizations(hosts: Record<string, string>, onHost?: { slug: string; name: string }) {
  return (d: FixtureData) => {
    for (const [slug, name, space] of [
      ['acme', 'Acme', 'Acme 手册'],
      ['globex', 'Globex', 'Globex 公告'],
      ['plain', 'Plain', 'Plain 笔记'],
    ] as const) {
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
      sharedSpace(d, 'owner', space).tenant = org.id
      if (hosts[slug]) d.auth.tenantHosts[org.id] = hosts[slug]
      if (onHost?.slug === slug) d.auth.host = { tenant: org.id, slug, name, app: APP }
    }
  }
}

describe('choosing an organization that has an address of its own', () => {
  it('carries the session over to its host and leaves the page as it is, without changing the context', async () => {
    const fx = await boot(APP, organizations({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    const globex = fx.data.admin.tenants.find((x) => x.slug === 'globex')!
    await choose('Globex')
    await settle(() => assigned.length === 1, 'the handoff')
    expect(JSON.parse(handoffs(fx)[0].body ?? '{}')).toEqual({ host: 'globex.example' })
    expect(assigned[0]).toMatch(/^https:\/\/globex\.example\/auth\/handoff\?t=./)
    expect(puts(fx)).toEqual([])
    expect(fx.data.auth.currentTenant).not.toBe(globex.id)
    // The page stays in Acme until the browser has gone.
    expect(switcher()!.textContent).toContain('Acme')
  })

  it('goes on as it did for an organization that has no host', async () => {
    const fx = await boot(APP, organizations({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    const plain = fx.data.admin.tenants.find((x) => x.slug === 'plain')!
    await choose('Plain')
    await settle(() => text().includes('Plain 笔记'), "Plain's space")
    expect(handoffs(fx)).toEqual([])
    expect(assigned).toEqual([])
    expect(JSON.parse(puts(fx)[0].body ?? '{}')).toEqual({ tenant: plain.id })
  })

  it('goes on as it did for an organization whose host is the one the page is on', async () => {
    const fx = await boot('globex.example', organizations({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await choose('Globex')
    await settle(() => text().includes('Globex 公告'), "Globex's space")
    expect(handoffs(fx)).toEqual([])
    expect(assigned).toEqual([])
    expect(puts(fx)).toHaveLength(1)
  })

  it('says so when the host is not one the server serves, and lets the person try again', async () => {
    const fx = await boot(APP, organizations({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    fx.fail('POST', '/api/session/handoff', 409, { code: 'host_not_verified' }, { times: 1 })
    await choose('Globex')
    const refused = (content === 'en-US' ? apiErrorsEn : apiErrorsZhCN).host_not_verified as string
    await settle(() => text().includes(refused), 'the message')
    expect(assigned).toEqual([])
    await choose('Globex')
    await settle(() => assigned.length === 1, 'the second try')
    expect(handoffs(fx)).toHaveLength(2)
  })

  it('lets the person choose again when they answered the browser’s question by staying', async () => {
    const fx = await boot(APP, organizations({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await choose('Globex')
    await settle(() => assigned.length === 1, 'the handoff')
    // The browser asks, and the page is still there afterwards.
    await act(async () => {
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await choose('Globex')
    await settle(() => assigned.length === 2, 'the second try')
    expect(handoffs(fx)).toHaveLength(2)
  })
})

describe("choosing a place from an organization's own host", () => {
  const onAcme = (hosts: Record<string, string> = {}) =>
    organizations({ acme: 'acme.example', ...hosts }, { slug: 'acme', name: 'Acme' })
  const origin = (h: string) => `${window.location.protocol}//${h}/`

  it("goes to the app's origin for the personal home, and calls no handoff", async () => {
    const fx = await boot('acme.example', onAcme())
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await choose(t.tenantSwitcher.home)
    await settle(() => assigned.length === 1, 'the move')
    expect(assigned).toEqual([origin(APP)])
    expect(handoffs(fx)).toEqual([])
    expect(puts(fx)).toEqual([])
  })

  it("goes to the app's origin for an organization that has no host", async () => {
    const fx = await boot('acme.example', onAcme())
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await choose('Plain')
    await settle(() => assigned.length === 1, 'the move')
    expect(assigned).toEqual([origin(APP)])
    expect(handoffs(fx)).toEqual([])
    expect(puts(fx)).toEqual([])
  })

  it("goes to another organization's own origin, and calls no handoff", async () => {
    const fx = await boot('acme.example', onAcme({ globex: 'globex.example' }))
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await choose('Globex')
    await settle(() => assigned.length === 1, 'the move')
    expect(assigned).toEqual([origin('globex.example')])
    expect(handoffs(fx)).toEqual([])
    expect(puts(fx)).toEqual([])
  })
})
