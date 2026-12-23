// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Route, Routes, useLocation, useNavigate, type Location, type NavigateFunction } from 'react-router'
import { keys, rememberSpace, useActiveSpace } from '@/api/hooks'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { addSpaces, foreignSpace } from '@/api/fixtures/data/scenes'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AppPages } from '@/components/layout/AppPages'
import { tt } from '@/i18n/templates'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import SettingsRoute from './SettingsRoute'
import { settingsPath } from './sections'
import { useOutside } from './useSettings'

// The address the account data gives for exporting a space: `/settings/general?space=<id>#space-export-title`.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

let nav: NavigateFunction
let qc: QueryClient
let at: Location
function Grab() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const location = useLocation()
  useEffect(() => {
    nav = navigate
    qc = client
    at = location
  })
  return null
}

function Behind() {
  const { id } = useActiveSpace()
  return <div data-testid="behind" data-space={id ?? ''} />
}

const routes = [{ path: '*', element: <Behind /> }]
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const behind = () => document.querySelector<HTMLElement>('[data-testid="behind"]')?.dataset.space

async function open(path: string) {
  m = await mount(
    <Routes>
      <Route
        path="*"
        element={
          <>
            <Grab />
            <AppPages routes={routes} dialog={<SettingsRoute />} />
          </>
        }
      />
    </Routes>,
    { entries: [path], signIn: true, fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) } },
  )
}

describe('the settings link of a space', () => {
  it('opens that space on its export section (the address in the account data still names General)', async () => {
    const scrolled: string[] = []
    const real = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id)
    }
    try {
      await open('/settings/general?space=01FMANY002#space-export-title')
      await settle(() => scrolled.includes('space-export-title'), 'the export section to be shown')
      // The dialog is that space's, and so is the page behind it.
      expect(dialog()?.textContent).toContain('Space 02')
      expect(dialog()?.textContent).toContain(t.exporting.spaceTitle)
      expect(behind()).toBe('01FMANY002')
    } finally {
      Element.prototype.scrollIntoView = real
    }
  })

  it("forwards the address of an older zip, naming a space that is not the person's, to Import & export", async () => {
    await open('/settings/general?space=NOSUCHSPACE#space-export-title')
    await settle(
      () => dialog() !== null && (dialog()?.textContent ?? '').includes(t.exporting.spaceTitle),
      'the export section',
    )
    expect(behind()).not.toBe('NOSUCHSPACE')
  })

  it('falls back to General when the space has no Import & export for the person', async () => {
    m = await mount(
      <Routes>
        <Route path="*" element={<AppPages routes={routes} dialog={<SettingsRoute />} />} />
      </Routes>,
      {
        entries: ['/settings/general#space-export-title'],
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            d.spaces[0].info.role = 'viewer'
            d.spaces[0].info.permissions = ['read']
            d.spaces[0].info.canExport = false
          },
        },
      },
    )
    await settle(() => (dialog()?.textContent ?? '').includes(t.settingsUi.sections.general), 'the dialog')
    await settle(
      () =>
        document.querySelector('[data-slot="settings-dialog"] header h2')?.textContent ===
        t.settingsUi.sections.general,
      'General',
    )
  })

  it("is the first space's settings when the link names no space of the person", async () => {
    await open('/settings/import?space=NOSUCHSPACE')
    await settle(
      () => dialog() !== null && (dialog()?.textContent ?? '').includes(t.exporting.spaceTitle),
      'the dialog',
    )
    expect(behind()).not.toBe('NOSUCHSPACE')
    expect(behind()).not.toBe('')
  })
})

describe('settings that are open', () => {
  it('save in their own space when another tab has opened another', async () => {
    // As entering the space does (SpaceGate).
    rememberSpace('01FMANY001')
    await open('/settings/templates')
    const button = (label: string) =>
      [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
    await settle(() => button(tt.settings.newTemplate) !== undefined, 'the section')
    await click(button(tt.settings.newTemplate))
    await settle(() => dialog()!.querySelector('#template-name') !== null, 'the form')
    // Another tab opens a space (hooks.ts rememberSpace).
    localStorage.setItem('pb.space', '01FMANY002')
    await type(dialog()!.querySelector<HTMLInputElement>('#template-name')!, 'weekly')
    await click(button(tt.settings.create))
    await settle(() => m!.requests.some((r) => r.method === 'PUT'), 'the save')
    expect(m!.requests.filter((r) => r.method === 'PUT').map((r) => r.url)).toEqual([
      '/api/spaces/01FMANY001/templates/weekly',
    ])
  })

  it('are of the space this tab was in, though another tab opened one before they were', async () => {
    rememberSpace('01FMANY001')
    localStorage.setItem('pb.space', '01FMANY002')
    await open('/settings/general')
    await settle(() => (dialog()?.textContent ?? '').includes('Space 01'), 'its own')
  })

  it('go to the space a link in them names, as the one to its members does', async () => {
    rememberSpace('01FMANY001')
    await open('/settings/general')
    await settle(() => (dialog()?.textContent ?? '').includes('Space 01'), 'the first')
    await act(async () => void nav(settingsPath('members', '01FMANY002')))
    await settle(() => (dialog()?.textContent ?? '').includes('Space 02'), 'the one chosen')
  })

  // The settings over a page of a space, with the real gate of the space behind them.
  async function overPage(entry: string | { pathname: string; search?: string; state?: unknown }) {
    m = await mount(
      // As in the app: the bar over a page that waits has the button of the sidebar.
      <SidebarProvider>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <Grab />
                <AppPages
                  routes={[{ path: '/s/:space', element: <SpaceGate />, children: [{ path: '*', element: <p /> }] }]}
                  dialog={<SettingsRoute />}
                />
              </>
            }
          />
        </Routes>
      </SidebarProvider>,
      { entries: [entry], signIn: true, fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) } },
    )
  }
  const over = { state: { from: '/s/01FMANY001' } }
  const shows = (name: string) => (dialog()?.textContent ?? '').includes(name)

  it('are of the space a link names, not of the page they are opened over', async () => {
    await overPage('/s/01FMANY001')
    await settle(() => localStorage.getItem('pb.space') === '01FMANY001', 'the space to be entered')
    // As the guide to a repository does for a space that is not the one shown (RepoSteps).
    await act(async () => void nav(settingsPath('general', '01FMANY002'), over))
    await settle(() => shows('Space 0'), 'the settings')
    expect(shows('Space 02')).toBe(true)
  })

  it('stay with the space chosen when the page behind is drawn again with a new list of spaces', async () => {
    await overPage('/s/01FMANY001')
    await settle(() => localStorage.getItem('pb.space') === '01FMANY001', 'the space to be entered')
    await act(async () => void nav(settingsPath('general', '01FMANY002'), over))
    await settle(() => shows('Space 02'), 'the settings of the one chosen')
    // What a change in the settings does: the list is read again, and the gate behind enters its space once more.
    await act(async () => {
      qc.setQueryData<{ spaces: { id: string }[] }>(keys.spaces, (prev) => ({
        ...prev!,
        spaces: prev!.spaces.map((s) => ({ ...s, description: 'new' })),
      }))
    })
    await settle(() => localStorage.getItem('pb.space') === '01FMANY001', 'the gate')
    await act(async () => void nav('/settings/members', { replace: true, ...over }))
    await act(async () => void nav('/settings/general', { replace: true, ...over }))
    await settle(() => shows('Space 0'), 'General')
    expect(shows('Space 02')).toBe(true)
  })

  it('stay with the space a link named when the person moves to another section', async () => {
    await overPage({ pathname: '/settings/general', search: '?space=01FMANY002', ...over })
    await settle(() => shows('Space 02'), 'the one named')
    await act(async () => void nav('/settings/members', { replace: true, ...over }))
    await act(async () => void nav('/settings/general', { replace: true, ...over }))
    await settle(() => shows('Space 0'), 'General')
    expect(shows('Space 02')).toBe(true)
  })

  it('are of the page they are opened over when those of another space were closed before', async () => {
    await overPage('/s/01FMANY001')
    await act(async () => void nav(settingsPath('general', '01FMANY002'), over))
    await settle(() => shows('Space 02'), 'the ones a link names')
    await act(async () => void nav(-1))
    await settle(() => dialog() === null, 'the page')
    await act(async () => void nav('/settings/general', over))
    await settle(() => shows('Space 0'), 'the settings')
    expect(shows('Space 01')).toBe(true)
  })

  it('are of the page they were opened over after a jump in the history', async () => {
    await overPage('/s/01FMANY001')
    await act(async () => void nav('/settings/general', over))
    await settle(() => shows('Space 01'), 'the first')
    await act(async () => void nav('/s/01FMANY002'))
    await act(async () => void nav('/settings/general', { state: { from: '/s/01FMANY002' } }))
    await settle(() => shows('Space 02'), 'the second')
    await act(async () => void nav(-2))
    await settle(() => shows('Space 0') && !shows('Space 02'), 'the first again')
    // Two of the same page, one of them by a link that names a space.
    await act(async () => void nav('/s/01FMANY001'))
    await act(async () => void nav(settingsPath('general', '01FMANY002'), over))
    await settle(() => shows('Space 02'), 'the one named')
    await act(async () => void nav(-2))
    await settle(() => shows('Space 0') && !shows('Space 02'), 'the first once more')
  })

  it('stay with their space in the address of the history once a section was changed', async () => {
    await overPage('/s/01FMANY001')
    await act(async () => void nav(settingsPath('general', '01FMANY002'), over))
    await settle(() => shows('Space 02'), 'the one named')
    await click(
      [...dialog()!.querySelectorAll('nav a')].find((a) => a.getAttribute('href')?.startsWith('/settings/members')),
    )
    await settle(() => at.pathname === '/settings/members', 'the other section')
    // What a reload finds.
    expect(at.state).toEqual({ from: '/s/01FMANY001', space: '01FMANY002' })
  })

  it('are of the space their entry in the history says, after a reload', async () => {
    await overPage({ pathname: '/settings/general', state: { ...over.state, space: '01FMANY002' } })
    await settle(() => shows('Space 0'), 'the settings')
    expect(shows('Space 02')).toBe(true)
  })

  it('are of the other page when they are opened over it from the open ones', async () => {
    await overPage({ pathname: '/settings/general', ...over })
    await settle(() => shows('Space 01'), 'the first')
    await act(async () => void nav('/settings/general', { state: { from: '/s/01FMANY002' } }))
    await settle(() => !shows('Space 01'), 'the other')
    expect(shows('Space 02')).toBe(true)
  })

  it.each(['a page of it', 'a page without a space', 'nothing'])(
    'are of a space only an administrator may open, after a reload too (opened over %s)',
    async (over) => {
      m = await mount(
        <SidebarProvider>
          <Routes>
            <Route
              path="*"
              element={
                <AppPages
                  routes={[
                    { path: '/s/:space', element: <SpaceGate />, children: [{ path: '*', element: <p /> }] },
                    { path: '*', element: <p /> },
                  ]}
                  dialog={<SettingsRoute />}
                />
              }
            />
          </Routes>
        </SidebarProvider>,
        {
          entries: (fx) => {
            const { id } = foreignSpace(fx, 'Someone else').info
            localStorage.setItem('pb.space', over === 'a page of it' ? '01FMANY002' : id)
            const from = { 'a page of it': `/s/${id}`, 'a page without a space': '/me' }[over]
            return [{ pathname: '/settings/general', state: from ? { from } : null }]
          },
          signIn: true,
          fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
          // The space is asked for after the list, and answers later.
          delay: (_me, url) => (url.startsWith('/api/admin/spaces/') ? 60 : 0),
        },
      )
      await settle(() => dialog()?.querySelector('nav a[href^="/settings/general"]') != null, 'the settings')
      await act(async () => void (await new Promise((r) => setTimeout(r, 150))))
      expect(shows('Someone else')).toBe(true)
    },
  )

  it('draw their forms anew when a jump in the history changes their space', async () => {
    await overPage('/s/01FMANY001')
    await act(async () => void nav('/settings/general', over))
    const name = () =>
      [...(dialog()?.querySelectorAll('input') ?? [])].find((i) => i.value.startsWith('Space 0'))?.value
    await settle(() => name() === 'Space 01', 'the first')
    await act(async () => void nav('/s/01FMANY002'))
    await act(async () => void nav('/settings/general', { state: { from: '/s/01FMANY002' } }))
    await settle(() => name() === 'Space 02', 'the second')
    await act(async () => void nav(-2))
    await settle(() => shows('Space 01'), 'the first again')
    expect(name()).toBe('Space 01')
  })

  it("name their space in the address of the space's sections, for a new tab", async () => {
    await overPage({ pathname: '/settings/general', ...over })
    await settle(() => shows('Space 01'), 'the settings')
    // Another tab has opened another space since.
    localStorage.setItem('pb.space', '01FMANY002')
    const hrefs = [...dialog()!.querySelectorAll('nav a')].map((a) => a.getAttribute('href')!)
    expect(hrefs).toContain('/settings/preferences')
    expect(hrefs).toContain('/settings/members?space=01FMANY001')
    expect(hrefs).toContain('/settings/templates?space=01FMANY001')
  })

  it('come back from a sign-in elsewhere to the same space', async () => {
    let outside: ReturnType<typeof useOutside> | undefined
    function Panel() {
      const here = useOutside('connections')
      useEffect(() => void (outside = here))
      return null
    }
    m = await mount(<AppPages routes={routes} dialog={<Panel />} />, {
      entries: [{ pathname: '/settings/connections', search: '?space=01FMANY002', ...over }],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
    })
    await settle(() => outside?.back === '/settings/connections?space=01FMANY002', 'the address to come back to')
    // A sign-in that failed comes back to a plain address: the space used last is this one then.
    localStorage.setItem('pb.space', '01FMANY001')
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    try {
      outside!.leave('https://example.test/')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(assign).toHaveBeenCalledWith('https://example.test/')
    expect(localStorage.getItem('pb.space')).toBe('01FMANY002')
  })

  it('are of the space of the page behind after a reload, not of the one another tab chose', async () => {
    localStorage.setItem('pb.space', '01FMANY002')
    m = await mount(
      // As in the app: the bar over a page that waits has the button of the sidebar.
      <SidebarProvider>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <Grab />
                <AppPages
                  routes={[{ path: '/s/:space', element: <SpaceGate />, children: [{ path: '*', element: <p /> }] }]}
                  dialog={<SettingsRoute />}
                />
              </>
            }
          />
        </Routes>
      </SidebarProvider>,
      {
        // A reload keeps the state of the entry.
        entries: [{ pathname: '/settings/templates', state: { from: '/s/01FMANY001' } }],
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
      },
    )
    const button = (label: string) =>
      [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
    await settle(() => button(tt.settings.newTemplate) !== undefined, 'the section')
    await click(button(tt.settings.newTemplate))
    await settle(() => dialog()!.querySelector('#template-name') !== null, 'the form')
    await type(dialog()!.querySelector<HTMLInputElement>('#template-name')!, 'weekly')
    await click(button(tt.settings.create))
    await settle(() => m!.requests.some((r) => r.method === 'PUT'), 'the save')
    expect(m!.requests.filter((r) => r.method === 'PUT').map((r) => r.url)).toEqual([
      '/api/spaces/01FMANY001/templates/weekly',
    ])

    // And stays so through a move between sections.
    await act(async () => void nav('/settings/general', { replace: true, state: { from: '/s/01FMANY001' } }))
    await settle(() => (dialog()?.textContent ?? '').includes('Space 01'), 'General of its own')
  })
})
