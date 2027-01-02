// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Route, Routes, useLocation, useNavigate, type Location, type NavigateFunction } from 'react-router'
import { api } from '@/api/client'
import { keys, rememberSpace, useActiveSpace } from '@/api/hooks'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { addGroup, addPerson, addSpaces, foreignSpace } from '@/api/fixtures/data/scenes'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AppPages } from '@/components/layout/AppPages'
import { tt } from '@/i18n/templates'
import { tp as tpe } from '@/i18n/people'
import { tbl } from '@/i18n/blocking'
import { tgd } from '@/i18n/guide'
import { tp } from '@/i18n/props'
import { tp as tpub } from '@/i18n/publish'
import { toast } from 'sonner'
import { click, installDomShims, mount, pickRole, settle, type, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import SettingsRoute from './SettingsRoute'
import { settingsPath, type SectionId } from './sections'
import { useOutside } from './useSettings'

// The address the account data gives for exporting a space: `/settings/general?space=<id>#space-export-title`.

beforeAll(() => {
  installDomShims()
  // The preview of a chosen image.
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})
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
// What the page shows (the list beside it has the search field).
const page = () => dialog()!.querySelector<HTMLElement>('[data-slot="settings-page"]:not([data-motion-ghost])')!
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

// The name of the space as its row on General shows it.
const nameShown = () => document.querySelector('[aria-labelledby="space-name-title"]')?.textContent ?? ''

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
      // Showing a part moves only the list inside: a frame that can scroll goes up with it, and its head is gone.
      expect(dialog()!.classList.contains('overflow-clip')).toBe(true)
      expect(dialog()!.classList.contains('overflow-hidden')).toBe(false)
    } finally {
      Element.prototype.scrollIntoView = real
    }
  })

  it("says the space does not exist when the address of an older zip names one that is not the person's", async () => {
    await open('/settings/general?space=NOSUCHSPACE#space-export-title')
    await settle(() => (dialog()?.textContent ?? '').includes(t.editor.spaceMissing), 'the note')
    expect(dialog()!.querySelector('header h2')!.textContent).toBe(t.settingsUi.sections.general)
    expect(dialog()!.textContent).not.toContain(t.exporting.spaceTitle)
    expect(behind()).toBe('NOSUCHSPACE')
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

  it('shows the own exports, and no space, on Import & export at an address that names no space of the person', async () => {
    await open('/settings/import?space=NOSUCHSPACE')
    await settle(() => dialog()?.querySelector('#my-exports-heading') != null, 'My exports')
    expect(dialog()!.textContent).toContain(t.editor.spaceMissing)
    expect(dialog()!.querySelector('#space-export-title')).toBeNull()
    expect(dialog()!.textContent).not.toContain('Space 0')
  })
})

describe('the settings of a space that cannot be opened', () => {
  const content = () => dialog()?.textContent ?? ''
  const links = () => [...dialog()!.querySelectorAll('nav a')].map((a) => a.getAttribute('href')!.split('?')[0])
  const writes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login')

  it.each(['general', 'templates', 'members'])('has no form of %s and writes nothing', async (section) => {
    await open(`/settings/${section}?space=NOSUCHSPACE`)
    await settle(() => content().includes(t.editor.spaceMissing), 'the note')
    expect(page().querySelector('input, textarea, select')).toBeNull()
    expect(content()).not.toContain('Space 0')
    expect(links()).not.toContain(`/settings/${section}`)
    expect(links()).toContain('/settings/profile')
    expect(writes()).toEqual([])
  })

  it('still has the sections that are not about a space', async () => {
    await open('/settings/profile?space=NOSUCHSPACE')
    await settle(() => page().querySelector('input') != null, 'the profile')
    expect(content()).not.toContain(t.editor.spaceMissing)
    await click(dialog()!.querySelector('nav a[href="/settings/preferences"]'))
    await settle(
      () => dialog()!.querySelector('header h2')!.textContent === t.settingsUi.sections.preferences,
      'the preferences',
    )
    expect(content()).not.toContain(t.editor.spaceMissing)
  })

  const retry = () =>
    [...(dialog()?.querySelectorAll('[data-slot="error-state"] button') ?? [])].find(
      (b) => b.textContent === t.list.retry,
    )

  // A failed read is not made again by what is drawn once it is known to have failed, which would go on for ever.
  const asked = async (url: string) => {
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    return m!.requests.filter((r) => r.url === url).length
  }

  it('says a request for the space failed, and reads it again when asked', async () => {
    let id = ''
    m = await mount(<AppPages routes={routes} dialog={<SettingsRoute />} />, {
      entries: (fx) => {
        id = foreignSpace(fx, 'Someone else').info.id
        rememberSpace(id)
        fx.fail('GET', `/api/admin/spaces/${id}`, 500, { code: 'internal', message: 'it broke' }, { times: 1 })
        return [settingsPath('general', id)]
      },
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
    })
    await settle(() => retry() !== undefined, 'the error')
    expect(content()).not.toContain(t.editor.spaceMissing)
    expect(content()).not.toContain('Space 0')
    expect(localStorage.getItem('pb.space')).toBe(id)
    expect(await asked(`/api/admin/spaces/${id}`)).toBe(1)
    await click(retry())
    await settle(() => nameShown().includes('Someone else'), 'the space')
  })

  it('says the list of spaces failed, not that there is no space', async () => {
    rememberSpace('01FMANY002')
    m = await mount(<AppPages routes={routes} dialog={<SettingsRoute />} />, {
      entries: (fx) => {
        fx.fail('GET', '/api/spaces', 500, { code: 'internal', message: 'it broke' }, { times: 1 })
        return ['/settings/general']
      },
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
    })
    await settle(() => retry() !== undefined, 'the error')
    expect(dialog()!.querySelector('header h2')!.textContent).toBe(t.settingsUi.sections.general)
    expect(await asked('/api/spaces')).toBe(1)
    await click(retry())
    await settle(() => nameShown().includes('Space 02'), 'the space')
  })

  // An app asks what was thrown: a fault of the interface is not the server's answer (lib/appReady).
  it.each([
    ['the settings', <AppPages routes={routes} dialog={<SettingsRoute />} />, '/settings/general'],
    [
      'the page of a space',
      <SidebarProvider>
        <Routes>
          <Route path="/s/:space" element={<SpaceGate />} />
        </Routes>
      </SidebarProvider>,
      '/s/01FMANY002',
    ],
  ])('marks a list of spaces that fails by a fault of the interface, in %s', async (_where, app, path) => {
    const asked = vi.spyOn(api, 'spaces').mockRejectedValue(new TypeError('x is undefined'))
    m = await mount(app, { entries: [path], signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the error')
    expect(document.querySelector('[data-slot="error-state"][data-fault]')).not.toBeNull()
    asked.mockRestore()
  })

  it('says so when the space leaves the list while they are open', async () => {
    await open('/settings/general?space=01FMANY002')
    await settle(() => nameShown().includes('Space 02'), 'it')
    // Deleted: an administrator, who could open one they are not a member of, finds nothing either.
    m!.fx.fail('GET', '/api/spaces/01FMANY002', 404, { code: 'not_found' })
    m!.fx.fail('GET', '/api/admin/spaces/01FMANY002', 404, { code: 'not_found' })
    await act(async () => {
      qc.setQueryData<{ spaces: { id: string }[] }>(keys.spaces, (prev) => ({
        spaces: prev!.spaces.filter((s) => s.id !== '01FMANY002'),
      }))
    })
    await settle(() => content().includes(t.editor.spaceMissing), 'the note')
    expect(page().querySelector('input')).toBeNull()
    expect(content()).not.toContain('Space 0')
  })
})

describe('a save that is refused after the person has gone to another space', () => {
  beforeEach(() => void toast.dismiss())
  const q = <T extends Element>(sel: string) => dialog()?.querySelector<T>(sel) ?? null
  const all = <T extends Element>(sel: string) => [...document.querySelectorAll<T>(sel)]
  const button = (label: string, within = '[data-slot="settings-dialog"]') =>
    all<HTMLButtonElement>(`${within} button`).find((b) => b.textContent?.trim() === label)
  const until = async <T,>(find: () => T | null | undefined, what: string) => {
    await settle(() => !!find(), what)
    return find()!
  }
  const toasts = () => all('[data-sonner-toast]').map((e) => e.textContent ?? '')
  const notSaved = () => t.settingsUi.notSaved('Space 01')

  // Every way of saving: what is pressed in the settings of the first space.
  const ways: [string, string, () => Promise<void>, (() => string)?][] = [
    [
      'the name',
      'general',
      async () => {
        await click(await until(() => q('[aria-labelledby="space-name-title"] [data-spot-opens]'), 'the row'))
        const name = await until(() => all<HTMLInputElement>('input').find((i) => i.value === 'Space 01'), 'the name')
        await type(name, 'Renamed')
        await click(name.closest('form')!.querySelector('button[type="submit"]'))
      },
    ],
    ['the automatic cleanup', 'general', async () => click(await until(() => q('#auto-cleanup-on'), 'the switch'))],
    [
      'the publishing settings',
      'publishing',
      async () => {
        // Save is there once something differs.
        await click(await until(() => q('#publishing-site'), 'the switch'))
        await type(await until(() => q<HTMLInputElement>('#publishing-slug'), 'the name'), 'handbook')
        await click(await until(() => button(tpub.panel.save), 'the form'))
      },
    ],
    [
      'a template someone else changed',
      'templates',
      async () => {
        await click(await until(() => q('[data-template="diary"] button'), 'the template'))
        await type(await until(() => q<HTMLInputElement>('#template-title'), 'the form'), 'Mine')
        await click(button(tt.settings.save))
      },
    ],
    [
      "a member's role",
      'members',
      async () => {
        const label = t.fmt.labeled('名 tang', t.members.role)
        await until(() => q(`[data-slot="role-menu"][aria-label^="${label}"]`), 'the role')
        await pickRole(label, t.roles.viewer)
      },
    ],
    [
      'the connection to a repository',
      'sync',
      async () => {
        const field = async (label: string) => {
          const l = await until(() => all<HTMLLabelElement>('label').find((x) => x.textContent === label), label)
          return document.getElementById(l.htmlFor) as HTMLInputElement
        }
        await click(await until(() => button(tm.card.change), 'the way to change it'))
        await click(await until(() => document.querySelector('[data-place="own"]'), 'the places'))
        await click(await until(() => button(tgd.advanced, 'body'), 'the fields at once'))
        const url = await field(t.remote.url)
        await type(url, 'https://example.test/a.git')
        await type(await field(t.remote.tokenField), 'x')
        // Its button is in the foot of the dialog, and belongs to the form all the same.
        await click(
          await until(
            () => [...url.form!.elements].find((e) => (e as HTMLButtonElement).type === 'submit') as HTMLElement,
            'the button',
          ),
        )
      },
    ],
    [
      'adding people',
      'members',
      async () => {
        await click(await until(() => button(tbl.members.invite), 'add'))
        const within = '[data-slot="dialog-content"]'
        const part = <T extends Element>(sel: string) => document.querySelector<T>(`${within} ${sel}`)
        await type(await until(() => part<HTMLInputElement>('#add-people-search'), 'the search'), 'li')
        await click(await until(() => part('input[type="checkbox"]'), 'a result'))
        await click(button(tbl.members.inviteSelected(1), within))
      },
    ],
    [
      'adding a group',
      'members',
      async () => {
        // The groups' button: the members' own one invites, under its own name.
        await click(await until(() => button(tpe.add), 'add'))
        const within = '[data-slot="dialog-content"]'
        const part = <T extends Element>(sel: string) => document.querySelector<T>(`${within} ${sel}`)
        await type(await until(() => part<HTMLInputElement>('input:not([type="checkbox"])'), 'the search'), 'writ')
        await click(await until(() => part('input[type="checkbox"]'), 'a result'))
        await click(button(tpe.addSelected(1), within))
      },
    ],
    [
      'the icon image',
      'general',
      async () => {
        await click(await until(() => q('[aria-labelledby="space-icon-title"] [data-spot-opens]'), 'the row'))
        const input = await until(() => q<HTMLInputElement>('input[type="file"]'), 'the chooser')
        const file = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' })
        Object.defineProperty(input, 'files', { value: [file], configurable: true })
        await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
        await click(await until(() => button(tpe.spaceIcon.useThis), 'the preview'))
      },
    ],
    [
      'deleting a type, which said it in a toast',
      'types',
      async () => {
        await click(await until(() => q('li[data-type="task"] button'), 'the type'))
        await click(await until(() => button(tp.types.delete), 'delete'))
        await click(await until(() => button(tp.types.deleteConfirm, '[role="alertdialog"]'), 'the question'))
      },
      // Its own words, as with the form open (a conflict).
      () => tp.types.deleteChanged,
    ],
  ]

  async function held(section: string) {
    let letGo!: () => void
    const hold = new Promise<void>((r) => (letGo = r))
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
      {
        entries: (fx) => {
          const tang = addPerson(fx.data, 'tang')
          addPerson(fx.data, 'li')
          // Everyone is listed, so a part of a name finds them.
          fx.data.admin.settings.find((s) => s.key === 'people.homeSearch')!.site.value = 'all'
          addGroup(fx.data, 'writers', [])
          fx.data.area.members['01FMANY001'] = [
            { userId: fx.data.auth.users[0].id, role: 'owner' },
            { userId: tang.id, role: 'editor' },
          ]
          fx.data.spaces
            .find((s) => s.info.id === '01FMANY001')!
            .templates.push({ name: 'diary', path: '.petalbook/templates/diary.md', rev: 'r', meta: {}, body: '' })
          fx.call('PUT', '/api/spaces/01FMANY001/types/task', { title: 'Task', fields: [] })
          return [settingsPath(section as SectionId, '01FMANY001')]
        },
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => addSpaces(d, 2) },
        delay: (method, url) => (method !== 'GET' && url !== '/api/login' ? hold : 0),
      },
    )
    return () => act(async () => letGo())
  }
  const refuse = async (press: () => Promise<void>, answer: () => Promise<void>) => {
    await press()
    await settle(() => m!.requests.some((r) => r.method !== 'GET' && r.url !== '/api/login'), 'the write')
    const write = m!.requests.find((r) => r.method !== 'GET' && r.url !== '/api/login')!
    m!.fx.fail(write.method, write.url.split('?')[0], 409, { code: 'conflict', message: 'it was refused' })
    return answer
  }

  it.each(ways)('is told by a toast: %s', async (_name, section, press, words = notSaved) => {
    const answer = await refuse(press, await held(section))
    await act(async () => void nav(settingsPath(section as SectionId, '01FMANY002')))
    await settle(() => (dialog()?.textContent ?? '').includes('Space 02'), 'the other space')
    expect(toasts()).toEqual([])
    await answer()
    await settle(() => toasts().length > 0, 'the toast')
    expect(toasts()[0]).toContain(words())
    expect(toasts()).toHaveLength(1)
  })

  it('is said in the form, and only there, while that is open', async () => {
    const answer = await refuse(ways[0][2], await held('general'))
    await answer()
    await settle(() => (dialog()?.textContent ?? '').includes(t.spaces.failed), 'the refusal')
    expect(toasts()).toEqual([])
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
    const name = () => /Space 0\d/.exec(nameShown())?.[0]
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
