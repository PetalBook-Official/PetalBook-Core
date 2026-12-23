// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, rememberUser, request } from '@/api/client'
import { manageApi } from '@/api/manage'
import type { ViewAsStarted } from '@/api/types'
import { t } from '@/i18n'
import { forgetViewAs, leaveView, startViewAs, viewAsEntry, viewAsId, viewAsReturn } from '@/lib/viewAs'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addPerson, addSpace } from '@/testing/adminScene'
import { ToViewAs } from './ToViewAs'
import { ExitViewButton } from '@/components/layout/AppSidebar'
import { ViewAsBanner, exitViewAs } from './Banner'

// Viewing the app as a person (docs/api.md, "Viewing as a person"): the tab opened at /as/<id> keeps the id in its own
// sessionStorage and sends it on every request; the banner says so and leads out. What the server answers a view (the
// person's session, their read-only spaces, the refusals) is its own Go tests': here the refusals are declared.

beforeAll(installDomShims)
beforeEach(() => {
  sessionStorage.clear()
  forgetViewAs()
})

let m: FxMounted | undefined
afterEach(async () => {
  forgetViewAs()
  await m?.unmount()
  m = undefined
})

// The signed-in administrator, a person with a space of their own making, and a view of them opened by this browser.
async function scene() {
  let amy = { id: '', space: '' }
  m = await mount(<div />, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        const person = addPerson(d, 'amy')
        amy = { id: person.id, space: addSpace(d, '团队', { owner: person }).info.id }
      },
    },
    entries: ['/'],
  })
  // Nothing asks for a notice or an approval here: the view starts at once.
  const view = (await manageApi.startViewAs(amy.id, '检查一个问题')) as ViewAsStarted
  return { amy, view }
}

describe('a tab that views the app as a person', () => {
  it('keeps the id from /as/<id> in its own storage and shows /', () => {
    history.replaceState(null, '', '/as/va_abc')
    expect(startViewAs()).toBe('va_abc')
    expect(location.pathname).toBe('/')
    expect(sessionStorage.getItem('petalbook.viewAs')).toBe('va_abc')
    expect(document.documentElement.dataset.viewAs).toBe('')
    // A reload of the tab keeps it; another tab (its own empty storage) has none.
    expect(startViewAs()).toBe('va_abc')
    sessionStorage.clear()
    expect(startViewAs()).toBeNull()
    expect(document.documentElement.dataset.viewAs).toBeUndefined()
  })

  it('sends the header on every request of the tab, and none once it is left', async () => {
    const { amy, view } = await scene()
    // Before: this tab is the administrator's own.
    await api.spaces()
    expect(m!.requests.at(-1)!.viewAs).toBeNull()

    history.replaceState(null, '', `/as/${view.id}`)
    startViewAs()
    await request('/session')
    expect(m!.requests.at(-1)!.viewAs).toBe(view.id)
    await api.spaces()
    expect(m!.requests.at(-1)!.viewAs).toBe(view.id)
    // Every write and everything of the person's own is refused by the server: the client says so by the code.
    m!.fx.fail('POST', '/api/spaces', 403, { code: 'view_as_read_only' })
    m!.fx.fail('GET', '/api/notifications', 403, { code: 'view_as_read_only' })
    m!.fx.fail('GET', '/api/account', 403, { code: 'view_as_read_only' })
    for (const call of [
      () => request('/spaces', { method: 'POST', body: { name: 'x' } }),
      () => request('/notifications'),
      () => request('/account'),
    ])
      await expect(call()).rejects.toMatchObject({ code: 'view_as_read_only' })
    // The three refused requests were made with the header, so the server knew whose view they were.
    const refused = m!.requests.filter((r) =>
      [
        ['POST', '/api/spaces'],
        ['GET', '/api/notifications'],
        ['GET', '/api/account'],
      ].some(([method, url]) => r.method === method && r.url === url),
    )
    expect(refused).toHaveLength(3)
    expect(refused.map((r) => r.viewAs)).toEqual([view.id, view.id, view.id])

    // Leaving: the server is told without the header, and the tab leaves.
    let left = false
    const before = m!.requests.length
    await exitViewAs(amy.id, () => (left = true))
    expect(left).toBe(true)
    expect(viewAsId()).toBeNull()
    const end = m!.requests.slice(before).find((r) => r.method === 'DELETE')!
    expect(end.url).toBe(`/api/admin/users/${amy.id}/view-as`)
    expect(end.viewAs).toBeNull()
    // The view is over: the server refuses its id.
    m!.fx.fail('GET', '/api/spaces', 403, { code: 'view_as_ended' })
    history.replaceState(null, '', `/as/${view.id}`)
    startViewAs()
    await expect(api.spaces()).rejects.toBeInstanceOf(ApiError)
    await expect(api.spaces()).rejects.toMatchObject({ code: 'view_as_ended' })
  })

  it('ends the view on the server while the browser says the administrator is signed in', async () => {
    const { amy, view } = await scene()
    history.replaceState(null, '', `/as/${view.id}`)
    startViewAs()
    // As the two tabs leave it: the marker names the administrator, this one has seen the person.
    localStorage.setItem('pb.signedIn', m!.fx.data.auth.signedIn!)
    rememberUser(amy.id)
    const before = m!.requests.length
    await exitViewAs(amy.id, () => undefined)
    expect(m!.requests.slice(before).map((r) => `${r.method} ${r.url}`)).toEqual([
      `DELETE /api/admin/users/${amy.id}/view-as`,
    ])
    localStorage.removeItem('pb.signedIn')
  })

  it('shows a banner with the person, read only, the time left and a way out', async () => {
    const { amy, view } = await scene()
    history.replaceState(null, '', `/as/${view.id}`)
    startViewAs()
    await m!.unmount()
    let left = false
    m = await mount(
      <ViewAsBanner
        view={{ ...view, viewer: { name: 'admin' }, hidden: 1 }}
        user={amy.id}
        name="名 amy"
        leave={() => (left = true)}
      />,
      { fixtures: true },
    )
    const banner = document.querySelector('[data-slot="view-as-banner"]')!
    expect(banner.getAttribute('aria-label')).toBe(t.viewAs.region)
    expect(banner.textContent).toContain(t.viewAs.viewing('名 amy'))
    expect(banner.textContent).toContain(t.viewAs.readOnly)
    expect(banner.textContent).toContain(t.viewAs.left(60))
    const exit = banner.querySelector<HTMLButtonElement>(`button[aria-label="${t.viewAs.exitLabel}"]`)!
    expect(exit).not.toBeNull()
    await click(exit)
    await settle(() => left, 'left')
    expect(viewAsId()).toBeNull()
  })

  describe('leaving goes back to the console page of the person', () => {
    const start = (id: string, back?: string) => {
      history.replaceState(null, '', `/as/${id}${back ? `?back=${encodeURIComponent(back)}` : ''}`)
      return startViewAs()
    }

    it('keeps the console address the view was started from, for the site and for an organization', () => {
      start('va_1', '/admin/user/u1')
      expect(viewAsReturn()).toBe('/admin/user/u1')
      // A reload of the tab (the address is `/` then) keeps it.
      history.replaceState(null, '', '/')
      startViewAs()
      expect(viewAsReturn()).toBe('/admin/user/u1')
      forgetViewAs()
      start('va_2', '/o/contoso/admin/t/northwind/user/u2')
      expect(viewAsReturn()).toBe('/o/contoso/admin/t/northwind/user/u2')
      forgetViewAs()
      start('va_3', '/admin/t/northwind/user/u3')
      expect(viewAsReturn()).toBe('/admin/t/northwind/user/u3')
    })

    it('rejects dot segments and encoded separators, which would leave the console', () => {
      for (const bad of [
        '/admin/%2e%2e/login',
        '/admin/%2E%2E/login',
        '/admin/%2e./login',
        '/admin/.%2E/login',
        '/admin/../login',
        '/admin/./user/u1',
        '/admin/user/..',
        '/o/contoso/admin/../../login',
        '/o/contoso/admin/%2e%2e/%2e%2e/login',
        '/admin/user%2fx',
        '/admin/user%2Fx',
        '/admin/user%5cx',
        '/admin/user%5Cx',
        '/admin/user\\x',
      ]) {
        start('va_x', bad)
        expect(viewAsReturn(), bad).toBe('/admin')
        expect(viewAsEntry('va_x', bad), bad).toBe('/as/va_x')
        forgetViewAs()
      }
      // A plain address with dots inside a name is still the console's.
      start('va_y', '/admin/user/a.b')
      expect(viewAsReturn()).toBe('/admin/user/a.b')
    })

    it('writes the entry address with the console page, and without one that is not the console', () => {
      expect(viewAsEntry('va_1', '/o/contoso/admin/user/u1?x=1')).toBe(
        '/as/va_1?back=%2Fo%2Fcontoso%2Fadmin%2Fuser%2Fu1%3Fx%3D1',
      )
      expect(viewAsEntry('va_1', '/spaces')).toBe('/as/va_1')
    })

    it('falls back to the console, never to / or the login page', () => {
      start('va_1')
      expect(viewAsReturn()).toBe('/admin')
      forgetViewAs()
      // An address that is not the console's (another site, the login page) is not kept.
      for (const bad of ['//evil.example/admin', 'https://evil.example/admin', '/login', '/', '/administrator']) {
        start('va_2', bad)
        expect(viewAsReturn()).toBe('/admin')
        forgetViewAs()
      }
    })

    it('the /as/ redirect inside the app keeps the query with ?back=', async () => {
      const to: string[] = []
      m = await mount(<ToViewAs go={(a) => void to.push(a)} />, {
        fixtures: true,
        entries: ['/as/va_1?back=%2Fadmin%2Fuser%2Fu1'],
      })
      await settle(() => to.length > 0, 'redirect')
      expect(to).toEqual(['/as/va_1?back=%2Fadmin%2Fuser%2Fu1'])
    })

    it('the banner leaves to the stored address, once the view is forgotten', async () => {
      const { amy, view } = await scene()
      start(view.id, `/admin/t/northwind/user/${amy.id}`)
      await m!.unmount()
      const to: string[] = []
      m = await mount(
        <ViewAsBanner
          view={{ ...view, viewer: { name: 'admin' }, hidden: 0 }}
          user={amy.id}
          name="amy"
          leave={(b) => void to.push(b)}
        />,
        { fixtures: true },
      )
      await click(document.querySelector<HTMLButtonElement>(`button[aria-label="${t.viewAs.exitLabel}"]`)!)
      await settle(() => to.length > 0, 'left')
      expect(to).toEqual([`/admin/t/northwind/user/${amy.id}`])
      expect(viewAsId()).toBeNull()
    })

    it('the sidebar button leaves to the same address', async () => {
      const { amy, view } = await scene()
      start(view.id, `/o/contoso/admin/user/${amy.id}`)
      await m!.unmount()
      const to: string[] = []
      m = await mount(<ExitViewButton user={amy.id} leave={(b) => void to.push(b)} />, { fixtures: true })
      await click(Array.from(document.querySelectorAll('button')).find((b) => b.textContent === t.viewAs.exitView)!)
      await settle(() => to.length > 0, 'left')
      expect(to).toEqual([`/o/contoso/admin/user/${amy.id}`])
    })

    it('without a stored address both leave to /admin', async () => {
      const { amy, view } = await scene()
      start(view.id)
      await m!.unmount()
      const to: string[] = []
      await exitViewAs(amy.id, (b) => void to.push(b))
      expect(to).toEqual(['/admin'])
    })

    const win = (opener: unknown) => {
      const w = {
        opener,
        closed: false,
        close: vi.fn(() => void (w.closed = true)),
        location: { origin: 'http://pb.test', replace: vi.fn() },
      }
      return w as unknown as Window & {
        close: ReturnType<typeof vi.fn>
        location: { replace: ReturnType<typeof vi.fn> }
      }
    }

    it('with the console tab still open: it is taken to the page and focused, and this tab closes', () => {
      const opener = { closed: false, focus: vi.fn(), location: { origin: 'http://pb.test', assign: vi.fn() } }
      const w = win(opener)
      leaveView('/admin/user/u1', w)
      expect(opener.location.assign).toHaveBeenCalledWith('/admin/user/u1')
      expect(opener.focus).toHaveBeenCalled()
      expect(w.close).toHaveBeenCalled()
      expect(w.location.replace).not.toHaveBeenCalled()
    })

    it('with no console tab (or one of another origin) this tab goes to the page', () => {
      for (const opener of [null, { closed: true, location: { origin: 'http://pb.test' } }]) {
        const w = win(opener)
        w.close.mockImplementation(() => {})
        leaveView('/admin/user/u1', w)
        expect(w.location.replace).toHaveBeenCalledWith('/admin/user/u1')
      }
      const other = {
        closed: false,
        focus: vi.fn(),
        get location(): never {
          throw new DOMException('blocked', 'SecurityError')
        },
      }
      const w = win(other)
      w.close.mockImplementation(() => {})
      leaveView('/admin/user/u1', w)
      expect(w.location.replace).toHaveBeenCalledWith('/admin/user/u1')
    })
  })
})
