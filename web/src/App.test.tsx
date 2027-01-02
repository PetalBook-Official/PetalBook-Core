// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { oa } from '@/i18n/oauth'
import { keys } from '@/api/hooks'
import { tcn } from '@/i18n/connection'
import { tg } from '@/i18n/manage'
import { appFeaturesAnswered, click, installDomShims, openLines, settle, startView } from '@/testing/harness'
import { addPage, addPerson, addSpace } from '@/testing/adminScene'

// The real route table, in the real app shell: where the addresses go, who gets
// the administration and what a space that was switched off shows, against the fixture server.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch

beforeEach(() => {
  localStorage.clear()
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

// Starts the app at `path`, as a person signed in already (or in single-user mode). The router is made
// when the module loads, so each start loads it afresh, with the address already in place.
async function boot(
  path: string | (() => string),
  options: {
    mode: 'single' | 'accounts'
    as?: string
    scene?: (d: FixtureData) => void
    // A network the test cuts: nothing gets an answer while it is down, and `status` refuses what it names.
    net?: { down: boolean; status?: (url: string) => number | undefined }
  },
): Promise<FixtureServer> {
  const fx = createFixtureServer({ now: () => Date.now(), mode: options.mode, data: (d) => void options.scene?.(d) })
  globalThis.fetch = fixtureFetch(fx)
  if (options.mode === 'accounts') {
    const login = await globalThis.fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: options.as ?? MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
    })
    expect(login.status).toBe(200)
  }
  const { net } = options
  if (net) {
    const reached = globalThis.fetch
    globalThis.fetch = (input, init) => {
      if (net.down) return Promise.reject(new TypeError('failed'))
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      const status = net.status?.(url)
      if (!status) return reached(input, init)
      const body = '{"error":"forbidden_space","message":"Not yours."}'
      return Promise.resolve(new Response(body, { status, headers: { 'PetalBook-API': '1' } }))
    }
    // The looks at the connection, as fast as a test can have them.
    const { pace } = await import('@/lib/connection')
    pace.between = 20
    pace.away = [50]
  }
  window.history.pushState({}, '', typeof path === 'function' ? path() : path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}
const text = () => document.body.textContent ?? ''
const where = () => window.location.pathname

describe('the address of the exports, which were a page of their own', () => {
  const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
  it('/exports opens My exports, in Import & export', async () => {
    await boot('/exports', { mode: 'accounts' })
    await settle(
      () =>
        where() === '/settings/import' &&
        window.location.hash === '#my-exports-heading' &&
        dialog() !== null &&
        dialog()!.querySelector('#my-exports-heading') !== null,
      'the exports in the settings',
    )
    expect(dialog()!.querySelector('header h2')!.textContent).toBe(t.settingsUi.sections.import)
  })
})

describe('the address of the administration', () => {
  it('a member gets the not-found page, and a single-user server too', async () => {
    await boot('/admin/users', { mode: 'accounts', as: 'dora', scene: (d) => void addPerson(d, 'dora') })
    await settle(() => text().includes(t.notFound), 'a member')
    expect(text()).not.toContain(t.users.createInvite)
    await act(async () => root!.unmount())
    root = undefined
    host!.remove()
    vi.resetModules()
    await boot('/admin/spaces', { mode: 'single' })
    await settle(() => text().includes(t.notFound), 'single-user')
  })
})

describe('the page an MCP client sends a person to', () => {
  it('is /oauth/consent: the page alone, with no app around it', async () => {
    await boot('/oauth/consent?req=r1', {
      mode: 'accounts',
      scene: (d) => {
        d.auth.consents.r1 = {
          client: { name: 'Notes helper', id: 'https://helper.example/', host: 'helper.example' },
          redirectHost: 'helper.example',
          punycode: false,
          scopes: ['read'],
          spaces: [],
          user: { id: 'u', name: 'n' },
        }
      },
    })
    await settle(() => text().includes(oa.consent.titleFor('Notes helper')), 'the consent page')
    expect(where()).toBe('/oauth/consent')
    expect(document.querySelector('[data-sidebar]')).toBeNull()
  })

  it('/oauth/authorize, which the server answers, is asked of the server again with a page load', async () => {
    const replace = vi.fn()
    const loc = window.location
    // jsdom does not navigate; what is asked of it is what is checked.
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...loc, pathname: '/oauth/authorize', search: '?client_id=x', replace },
    })
    try {
      const { default: App } = await import('@/App')
      globalThis.fetch = fixtureFetch(createFixtureServer({ now: () => Date.now(), mode: 'accounts' }))
      host = document.createElement('div')
      document.body.appendChild(host)
      root = createRoot(host)
      window.history.pushState({}, '', '/oauth/authorize?client_id=x')
      await act(async () => root!.render(<App />))
      await settle(() => replace.mock.calls.length > 0, 'the page load')
      expect(replace).toHaveBeenCalledWith('/oauth/authorize?client_id=x')
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: loc })
    }
  })
})

describe('the way into the administration', () => {
  const openUserMenu = async () => {
    await settle(() => document.querySelector(`[aria-label^="${t.userMenu.label}"]`) !== null, 'the user menu')
    await appFeaturesAnswered()
    await click(document.querySelector(`[aria-label^="${t.userMenu.label}"]`))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
    return [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())
  }

  it('an administrator finds it in the user menu', async () => {
    await boot('/s/x/recent', { mode: 'accounts', scene: () => undefined })
    // The first space in use is the personal one: the address above is not a space of theirs.
    await settle(
      () =>
        text().includes(t.spaces.switcher) || document.querySelector(`[aria-label^="${t.userMenu.label}"]`) !== null,
      'the shell',
    )
    expect(await openUserMenu()).toEqual([
      t.userMenu.settings,
      t.userMenu.admin,
      tmo.rules.title,
      to.help.label,
      t.userMenu.signOut,
    ])
    await click(
      [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === t.userMenu.admin),
    )
    await settle(() => where() === '/admin', 'the administration home')
  })

  it('a member does not have the item', async () => {
    await boot('/s/x/recent', { mode: 'accounts', as: 'dora', scene: (d) => void addPerson(d, 'dora') })
    expect(await openUserMenu()).toEqual([t.userMenu.settings, tmo.rules.title, to.help.label, t.userMenu.signOut])
  })

  it('an accounts server keeps Settings in the account menu: no second button for it in the sidebar footer', async () => {
    await boot('/s/x/recent', { mode: 'accounts', as: 'dora', scene: (d) => void addPerson(d, 'dora') })
    await settle(() => document.querySelector(`[aria-label^="${t.userMenu.label}"]`) !== null, 'the shell')
    expect(document.querySelector(`button[aria-label="${t.nav.settings}"]`)).toBeNull()
    expect(await openUserMenu()).toContain(t.userMenu.settings)
  })

  it('Settings of the account menu has the "…" of a Mac there, and nowhere else', async () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10)')
    onTestFinished(() => agent.mockRestore())
    await boot('/s/x/recent', { mode: 'accounts', as: 'dora', scene: (d) => void addPerson(d, 'dora') })
    expect((await openUserMenu())[0]).toBe('设置…')
  })

  it('a single-user server has no user menu at all, and no link to the administration anywhere', async () => {
    await boot('/s/default/recent', { mode: 'single' })
    await settle(() => document.querySelector(`[aria-label="${t.nav.settings}"]`) !== null, 'the shell')
    expect(document.querySelector(`[aria-label^="${t.userMenu.label}"]`)).toBeNull()
    expect(document.querySelector('a[href^="/admin"]')).toBeNull()
  })
})

describe('a space that an administrator switched off', () => {
  it("is in the member's list, marked, and opening it says why instead of failing", async () => {
    let space = ''
    await boot(() => `/s/${space}/recent`, {
      mode: 'accounts',
      as: 'erin',
      scene: (d) => {
        addPerson(d, 'erin')
        space = addSpace(d, '停用的空间', { info: { disabled: true } }).info.id
      },
    })
    await settle(() => text().includes(t.spaces.disabledTitle), 'the notice')
    expect(text()).toContain(t.spaces.disabledHelp)
    // It is asked for nothing: the server would refuse every request.
    expect(text()).not.toContain(t.editor.spaceMissing)
    // The switcher marks it.
    await click(document.querySelector(`[aria-label^="${t.spaces.switcher}"]`))
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length > 0, 'the switcher')
    const entry = [...document.querySelectorAll('[role="menuitemradio"]')].find((e) =>
      e.textContent?.includes('停用的空间'),
    )!
    expect(entry.textContent).toContain(t.spaces.disabledMark)
  })

  it('choosing a space in the switcher opens its home page', async () => {
    let other = ''
    await boot(() => '/', {
      mode: 'accounts',
      scene: (d) => {
        other = addSpace(d, '另一个空间').info.id
      },
    })
    await settle(() => document.querySelector(`[aria-label^="${t.spaces.switcher}"]`) !== null, 'the switcher')
    await click(document.querySelector(`[aria-label^="${t.spaces.switcher}"]`))
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length > 1, 'the switcher')
    await click(
      [...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.textContent?.includes('另一个空间')),
    )
    await settle(
      () => window.location.pathname === `/s/${other}/` || window.location.pathname === `/s/${other}`,
      'its home page',
    )
  })

  it('an administrator is told where to switch it on again', async () => {
    let space = ''
    await boot(() => `/s/${space}/recent`, {
      mode: 'accounts',
      scene: (d) => {
        space = addSpace(d, '关着的', { info: { disabled: true } }).info.id
      },
    })
    await settle(() => text().includes(t.spaces.disabledAdminHelp), 'the notice')
    expect(document.querySelector('a[href="/admin/spaces"]')).not.toBeNull()
  })
})

describe('an administrator opens a space they are not a member of', () => {
  it('from the administration: the space asks why first, then its pages are there, read only, under the banner', async () => {
    let space = ''
    await boot('/admin/spaces', {
      mode: 'accounts',
      scene: (d) => {
        const s = addSpace(d, '别人的空间', { owner: addPerson(d, 'frank'), outside: true })
        space = s.info.id
        addPage(s, '别人写的页面')
      },
    })
    await settle(() => document.querySelector(`a[href="/s/${space}/"]`) !== null, 'the table')
    await click(document.querySelector(`a[href="/s/${space}/"]`))
    await settle(() => text().includes(tg.view.gateTitle), 'the gate')
    expect(text()).not.toContain('别人写的页面')
    await startView()
    await settle(() => text().includes('别人写的页面'), 'the pages')
    expect(where()).toBe(`/s/${space}/`)
    expect(document.querySelector(`[data-slot="home"]`)).not.toBeNull()
    expect(document.querySelector('[data-slot="admin-view-banner"]')!.textContent).toContain(tg.view.banner)
  })

  it('a member is told it does not exist', async () => {
    let space = ''
    await boot(() => `/s/${space}/recent`, {
      mode: 'accounts',
      as: 'gina',
      scene: (d) => {
        addPerson(d, 'gina')
        space = addSpace(d, '另一个', { owner: addPerson(d, 'hal'), outside: true }).info.id
      },
    })
    await settle(() => text().includes(t.editor.spaceMissing), 'not found')
  })

  it('is not said to be missing when asking for it failed, and stays the one used last', async () => {
    let space = ''
    localStorage.setItem('pb.space', 'kept')
    const fx = createFixtureServer({
      now: () => Date.now(),
      mode: 'accounts',
      data: (d) => void (space = addSpace(d, '另一个', { owner: addPerson(d, 'hal'), outside: true }).info.id),
    })
    globalThis.fetch = fixtureFetch(fx)
    await globalThis.fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
    })
    localStorage.setItem('pb.space', space)
    // Said to wait: the client does not ask once more by itself.
    const asked = `/api/admin/spaces/${space}`
    fx.fail('GET', asked, 503, { code: 'internal', message: 'it broke' }, { headers: { 'Retry-After': '60' } })
    window.history.pushState({}, '', `/s/${space}/recent`)
    const { default: App } = await import('@/App')
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root!.render(<App />))
    const retry = () =>
      [...document.querySelectorAll<HTMLButtonElement>('[data-slot="error-state"] button')].find(
        (b) => b.textContent === t.list.retry,
      )
    await settle(() => retry() !== undefined, 'the error')
    expect(text()).not.toContain(t.editor.spaceMissing)
    expect(localStorage.getItem('pb.space')).toBe(space)
    // A part that is drawn late may ask once more, and the failure stays: it is not asked without end.
    await act(async () => new Promise((r) => setTimeout(r, 300)))
    expect(retry()).toBeDefined()
    expect(fx.requests.filter((r) => r.url === asked).length).toBeLessThanOrEqual(2)
    fx.clear()
    await click(retry())
    await settle(() => text().includes('另一个'), 'the space')
  })

  it('goes back to a space of theirs from a space that is not, and forgets it as the last one', async () => {
    // A space that is gone (a demo whose data was reset): it was the last one used.
    localStorage.setItem('pb.space', 'GONE000000')
    await boot(() => '/s/GONE000000/', { mode: 'accounts', as: 'gina', scene: (d) => void addPerson(d, 'gina') })
    await settle(() => text().includes(t.editor.spaceMissing), 'not found')
    const back = [...document.querySelectorAll('a')].find((a) => a.textContent === t.editor.backToList)!
    await click(back)
    await settle(() => !text().includes(t.editor.spaceMissing), 'a space of theirs')
    expect(window.location.pathname).not.toContain('GONE000000')
    expect(localStorage.getItem('pb.space')).not.toBe('GONE000000')
  })
})

describe('an administrator in a space they are not a member of', () => {
  const frankSpace = (d: FixtureData) =>
    addSpace(d, '别人的空间', { owner: addPerson(d, 'frank'), outside: true, info: { inbox: '待整理' } }).info.id
  const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')

  it('has the settings of that space: its name, its real inbox, its members and sync', async () => {
    let space = ''
    const fx = await boot(() => `/s/${space}/recent`, { mode: 'accounts', scene: (d) => void (space = frankSpace(d)) })
    await settle(() => text().includes('别人的空间'), 'the space')
    // The server lists the members of the space: its owner is the one.
    const frank = fx.data.auth.users.find((u) => u.username === 'frank')!
    fx.reply('GET', '/api/spaces/:space/members', {
      members: [{ userId: frank.id, username: 'frank', name: frank.name, role: 'owner', disabled: false }],
      groups: [],
    })
    // The space in use is the one whose settings open.
    await act(async () => {
      window.history.pushState({}, '', '/settings/sync')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(
      () => where() === '/settings/sync' && dialog() !== null && dialog()!.textContent!.includes(tm.card.title),
      'the sync section',
    )
    expect(dialog()!.textContent).not.toContain(t.remote.ownerOnly)
    await click([...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.general))
    await settle(() => dialog()!.querySelector('[data-spot-opens]') !== null, 'the rows')
    await openLines(dialog()!)
    await settle(
      () =>
        [...dialog()!.querySelectorAll('input')].some((i) => i.value === '别人的空间') &&
        [...dialog()!.querySelectorAll('input')].some((i) => i.value === '待整理'),
      'the name and the inbox',
    )
    expect(dialog()!.textContent).not.toContain(t.editor.spaceMissing)
    await click([...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.members))
    await settle(() => dialog()!.textContent!.includes('frank'), 'the members')
  })

  it('cannot import into it, even in a view: a view only reads', async () => {
    let space = ''
    await boot(() => `/s/${space}/import`, { mode: 'accounts', scene: (d) => void (space = frankSpace(d)) })
    await settle(() => text().includes(tg.view.gateTitle), 'the gate')
    await startView()
    await settle(() => text().includes(t.permissions.readOnlyNote), 'read only')
    expect(text()).not.toContain(t.import.intro)
  })
})

describe('what the app knows of a space it is showing', () => {
  const frankSpace = (d: FixtureData) => {
    const s = addSpace(d, '别人的空间', { owner: addPerson(d, 'frank'), outside: true })
    addPage(s, '别人写的页面')
    return { space: s.info.id }
  }
  // Asks the server for something in the space, as any request of the app would.
  const ask = async (space: string) => {
    const { spaceApi } = await import('@/api/client')
    await act(
      async () =>
        void (await spaceApi(space)
          .tree()
          .catch(() => undefined)),
    )
  }

  it('an administrator viewing a space is shown the disabled notice when it is switched off meanwhile', async () => {
    let space = ''
    const fx = await boot(() => `/s/${space}/recent`, {
      mode: 'accounts',
      scene: (d) => void (space = frankSpace(d).space),
    })
    await startView()
    await settle(() => text().includes('别人写的页面'), 'the pages')
    fx.call('POST', `/api/admin/spaces/${space}/disable`)
    // The server refuses what is asked of a space that is switched off.
    fx.fail('GET', '/api/spaces/:space/tree', 403, { code: 'space_disabled' }, { times: 1 })
    await ask(space)
    await settle(() => text().includes(t.spaces.disabledTitle), 'the notice')
    // And back again.
    fx.call('POST', `/api/admin/spaces/${space}/enable`)
    // The viewed space is read in the cache of the organization the app acts in.
    const { queryClient } = await import('@/App')
    const { activeTenantClient } = await import('@/lib/tenantClient')
    const qc = activeTenantClient() ?? queryClient
    await act(async () => void (await qc.invalidateQueries({ queryKey: keys.viewedSpace(space) })))
    await settle(() => text().includes('别人写的页面'), 'the pages again')
  })

  it('a space opened from the administration is read as it is now, not as an older search left it', async () => {
    let space = ''
    const fx = await boot('/admin/spaces', { mode: 'accounts', scene: (d) => void (space = frankSpace(d).space) })
    await settle(() => document.querySelector(`a[href="/s/${space}/"]`) !== null, 'the table')
    // Switched off by someone else; the table on screen does not know.
    fx.call('POST', `/api/admin/spaces/${space}/disable`)
    await click(document.querySelector(`a[href="/s/${space}/"]`))
    await settle(() => text().includes(t.spaces.disabledTitle), 'the notice')
  })

  it('a space that is deleted while it is viewed is not found', async () => {
    let space = ''
    const fx = await boot(() => `/s/${space}/recent`, {
      mode: 'accounts',
      scene: (d) => void (space = frankSpace(d).space),
    })
    // A short window, so the recheck that a 404 inside it waits for comes soon:
    // waiting the real five seconds made the test depend on a runner's speed.
    // Set on the app's own copy of the module (the modules are loaded anew per test).
    const { notFoundRecheck } = await import('@/api/hooks')
    const window = notFoundRecheck.ms
    notFoundRecheck.ms = 200
    onTestFinished(() => void (notFoundRecheck.ms = window))
    await startView()
    await settle(() => text().includes('别人写的页面'), 'the pages')
    fx.call('DELETE', `/api/admin/spaces/${space}`)
    await ask(space)
    await settle(() => text().includes(t.editor.spaceMissing), 'not found')
  })

  // A member of a space, who is removed from it (or whose space is deleted) by someone else.
  const removable = () => {
    let fx: FixtureServer | undefined
    let space = ''
    const scene = (d: FixtureData) => {
      addPerson(d, 'ivy')
      space = addSpace(d, '共享的', { owner: addPerson(d, 'jon') }).info.id
    }
    // Taking the member out: the space is no longer among theirs.
    const remove = () => void (fx!.data.spaces = fx!.data.spaces.filter((s) => s.info.id !== space))
    return { scene, space: () => space, remove, got: (f: FixtureServer) => void (fx = f) }
  }

  it('a member removed from a space meanwhile finds it gone once the window is looked at again', async () => {
    const x = removable()
    x.got(await boot(() => `/s/${x.space()}/recent`, { mode: 'accounts', as: 'ivy', scene: x.scene }))
    await settle(
      () => text().includes(t.nav.quickNote) || document.querySelector(`[aria-label="${t.list.newPage}"]`) !== null,
      'the space',
    )
    x.remove()
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
    })
    await settle(() => text().includes(t.editor.spaceMissing), 'not found')
  })

  it('a 404 from a space the list holds makes the list be read again, not offering the page text back', async () => {
    const x = removable()
    x.got(await boot(() => `/s/${x.space()}/recent`, { mode: 'accounts', as: 'ivy', scene: x.scene }))
    await settle(() => document.querySelector(`[aria-label="${t.list.newPage}"]`) !== null, 'the space')
    x.remove()
    // The list was read a moment ago: a 404 is looked into only after a few seconds.
    const now = Date.now()
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 10_000)
    try {
      await ask(x.space())
    } finally {
      spy.mockRestore()
    }
    await settle(() => text().includes(t.editor.spaceMissing), 'not found')
  })
})

describe('without a connection', () => {
  const space = { id: '', page: '' }
  const scene = (d: FixtureData) => {
    const s = addSpace(d, '离线空间')
    space.id = s.info.id
    space.page = addPage(s, '未读过的页面', '页面的正文。', { tags: ['留着的标签'] })
  }

  it('with nothing to show, the whole screen says so, and the app opens by itself when answers come', async () => {
    const net = { down: true }
    await boot('/', { mode: 'accounts', net })
    await settle(() => text().includes(tcn.screen), 'the whole screen')
    const notice = document.querySelector('[data-slot="error-state"]')!
    expect(notice.parentElement).toBe(host)
    expect(notice.querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/svg/)
    expect(notice.querySelector('h1')!.textContent).toBe(tcn.reach.none.title)
    expect(text()).not.toContain('登录状态')
    net.down = false
    await settle(() => document.querySelector('main') !== null, 'the app')
  })

  it('a page that was not read says so inside the app, and opens by itself', async () => {
    const net = { down: false }
    await boot(() => `/s/${space.id}/recent`, { mode: 'accounts', net, scene })
    const link = () => document.querySelector<HTMLAnchorElement>(`main a[href$="/p/${space.page}"]`)
    await settle(() => link() !== null, 'the list')
    net.down = true
    await click(link())
    await settle(() => text().includes(tcn.under.page.title), 'the notice in the page')
    expect(document.querySelector('header')).not.toBeNull()
    expect(document.querySelector('[data-slot="sidebar"]')).not.toBeNull()
    net.down = false
    await settle(() => text().includes('页面的正文。'), 'the page')
  })

  it('keeps a list that was read, and a refusal still takes it away', async () => {
    const net: { down: boolean; status?: (url: string) => number | undefined } = { down: false }
    await boot(() => `/s/${space.id}/tags`, { mode: 'accounts', net, scene })
    await settle(() => text().includes('留着的标签'), 'the tags')
    // What the pages of the organization are read into.
    const { activeTenantClient } = await import('@/lib/tenantClient')
    const again = () => act(async () => void (await activeTenantClient()!.refetchQueries()))
    const main = () => document.querySelector('main')!.textContent!
    net.down = true
    await again()
    // The read failed, and the page has been drawn with that.
    expect(
      activeTenantClient()!
        .getQueryCache()
        .findAll({ predicate: (q) => q.state.status === 'error' }),
    ).not.toEqual([])
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(main()).toContain('留着的标签')
    net.down = false
    net.status = (url) => (url.includes('/tags') ? 403 : undefined)
    await again()
    await settle(() => main().includes(t.tags.loadFailed), 'the refusal')
  })
})
