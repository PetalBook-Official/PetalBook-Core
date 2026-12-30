// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import LoginPage from '@/pages/auth/LoginPage'
import type { AuthProviders } from '@/api/types'
import { helpBeforeAnswer, waysBeforeAnswer } from '@/lib/beforeAnswer'
import { keepHelp } from '@/lib/lastHelp'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// What everybody may see before signing in is there in the first frame of the first visit: from what the server wrote
// into the page, else from what was kept, else, in an official app, from the defaults it was built with.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  document.getElementById('pb-public')?.remove()
  vi.unstubAllEnvs()
})

const STATUS = 'https://status.example.test/'
const answer = (name: string): AuthProviders => ({
  contact: '',
  links: [
    {
      id: 'status',
      kind: 'own',
      names: { 'zh-CN': '', 'en-US': name },
      icon: '',
      url: STATUS,
      places: { signIn: 'label' },
    },
  ],
  providers: [{ slug: 'acme', kind: 'oidc', name, icon: '' }],
  loginMode: 'dual',
  local: true,
  sso: true,
  passkey: false,
})
const written = (tenant: string, hosted: boolean, a: AuthProviders) => {
  const node = document.createElement('script')
  node.type = 'application/json'
  node.id = 'pb-public'
  node.textContent = JSON.stringify({ tenant, hosted, answer: a })
  document.head.appendChild(node)
}

const page = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
  </Routes>
)
const way = () => document.querySelector<HTMLAnchorElement>('a[href*="/auth/oidc/acme/start"]')
const linkTo = (href: string) => document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)
const form = () => document.querySelector('[data-slot="auth-card"] input')

describe('what the server wrote into the page', () => {
  it('has the form, the ways in and the links before any answer, and the answer moves nothing', async () => {
    let release = () => {}
    const gate = new Promise<void>((done) => void (release = done))
    const fixtures = {
      mode: 'accounts' as const,
      data: (d: import('@/api/fixtures/data/model').FixtureData) => {
        d.auth.providers = [{ slug: 'acme', kind: 'oidc', name: 'Acme', icon: '' }] as typeof d.auth.providers
      },
    }
    // The server's own answer, so that the block says the same.
    const probe = await mount(<p />, { fixtures })
    const said = (await (await fetch('/api/auth/providers')).json()) as AuthProviders
    await probe.unmount()
    written('', false, said)

    m = await mount(page, { entries: ['/login'], fixtures, delay: () => gate })
    expect(way()).not.toBeNull()
    expect(form()).not.toBeNull()
    const before = { way: way(), field: form() }
    await act(async () => release())
    await settle(() => !m!.qc.isFetching(), 'the answers')
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    expect(way()).toBe(before.way)
    expect(form()).toBe(before.field)
  })

  it('is the organization`s it was written for, and no other`s', () => {
    written('', true, answer('A'))
    expect(waysBeforeAnswer(undefined)?.answer.providers[0].name).toBe('A')
    expect(waysBeforeAnswer('a', 'a')?.answer.providers[0].name).toBe('A')
    expect(waysBeforeAnswer('b', 'a')).toBeNull()
    expect(helpBeforeAnswer('b', 'a')).toBeNull()
  })

  it('written for `?tenant=a` says nothing of the site`s page, nor of b`s', () => {
    written('a', false, answer('A'))
    expect(waysBeforeAnswer('a')).not.toBeNull()
    expect(waysBeforeAnswer()).toBeNull()
    expect(waysBeforeAnswer('b')).toBeNull()
  })

  it('goes before what was kept, and is over once the server has answered', () => {
    keepHelp(undefined, answer('kept'))
    written('', false, answer('page'))
    expect(waysBeforeAnswer()?.answer.providers[0].name).toBe('page')
    keepHelp(undefined, answer('heard'))
    expect(waysBeforeAnswer()?.answer.providers[0].name).toBe('heard')
  })

  it('that does not read is left alone', () => {
    written('', false, { ...answer('x'), links: 'no' as unknown as AuthProviders['links'] })
    expect(waysBeforeAnswer()).toBeNull()
  })
})

// A server that nobody reaches.
const away = () => {
  globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
}

async function offline() {
  const real = globalThis.fetch
  m = await mount(<p />, { fixtures: { mode: 'accounts' } })
  await m.unmount()
  m = await mount(page, { entries: ['/login'], fixtures: { mode: 'accounts' }, delay: () => Infinity })
  away()
  return () => void (globalThis.fetch = real)
}

describe('a first start that never reaches a server', () => {
  it('of an official app shows the official ways in and links', async () => {
    vi.stubEnv('VITE_PETALBOOK_OFFICIAL', '1')
    const back = await offline()
    expect(form()).not.toBeNull()
    expect(document.querySelector('a[href*="/auth/oidc/google/start"]')).not.toBeNull()
    expect(linkTo('https://petalbook.app/docs/')).not.toBeNull()
    back()
  })

  it('of another build shows none', async () => {
    const back = await offline()
    expect(form()).toBeNull()
    expect(document.querySelector('a[href*="/start"]')).toBeNull()
    expect(linkTo('https://petalbook.app/docs/')).toBeNull()
    back()
  })

  it('has what a server said before the official defaults', () => {
    vi.stubEnv('VITE_PETALBOOK_OFFICIAL', '1')
    expect(waysBeforeAnswer()?.answer.providers.map((p) => p.slug)).toContain('github')
    keepHelp(undefined, answer('kept'))
    expect(waysBeforeAnswer()?.answer.providers.map((p) => p.slug)).toEqual(['acme'])
    // An organization's page is not the site's.
    expect(waysBeforeAnswer('a')).toBeNull()
  })
})
