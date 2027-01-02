// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { openedSpace } from '@/api/fixtures/data/scenes'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { tcl } from '@/i18n/clients'
import { tt } from '@/i18n/tenants'
import { addTenant } from '@/testing/adminScene'
import { customValue, openLine, revealSetting } from '@/testing/settingsPage'
import { click, installDomShims, openLines, settle } from '@/testing/harness'
import { answer, asked, question } from '@/testing/question'

// A link into the settings of a space names the space only: the tab goes to the organization it is in. The app is
// booted on the browser's history, which has the organization in its addresses.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  markSignedIn()
  vi.restoreAllMocks()
  root = host = undefined
  vi.resetModules()
})

// `hosts`: the host each organization is served at.
const scene = (hosts: Record<string, string>) => (d: FixtureData) => {
  for (const [slug, name, space] of [
    ['acme', 'Acme', 'Acme 手册'],
    ['globex', 'Globex', 'Globex 公告'],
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
  }
}

const APP = 'app.notes.example.test'
const GLOBEX = { globex: 'globex.example' }
// The addresses the browser was sent to.
let assigned: string[] = []

const spaceOf = (fx: FixtureServer, name: string) => fx.data.spaces.find((s) => s.info.name === name)!.info.id

// `here`: what the browser says the page's host is (with `hosts`).
async function boot(at: (fx: FixtureServer) => string, hosts: Record<string, string> = {}, here = APP, from?: string) {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: scene(hosts) })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  window.history.pushState(from ? { usr: { from }, key: 'first', idx: 0 } : {}, '', at(fx))
  const { default: App } = await import('@/App')
  const { hostNav } = await import('@/lib/orgHost')
  assigned = []
  vi.spyOn(hostNav, 'here').mockReturnValue(here)
  vi.spyOn(hostNav, 'assign').mockImplementation((url) => void assigned.push(url))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
  return fx
}

const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
// The name on General, as its row shows it.
const named = (name: string) => () =>
  !!dialog()?.querySelector('[aria-labelledby="space-name-title"]')?.textContent?.includes(name)
const text = () => document.body.textContent ?? ''
const wait = (ms = 300) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const handoffs = (fx: FixtureServer) =>
  fx.requests.filter((r) => r.url === '/api/session/handoff').map((r) => JSON.parse(r.body ?? '{}') as unknown)
const retry = () => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === t.list.retry)

// A link followed inside the app.
// (`inside`: from the settings themselves, whose links replace their entry.)
async function follow(url: string, from: string, inside = false) {
  const state = {
    usr: { from },
    key: `k${Math.random()}`,
    idx: ((window.history.state?.idx as number) ?? 0) + (inside ? 0 : 1),
  }
  await act(async () => {
    window.history[inside ? 'replaceState' : 'pushState'](state, '', url)
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
  })
}

describe('the settings of a space of another organization', () => {
  it.each([
    ['a plain address', (id: string) => `/settings/general?space=${id}`, undefined],
    // Not from a space: no page of one is behind to move the tab.
    ["another organization's address", (id: string) => `/o/acme/settings/general?space=${id}`, '/drop'],
  ])('opens them in that organization, from %s', async (_name, address, from) => {
    await boot((fx) => address(spaceOf(fx, 'Globex 公告')), {}, APP, from)
    await settle(named('Globex 公告'), "the space's settings")
    expect(window.location.pathname).toBe('/o/globex/settings/general')
  })

  it('opens them from a link followed inside the app, stays there, and closes to the space', async () => {
    const fx = await boot(() => '/o/acme/')
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    const id = spaceOf(fx, 'Globex 公告')
    await follow(`/o/acme/settings/general?space=${id}`, '/s/' + spaceOf(fx, 'Acme 手册'))
    await settle(named('Globex 公告'), "the space's settings")
    await wait(200)
    expect(named('Globex 公告')()).toBe(true)
    expect(window.location.pathname).toBe('/o/globex/settings/general')
    await click(document.querySelector('[data-slot="settings-close"]'))
    await settle(() => dialog() === null, 'the settings to close')
    await wait()
    expect(window.location.pathname).toBe(`/o/acme/s/${spaceOf(fx, 'Acme 手册')}`)
  })

  // Settings that name no space: the one used last is of another organization than the page's.
  it('stays in the organization of the page when no space is named', async () => {
    const fx = await boot((fx) => {
      localStorage.setItem('pb.space', spaceOf(fx, 'Acme 手册'))
      return '/o/globex/todos'
    })
    await wait()
    await follow('/o/globex/settings/preferences', '/todos')
    await settle(() => dialog() !== null, 'the settings')
    await wait()
    expect(window.location.pathname).toBe('/o/globex/settings/preferences')
    expect(dialog()!.textContent).not.toContain('Acme 手册')
    expect(handoffs(fx)).toEqual([])
  })

  it('stays there after a space of another organization was visited and left', async () => {
    const fx = await boot(() => '/o/acme/drop')
    await wait()
    await follow(`/s/${spaceOf(fx, 'Globex 公告')}`, '/drop')
    await settle(() => window.location.pathname.startsWith('/o/globex/s/'), "Globex's space")
    await wait()
    await follow('/o/acme/drop', '/drop')
    await wait()
    await follow('/o/acme/settings/preferences', '/drop')
    await settle(() => dialog() !== null, 'the settings')
    await wait()
    expect(window.location.pathname).toBe('/o/acme/settings/preferences')
  })

  it('still says that a space which is nowhere of the person does not exist', async () => {
    await boot(() => '/o/acme/settings/general?space=NOSUCHSPACE')
    await settle(() => (dialog()?.textContent ?? '').includes(t.editor.spaceMissing), 'the note')
    expect(window.location.pathname).toBe('/o/acme/settings/general')
  })
})

// The page is on the organization's own host already, or an app: the tab switches in place.
describe('an organization with a host, where the page itself can switch', () => {
  it.each([
    ['another organization', '/o/acme/', 'Acme 手册', (fx: FixtureServer) => '/s/' + spaceOf(fx, 'Acme 手册')],
    ['the personal home', '/drop', '', () => '/drop'],
  ])('opens the settings from %s', async (_name, start, shown, from) => {
    const fx = await boot(() => start, GLOBEX, 'globex.example')
    await settle(() => !!document.querySelector(shown ? 'main' : 'body') && text().includes(shown), 'the start')
    await wait()
    await follow(`${start === '/drop' ? '' : '/o/acme'}/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, from(fx))
    await settle(named('Globex 公告'), "the space's settings")
    await wait()
    expect(window.location.pathname).toBe('/o/globex/settings/general')
    expect(handoffs(fx)).toEqual([])
    expect(assigned).toEqual([])
  })
})

describe('an organization served at another host', () => {
  const nextOf = (id: string) => ({ host: 'globex.example', next: `/o/globex/settings/general?space=${id}` })

  it.each([
    ['a plain address', '/settings/general', undefined],
    ['an address with no page to go back to', '/o/acme/settings/general', undefined],
    ['an address over a page', '/o/acme/settings/general', '/drop'],
  ])('is handed over to with the settings as the target, from %s', async (_name, path, from) => {
    const fx = await boot((fx) => `${path}?space=${spaceOf(fx, 'Globex 公告')}`, GLOBEX, APP, from)
    await settle(() => assigned.length > 0, 'the handoff')
    await wait()
    expect(handoffs(fx)).toEqual([nextOf(spaceOf(fx, 'Globex 公告'))])
    expect(assigned).toHaveLength(1)
  })

  it('goes nowhere on an answer that comes after the settings were closed', async () => {
    const fx = await boot(() => '/o/acme/', GLOBEX)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    const answer = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (input instanceof Request ? false : String(input).includes('/session/handoff')) await held
      return answer(input, init)
    }
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/drop')
    await settle(() => !!dialog()?.querySelector('[data-slot="settings-close"]') || !!dialog(), 'the settings')
    await wait()
    await click(document.querySelector('[data-slot="settings-close"]'))
    await settle(() => dialog() === null, 'the settings to close')
    release()
    await wait()
    expect(handoffs(fx)).toHaveLength(1)
    expect(assigned).toEqual([])
  })

  it('says so when the handoff fails, and tries again on request', async () => {
    const fx = await boot(() => '/o/acme/', GLOBEX)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    fx.fail('POST', '/api/session/handoff', 500, { code: 'internal', message: 'it broke' }, { times: 1 })
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/drop')
    await settle(() => !!retry(), 'the failure')
    expect(assigned).toEqual([])
    await click(retry()!)
    await settle(() => assigned.length === 1, 'the second try')
    expect(handoffs(fx)).toHaveLength(2)
  })

  it('offers the same when the person answers the browser by staying', async () => {
    const fx = await boot((fx) => `/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, GLOBEX)
    await settle(() => assigned.length === 1, 'the handoff')
    await act(async () => {
      const e = new Event('beforeunload', { cancelable: true })
      e.preventDefault()
      window.dispatchEvent(e)
      await new Promise((r) => setTimeout(r, 20))
    })
    await settle(() => !!retry(), 'the note')
    await click(retry()!)
    await settle(() => assigned.length === 2, 'the second try')
    expect(handoffs(fx)).toHaveLength(2)
  })
})

describe('unsaved values on the page behind', () => {
  const field = () =>
    document.querySelector<HTMLInputElement>('[data-key="signin.maxFailures"] input:not([type="checkbox"])')

  async function typed(hosts: Record<string, string>) {
    const fx = await boot(() => '/o/acme/admin/security/settings', hosts)
    await revealSetting('signin.maxFailures')
    await openLine('site:signin.maxFailures')
    await customValue(document.querySelector('[data-key="signin.maxFailures"]'))
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(field(), '12')
      field()!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await follow('/o/acme/settings/security', '/admin/security/settings')
    await settle(() => dialog() !== null, 'the settings')
    return fx
  }

  it.each([
    ['in place', {}],
    ['by a handoff', GLOBEX],
  ])('are asked about before the tab moves %s, and kept on a no', async (_name, hosts) => {
    const fx = await typed(hosts)
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/admin/security/settings', true)
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'keep')
    await settle(() => window.location.pathname === '/o/acme/admin/security/settings', 'the page behind')
    await wait()
    expect(question()).toBeNull()
    expect(field()!.value).toBe('12')
    expect(handoffs(fx)).toEqual([])
  })

  it('are asked about once when another host is the target', async () => {
    const fx = await typed(GLOBEX)
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/admin/security/settings', true)
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'discard')
    await settle(() => assigned.length === 1, 'the handoff')
    const left = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(left)
    expect(left.defaultPrevented).toBe(false)
    expect(question()).toBeNull()
  })

  it('are left on a yes', async () => {
    const fx = await typed({})
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/admin/security/settings', true)
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'discard')
    await settle(named('Globex 公告'), "the space's settings")
    expect(question()).toBeNull()
  })

  // With a mouse on a wide screen the settings have no step of their own for the question: Back closes them.
  const go = async (way: 'back' | 'forward') => {
    window.history[way]()
    await wait()
  }

  it('are no longer asked about once the settings are closed, and asked about again when they are back', async () => {
    const q = { title: tt.settings.leaveUnsaved.title(1) }
    const fx = await typed({})
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, '/admin/security/settings', true)
    await asked(q)
    await go('back')
    expect(window.location.pathname).toBe('/o/acme/admin/security/settings')
    expect(dialog()).toBeNull()
    expect(question()).toBeNull()
    expect(field()!.value).toBe('12')
    await go('forward')
    await answer(q, 'discard')
    await settle(named('Globex 公告'), "the space's settings")
    expect(question()).toBeNull()
  })

  it('are no longer asked about for signing out once the settings that began it are closed', async () => {
    const fx = await typed({})
    // This device is the first of the list.
    await settle(() => !!dialog()?.querySelector('[data-slot="devices"] [data-spot-opens]'), 'the list')
    await openLines(dialog()!.querySelector('[data-slot="devices"] li')!)
    const end = () =>
      [...(dialog()?.querySelectorAll('[data-slot="settings-page"] button') ?? [])].find(
        (b) => b.textContent === tcl.devices.end,
      )
    await settle(() => !!end(), 'the devices')
    await click(end()!)
    const sure = () => document.querySelector('[data-slot="alert-dialog-action"]:not([data-answer])')
    await settle(() => !!sure(), 'whether to end this device')
    await click(sure()!)
    await asked({ title: tt.settings.leaveUnsaved.title(1) })
    await go('back')
    expect(dialog()).toBeNull()
    expect(question()).toBeNull()
    expect(field()!.value).toBe('12')
    expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
  })

  it('are no longer asked about for signing out from the list once the settings are closed', async () => {
    const fx = await typed({})
    const out = () => dialog()?.querySelector<HTMLElement>('[data-slot="sign-out"]')
    await settle(() => !!out(), 'the way out')
    await click(out()!)
    await asked({ title: tt.settings.leaveUnsaved.title(1) })
    await go('back')
    expect(dialog()).toBeNull()
    expect(question()).toBeNull()
    expect(field()!.value).toBe('12')
    expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
  })
})

describe('an open page whose save failed, behind the settings', () => {
  const title = () =>
    document.querySelector<HTMLTextAreaElement>(`[aria-label="${t.editor.titlePlaceholder}"]`) ?? undefined
  // Typed in the page, and refused by the server; the settings are open over it.
  async function failed(hosts: Record<string, string>) {
    let page = ''
    const fx = await boot((fx) => {
      const acme = spaceOf(fx, 'Acme 手册')
      const made = fx.call('POST', `/api/spaces/${acme}/pages`, { title: 'Plan', folder: '' })
      page = `/s/${acme}/p/${(made.body as { id: string }).id}`
      return `/o/acme${page}`
    }, hosts)
    await settle(() => !!title(), 'the editor')
    fx.fail('PUT', '/api/spaces/:space/pages/:id/draft', 500, { code: 'internal', message: 'it broke' })
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(title()), 'value')!.set!
      set.call(title(), 'Typed')
      title()!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle(() => fx.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/draft')), 'the save')
    await wait()
    await follow('/o/acme/settings/preferences', page)
    await settle(() => dialog() !== null, 'the settings')
    return { fx, page }
  }

  const full = () => {
    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('pb.draft.')) throw new Error('full')
      set.call(this, k, v)
    })
  }
  const closing = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('is asked about before the tab moves, and kept on a no, when this device could not keep it', async () => {
    full()
    const { fx, page } = await failed({})
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, page, true)
    await answer(t.editor.leaveNotKept, 'keep')
    await settle(() => window.location.pathname === `/o/acme${page}`, 'the page')
    expect(title()!.value).toBe('Typed')
  })
  it('is asked about once when another host is the target', async () => {
    full()
    const { fx, page } = await failed(GLOBEX)
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, page, true)
    await answer(t.editor.leaveNotKept, 'discard')
    await settle(() => assigned.length === 1, 'the handoff')
    expect(closing()).toBe(false)
    expect(question()).toBeNull()
  })
  it('is not asked about when it is on this device, not by the window either', async () => {
    const { fx, page } = await failed(GLOBEX)
    expect(closing()).toBe(true)
    await follow(`/o/acme/settings/general?space=${spaceOf(fx, 'Globex 公告')}`, page, true)
    await settle(() => assigned.length === 1, 'the handoff')
    expect(question()).toBeNull()
    expect(closing()).toBe(false)
    expect(Object.values(localStorage).join('')).toContain('Typed')
  })
})

describe('a space that is only open to the organization, used last', () => {
  it.each(['/todos', '/drop'])('is still the one of the sidebar at %s', async (path) => {
    let id = ''
    await boot((fx) => {
      const acme = fx.data.spaces.find((s) => s.info.name === 'Acme 手册')!.tenant!
      id = openedSpace(fx, acme, 'read', 'Open to all').info.id
      return `/o/acme/s/${id}`
    })
    const current = () => document.querySelector('[data-slot="sidebar"]')?.textContent ?? ''
    await settle(() => current().includes('Open to all'), 'the space')
    await follow(`/o/acme${path}`, '')
    await wait()
    expect(current()).toContain('Open to all')
    // As after a reload: the choice is read from the storage.
    expect(localStorage.getItem('pb.space')).toBe(id)
    expect(localStorage.getItem('pb.space.org')).toBeTruthy()
  })
})
