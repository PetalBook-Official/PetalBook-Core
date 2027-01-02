// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { githubApp, githubInstallations, githubProvider, githubProviderMore } from '@/api/fixtures/data/connections'
import { tg } from '@/i18n/github'
import { tgd } from '@/i18n/guide'
import { AdminGate } from '@/components/admin/AdminGate'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import type { FixtureServer } from '@/api/fixtures/server'
import { chooseFrom, openLine } from '@/testing/settingsPage'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// Several GitHub providers: the site's console lists them and adds one, the organization's console has its own beside the
// site's, the installations name their provider, and a person connects with a code where no browser can come back.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.useRealTimers()
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const text = () => document.body.textContent ?? ''
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const field = (label: string) =>
  document.querySelector<HTMLInputElement>(
    `#${[...document.querySelectorAll('label')].find((l) => l.textContent === label)!.getAttribute('for')}`,
  )!

const line = (id: string) => document.querySelector<HTMLElement>(`[data-setting-id="github:${id}"]`)!
const addGitHub = () => chooseFrom(tg.admin.add, tg.providers.addTitle)
// The button that opens the field of a value that is not there yet.
const enter = (label: string) => click(document.querySelector(`[aria-label="${tg.admin.setOf(label)}"]`))

const adminRoutes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

describe('the GitHub providers of the site', () => {
  async function open(scene: (d: FixtureServer['data']) => void = () => {}) {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          githubApp(d)
          scene(d)
        },
      },
    })
  }

  it('shows a card for each, the first by its old name and the others by their own', async () => {
    await open((d) => void githubProviderMore(d, 'corp'))
    await settle(() => text().includes('Corp GitHub'), 'the second card')
    expect(text()).toContain(tg.admin.title)
    await openLine('github:corp')
    await click(line('corp').querySelector('[data-slot="help-popover"]'))
    await settle(() => text().includes(tg.providers.cardIntro('https://ghe.corp.example')), 'what it is')
    await openLine('github:corp')
    // Its own webhook address, as the server says it.
    expect(text()).toContain('https://notes.example.test/api/github/corp/webhook')
    await click(line('corp').querySelector(`[aria-label="${tg.admin.more}"]`))
    await settle(() => text().includes(tg.providers.remove), 'the way to remove it')
  })

  it('adds a provider with its address and makes its card', async () => {
    await open()
    await addGitHub()
    await type(field(tg.providers.id), 'corp')
    await type(field(tg.providers.name), 'Corp GitHub')
    const url = field(tg.providers.baseUrl)
    await type(url, 'https://ghe.corp.example')
    await click(button(tg.providers.create))
    await settle(() => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/providers'), 'the request')
    const req = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/providers')!
    expect(JSON.parse(req.body!)).toEqual({
      type: 'github',
      id: 'corp',
      name: 'Corp GitHub',
      baseUrl: 'https://ghe.corp.example',
    })
    await settle(() => line('corp') !== null, 'its line')
  })

  it('says why an address was refused, in words', async () => {
    await open()
    await addGitHub()
    await type(field(tg.providers.id), 'inner')
    await type(field(tg.providers.baseUrl), 'https://10.0.0.5')
    await click(button(tg.providers.create))
    await settle(() => text().includes(tg.providers.errors.reasons.host_not_public), 'the reason')
  })

  it('saves the App of a further provider under its own address', async () => {
    await open((d) => {
      githubProviderMore(d, 'corp', { appId: '', clientId: '', privateKey: { set: false, fingerprint: '' } })
    })
    await openLine('github:corp')
    const card = line('corp')
    await enter(tg.admin.appId)
    const input = [...card.querySelectorAll('label')].find((l) => l.textContent === tg.admin.appId)!
    await type(card.querySelector<HTMLInputElement>(`#${input.getAttribute('for')}`)!, '99')
    await click(button(tg.admin.save, card))
    await settle(() => m!.requests.some((r) => r.method === 'PUT' && r.url === '/api/admin/providers/corp'), 'the save')
  })

  it('makes the App of another provider from a manifest at its own address', async () => {
    await open((d) => void githubProviderMore(d, 'corp'))
    await openLine('github:corp')
    await chooseFrom(tg.admin.more, tg.admin.replaceApp)
    await settle(() => button(tg.admin.createButton) !== undefined, 'the form')
    await click(button(tg.admin.createButton))
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/providers/corp/manifest'),
      'the manifest request',
    )
  })

  it('says a manifest return that names another provider only on that provider’s card', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections?connection_app=created&provider=corp'],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void githubProviderMore(d, 'corp') },
    })
    await settle(() => text().includes(tg.admin.created), 'the note')
    expect(text().split(tg.admin.created).length - 1).toBe(1)
  })
})

describe("an organization's own GitHub providers", () => {
  let tenant = ''
  async function open(own: boolean, scene: (d: FixtureServer['data']) => void = () => {}) {
    m = await mount(adminRoutes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
          githubProvider(d, 'connected')
          githubApp(d)
          githubInstallations(d)
          d.area.connections.ownGithub = own
          scene(d)
        },
      },
      entries: () => [`/admin/t/${tenant}/storage/connections`],
    })
  }

  it('shows nothing of it while the site does not allow it and the organization has none', async () => {
    await open(false)
    await settle(() => text().includes(tg.installs.titleOrg), 'the console')
    expect(text()).not.toContain(tg.providers.org.title)
  })

  it('offers to add one while the site allows it, at the organization’s own address', async () => {
    await open(true)
    await settle(() => text().includes(tg.providers.org.title), 'the section')
    expect(text()).toContain('GitHub (github.com)')
    await click(button(tg.providers.add))
    await type(field(tg.providers.id), 'acme-ghes')
    await type(field(tg.providers.baseUrl), 'https://ghe.acme.example')
    await click(button(tg.providers.create))
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/github/providers'),
      'the request',
    )
    const req = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/github/providers')!
    expect(JSON.parse(req.body!)).toEqual({ id: 'acme-ghes', baseUrl: 'https://ghe.acme.example' })
    expect(req.scope).toBe(`tenant:${tenant}`)
    await settle(() => line('acme-ghes') !== null, 'its line')
  })

  it('shows its own providers with their App, and tells that the site has the feature off', async () => {
    await open(false, (d) => {
      githubProviderMore(d, 'acme-ghes', { label: 'Acme GHES' }, true)
    })
    await settle(() => text().includes('Acme GHES'), 'its card')
    expect(text()).toContain(tg.providers.org.ownOff)
    expect(button(tg.providers.add)).toBeUndefined()
  })

  it('installs at the provider the organization picks, and names it on what is installed', async () => {
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    await open(true, (d) => {
      githubProviderMore(d, 'acme-ghes', { label: 'Acme GHES' }, true)
      // The organization's own provider is among the providers people may connect (as the server lists it for them).
      d.area.connections.providers.push({
        id: 'acme-ghes',
        type: 'github',
        host: 'ghe.corp.example',
        name: 'Acme GHES',
        owner: { tenant: '0000000001' },
        capabilities: {
          createRepo: true,
          installations: true,
          connectAccount: false,
          storageTarget: true,
          partialSync: 'yes',
        },
        configured: true,
        app: null,
        userAuthorization: true,
        connection: null,
        leftovers: [],
      })
      d.area.connections.installations.push({
        provider: 'acme-ghes',
        id: 5001,
        account: 'acme-gh',
        accountType: 'Organization',
        owner: { kind: 'organization', id: '0000000001' },
        claimedBy: 'admin-id',
        connected: '2026-11-01T00:00:00Z',
        spaces: 0,
        manageUrl: 'https://ghe.corp.example/organizations/acme-gh/settings/installations/5001',
      })
    })
    await settle(() => document.querySelector('[data-installation="5001"]') !== null, 'the installations')
    const rows = [...document.querySelectorAll<HTMLElement>('[data-installation="5001"]')]
    expect(rows.some((r) => r.textContent?.includes('Acme GHES'))).toBe(true)
    await settle(() => button(tgd.advanced) !== undefined, 'the install guide')
    await click(button(tgd.advanced))
    const select = document.querySelector<HTMLSelectElement>('select[id$="-provider"]')!
    await act(async () => {
      select.value = 'acme-ghes'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await type(field(tg.installs.account), 'acme-gh')
    await click(button(tg.installs.install))
    await settle(() => m!.requests.some((r) => r.url === '/api/admin/github/install'), 'the start')
    const req = m!.requests.find((r) => r.url === '/api/admin/github/install')!
    expect(JSON.parse(req.body!)).toMatchObject({ provider: 'acme-ghes', account: 'acme-gh' })
  })
})

describe('connecting GitHub with a code', () => {
  async function open() {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => void githubProvider(d, 'app') },
        entries: ['/settings/connections'],
      },
    )
    // Connecting is in the dialog that "Connect" opens, and starts with the guide; these tests use the plain buttons.
    await settle(() => document.querySelector('[data-connect]') !== null, 'the row')
    await click(document.querySelector<HTMLElement>('[data-connect]'))
    await settle(() => button(tgd.advanced) !== undefined, 'the guide')
    await click(button(tgd.advanced))
  }
  const clipboard = vi.fn(() => Promise.resolve())

  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: clipboard }, configurable: true })
  })

  it('shows the code with a copy button and GitHub’s page, then connects when it is approved', async () => {
    await open()
    await settle(() => button(tg.device.open) !== undefined, 'the button')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await click(button(tg.device.open))
    await settle(() => document.querySelector('[data-testid="device-code"]') !== null, 'the code')
    expect(document.querySelector('[data-testid="device-code"]')!.textContent).toBe('WDJB-MJHT')
    const link = [...document.querySelectorAll('a')].find((a) => a.textContent?.includes(tg.device.openGitHub))!
    expect(link.getAttribute('href')).toBe('https://github.com/login/device')
    expect(link.getAttribute('target')).toBe('_blank')
    await click(button(tg.device.copy))
    expect(clipboard).toHaveBeenCalledWith('WDJB-MJHT')
    expect(text()).toContain(tg.device.waiting)
    // Nothing is asked before the interval; then GitHub still waits, and the next poll is after the interval again.
    expect(m!.requests.some((r) => r.url.endsWith('/device/poll'))).toBe(false)
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
    await settle(() => m!.requests.filter((r) => r.url.endsWith('/device/poll')).length === 1, 'the first poll')
    expect(text()).toContain(tg.device.waiting)
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)))
    expect(m!.requests.filter((r) => r.url.endsWith('/device/poll')).length).toBe(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
    await settle(() => m!.requests.filter((r) => r.url.endsWith('/device/poll')).length === 2, 'the second poll')
    await settle(() => document.querySelector('[data-testid="device-connect"]') === null, 'the dialog closed')
    await settle(() => text().includes('tang-gh'), 'the connection')
    expect(m!.requests.find((r) => r.url === '/api/connections/github/device')!.method).toBe('POST')
  })

  it('links only to an https address: any other is not made a link', async () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      'http://github.com/login/device',
      '//evil.example/x',
      'not a url',
    ]) {
      await open()
      await settle(() => button(tg.device.open) !== undefined, 'the button')
      m!.fx.data.area.connections.deviceUri = bad
      await click(button(tg.device.open))
      await settle(() => document.querySelector('[data-testid="device-code"]') !== null, 'the code')
      expect(document.querySelector('[data-testid="device-code"]')!.textContent).toBe('WDJB-MJHT')
      const links = [...document.querySelectorAll('a')].filter((a) => a.textContent?.includes(tg.device.openGitHub))
      expect(links, bad).toHaveLength(0)
      expect(document.querySelector(`a[href="${bad}"]`)).toBeNull()
      await m?.unmount()
      m = undefined
    }
  })

  it('says so when the code ran out, and starts again on request', async () => {
    await open()
    await settle(() => button(tg.device.open) !== undefined, 'the button')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await click(button(tg.device.open))
    await settle(() => document.querySelector('[data-testid="device-code"]') !== null, 'the code')
    // The server forgot the flow (it ran out, or was used): a poll answers 410.
    m!.fx.data.area.connections.devices = {}
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
    await settle(() => text().includes(tg.device.expired), 'the explanation')
    await click(button(tg.device.again))
    await settle(() => document.querySelector('[data-testid="device-code"]') !== null, 'a new code')
    expect(m!.requests.filter((r) => r.url === '/api/connections/github/device').length).toBe(2)
  })

  it('stops asking when the dialog is closed', async () => {
    await open()
    await settle(() => button(tg.device.open) !== undefined, 'the button')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await click(button(tg.device.open))
    await settle(() => document.querySelector('[data-testid="device-code"]') !== null, 'the code')
    await click(button(tg.device.cancel))
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)))
    expect(m!.requests.some((r) => r.url.endsWith('/device/poll'))).toBe(false)
  })
})
