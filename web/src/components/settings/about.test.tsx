// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppPages } from '@/components/layout/AppPages'
import { webBuild } from '@/lib/clientInfo'
import { t } from '@/i18n'
import { tab } from '@/i18n/about'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Settings, About: which version this is, and the lines copied for a report of a fault.

const routes = <AppPages routes={[{ path: '*', element: <div>elsewhere</div> }]} dialog={<SettingsRoute />} />

let m: FxMounted | undefined
let fake: FakeShell | undefined
const copied: string[] = []

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  copied.length = 0
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn((s: string) => Promise.resolve(void copied.push(s))) },
  })
})
afterEach(async () => {
  await m?.unmount()
  m = undefined
  fake?.remove()
  fake = undefined
})

const page = () => document.querySelector<HTMLElement>('[data-slot="about"]')
const line = (id: string) => page()?.querySelector<HTMLElement>(`[data-about="${id}"]`) ?? null
const links = () =>
  [...(page()?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])].map((a) => a.getAttribute('href'))

// The navigation's way to it (the window of the tests is a wide one).
const entry = () => document.querySelector<HTMLElement>('nav a[href="/settings/about"]')

const app = (info: object) =>
  installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': info }, platform: 'ios' })

async function open(fixtures: object = {}) {
  m = await mount(routes, { entries: ['/settings/about'], signIn: true, fixtures: { mode: 'accounts', ...fixtures } })
  await settle(() => line('web') !== null, 'About')
}
async function copy() {
  await click(page()!.querySelector('[data-slot="about-copy"]'))
  await settle(() => copied.length > 0, 'the copy')
  return copied[0].split('\n')
}

describe('About', () => {
  it('in the web says the version of the interface and has no app line', async () => {
    await open()
    expect(line('version')!.textContent).toBe(tab.version(webBuild))
    expect(line('web')!.textContent).toContain(webBuild)
    expect(line('app')).toBeNull()
    expect(line('channel')).toBeNull()
    expect(entry()!.textContent).toBe(t.settingsUi.sections.about)
  })

  it('in an app says the version and build of the app', async () => {
    fake = app({ app: '0.1.0', build: '202612240130', bridge: 1, os: 'ios', channel: 'release' })
    await open()
    await settle(() => line('app') !== null, 'the app line')
    expect(line('version')!.textContent).toBe(tab.version('0.1.0'))
    expect(line('app')!.textContent).toContain('0.1.0')
    expect(line('app')!.textContent).toContain(tab.build('202612240130'))
    expect(line('channel')).toBeNull()
  })

  it('says nothing of a build an older app does not tell', async () => {
    fake = app({ app: '0.1.0', bridge: 1, os: 'ios' })
    await open()
    await settle(() => line('app') !== null, 'the app line')
    expect(line('app')!.textContent).toContain('0.1.0')
    expect(line('app')!.textContent).not.toContain(tab.build(''))
    expect(line('channel')).toBeNull()
  })

  it.each([
    ['test', () => tab.testBuild],
    ['development', () => tab.developmentBuild],
  ])('names a %s build', async (channel, words) => {
    fake = app({ app: '0.1.0', bridge: 1, os: 'android', channel })
    await open()
    await settle(() => line('channel') !== null, 'the channel')
    expect(line('channel')!.textContent).toBe(words())
  })

  it('has no app line and no version of the app where the app lacks the call', async () => {
    fake = installFakeShell({ calls: [], platform: 'ios' })
    await open()
    expect(line('app')).toBeNull()
    expect(line('version')!.textContent?.trim()).toBe('')
    expect(line('web')!.textContent).toContain(webBuild)
    expect(fake.calls.filter((c) => c.name === 'shell.info')).toHaveLength(0)
  })

  it('copies the versions, the system and the size of the window, and nothing of the person or the server', async () => {
    fake = app({ app: '0.1.0', build: '202612240130', bridge: 1, os: 'ios', channel: 'test' })
    await open()
    await settle(() => line('app') !== null && line('server') !== null, 'the lines')
    expect(await copy()).toEqual([
      t.appName,
      t.fmt.labeled(tab.app, tab.withBuild('0.1.0', '202612240130')),
      tab.testBuild,
      t.fmt.labeled(tab.web, webBuild),
      t.fmt.labeled(tab.server, 'fixture'),
      t.fmt.labeled(tab.system, 'iOS'),
      t.fmt.labeled(tab.window, `${window.innerWidth} × ${window.innerHeight}`),
    ])
  })

  it('leaves the version of the server out where the client was not told it', async () => {
    m = await mount(routes, {
      // Not a site administrator: `/api/meta` then has no version.
      entries: (fx) => {
        for (const u of fx.data.auth.users) u.siteAdmin = false
        return ['/settings/about']
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => line('web') !== null, 'About')
    expect((await copy()).join('\n')).not.toContain(tab.server)
    expect(line('server')).toBeNull()
  })

  it('links the terms, the privacy text and the rules where they are configured', async () => {
    m = await mount(routes, { entries: ['/settings/preferences'], signIn: true, fixtures: { mode: 'accounts' } })
    m.fx.data.auth.termsUrl = 'https://example.com/terms'
    m.fx.data.auth.privacyUrl = 'https://example.com/privacy'
    await settle(() => entry() !== null, 'the settings')
    await click(entry())
    await settle(() => links().length === 3, 'the links')
    expect(links().slice(0, 2)).toEqual(['https://example.com/terms', 'https://example.com/privacy'])
    expect(links()[2]).toMatch(/^\/rules/)
  })

  it('has no link to terms or privacy text where there is none', async () => {
    await open()
    await settle(() => links().length > 0, 'the rules')
    expect(links()).toEqual([expect.stringMatching(/^\/rules/)])
  })
})
