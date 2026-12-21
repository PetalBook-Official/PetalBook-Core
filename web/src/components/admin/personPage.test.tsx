// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/manage'
import { tp } from '@/i18n/people'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { tu } from '@/i18n/usage'
import { byLabel, click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addPerson } from '@/testing/adminScene'
import { saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// A person's page on the settings template: the details with their edit action in the card's header, the permissions and
// the limits as rows of settings in groups, and one draft with the shared save bar instead of a button for each.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const patches = () => m!.requests.filter((r) => r.method === 'PATCH' && r.url.startsWith('/api/users/'))
const cards = () => [...document.querySelectorAll<HTMLElement>('[data-slot="person-card"]')]
const buttons = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)

async function open(tab = '', scene?: (d: FixtureData) => void, dataRouter = false) {
  let id = ''
  m = await mount(dataRouter ? null : routes, {
    ...(dataRouter
      ? {
          routes: [
            {
              path: '/admin/*',
              element: (
                <SidebarProvider>
                  <AdminGate />
                </SidebarProvider>
              ),
            },
          ],
        }
      : {}),
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        id = addPerson(d, 'amy', { emailVerified: false }).id
        scene?.(d)
      },
    },
    entries: () => [`/admin/user/${id}${tab ? `/${tab}` : ''}`],
  })
  await settle(() => cards().length > 0, 'the cards')
}

describe("a person's profile", () => {
  it('is three groups of the shared frame: the account, the permissions and the limits', async () => {
    await open()
    expect(cards().map((c) => c.querySelector('h3')!.textContent)).toEqual([
      tc.person.profile.account,
      tc.person.profile.permissions,
      tc.person.profile.limits,
    ])
    // Each is a bordered panel of the same frame.
    for (const c of cards()) expect(c.hasAttribute('data-panel')).toBe(true)
  })

  it("has the edit action in the details card's header, once, and no save button of its own", async () => {
    await open()
    const edit = buttons(document.body, tp.profile.editProfile)
    expect(edit).toHaveLength(1)
    expect(edit[0].closest('header')!.parentElement).toBe(cards()[0])
    expect(buttons(document.body, tu.own.save)).toHaveLength(0)
    // The toggles and the role are rows of settings (a name, a line of help, the control).
    for (const label of [tsec.users.emailVerified, tc.person.profile.role]) {
      const row = [...document.querySelectorAll('[data-slot="settings-row"]')].find((r) =>
        r.textContent?.includes(label),
      )
      expect(row, label).toBeDefined()
    }
  })

  it('asks before another tab is opened with a change not saved: declined stays, confirmed goes', async () => {
    // The leave check is the data router's (the app's is one).
    await open('', undefined, true)
    await settle(() => byLabel(tsec.users.emailVerified)?.hasAttribute('disabled') === false, 'usable')
    await click(byLabel(tsec.users.emailVerified))
    expect(saveBar()).not.toBeNull()
    const tab = () =>
      [...document.querySelectorAll<HTMLAnchorElement>(`nav[aria-label="${tc.person.tabsLabel}"] a`)].find(
        (a) => a.textContent?.trim() === tc.person.tabs.security,
      )!
    const here = locationText()
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(tab())
    expect(ask).toHaveBeenCalledWith(tt.settings.leaveUnsaved(1))
    expect(locationText()).toBe(here)
    expect(saveBar()).not.toBeNull()
    ask.mockReturnValue(true)
    await click(tab())
    await settle(() => locationText().endsWith('/security'), 'the security tab')
    await settle(() => saveBar() === null, 'the old tab to go')
    expect(ask).toHaveBeenCalledTimes(2)
    expect(patches()).toHaveLength(0)
    ask.mockRestore()
  })

  it('counts every change in one bar, sends nothing until Save, and then one request for each changed field', async () => {
    await open()
    await settle(() => byLabel(tsec.users.emailVerified)?.hasAttribute('disabled') === false, 'usable')
    await click(byLabel(tsec.users.emailVerified))
    const role = document.querySelector<HTMLSelectElement>('select[id^="role-"]')!
    await type(role, 'viewer')
    const pages = document.querySelector<HTMLInputElement>('#limit-pages')!
    await type(pages, '500')
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(3))
    expect(patches()).toHaveLength(0)
    await savePage()
    await settle(() => patches().length === 3, 'three requests')
    expect(patches().map((r) => JSON.parse(r.body!))).toEqual([
      { emailVerified: true },
      { role: 'viewer' },
      { quota: { pages: 500 } },
    ])
    await settle(() => saveBar() === null, 'saved')
  })

  it('says a limit that is no number under its own field, sends nothing, and keeps the saved value shown after a save', async () => {
    await open()
    await settle(() => document.querySelector('#limit-pages') !== null, 'the limits')
    const field = (f: string) => document.querySelector<HTMLInputElement>(`#limit-${f}`)!
    const rowOf = (f: string) => field(f).closest('[data-slot="settings-row"]')!
    await type(field('pages'), 'many')
    await type(field('spaces'), '7')
    await savePage()
    expect(patches()).toHaveLength(0)
    expect(rowOf('pages').textContent).toContain(tu.own.invalid)
    expect(rowOf('spaces').textContent).not.toContain(tu.own.invalid)
    // Mended, it goes, and what was saved stays in its field.
    await type(field('pages'), '500')
    await savePage()
    await settle(() => patches().length === 1, 'the request')
    expect(patches().map((r) => JSON.parse(r.body!))).toEqual([{ quota: { spaces: 7, pages: 500 } }])
    await settle(() => saveBar() === null, 'saved')
    expect(field('pages').value).toBe('500')
    expect(field('spaces').value).toBe('7')
  })

  it('says a refusal under its row, keeps that change in the bar and saves the others', async () => {
    await open()
    await settle(() => byLabel(tsec.users.emailVerified)?.hasAttribute('disabled') === false, 'usable')
    m!.fx.fail('PATCH', '/api/users/:id', 409, { code: 'conflict', message: 'Cannot do that.' }, { times: 1 })
    await click(byLabel(tsec.users.emailVerified))
    await type(document.querySelector<HTMLSelectElement>('select[id^="role-"]')!, 'viewer')
    await savePage()
    await settle(() => saveBar()?.textContent?.includes(tt.settings.unsaved(1)) === true, 'one left')
    expect(document.body.textContent).toContain('Cannot do that.')
    expect(patches()).toHaveLength(2)
  })
})

describe('exporting a person’s data, from the page’s menu', () => {
  const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())
  const openMenu = async () => {
    await click(document.querySelector(`button[aria-label^="${tc.person.more}"]`))
    await settle(() => menuItems().length > 0, 'the menu')
  }

  it('is in the ⋯ menu, opens the export dialog for this person, and asks for their data', async () => {
    let id = ''
    await open('', (d) => void (id = d.auth.users.find((u) => u.username === 'amy')!.id))
    await openMenu()
    expect(menuItems()).toContain(tc.person.export)
    await click(
      [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === tc.person.export),
    )
    await settle(() => document.querySelector('[data-slot="export-dialog"]') !== null, 'the dialog')
    expect(document.querySelector('[data-slot="export-dialog"]')!.textContent).toContain(tg.exports.dialogHelpPerson)
    await click(buttons(document.querySelector('[data-slot="export-dialog"]')!, tg.exports.start)[0])
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/exports'),
      'the export asked for',
    )
    const post = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/exports')!
    expect(JSON.parse(post.body!)).toEqual({ user: id, history: false })
  })

  it('is offered to those who may export only', async () => {
    await open('', (d) => {
      const me = d.auth.users[0]!
      me.permissions = (me.permissions ?? []).filter((k) => k !== 'tenant.data.export')
    })
    await openMenu()
    expect(menuItems()).not.toContain(tc.person.export)
    expect(menuItems()).toContain(tc.users.copyUsername)
  })
})

describe("a person's other tabs", () => {
  it('use the same frame: every block is a person card with its header', async () => {
    for (const tab of ['security', 'sessions', 'spaces', 'usage']) {
      await open(tab)
      for (const c of cards()) {
        expect(c.hasAttribute('data-panel'), tab).toBe(true)
        expect(c.querySelector(':scope > header h3'), tab).not.toBeNull()
      }
      await m!.unmount()
      m = undefined
    }
  })

  it('has the passkey requirement as a row of the same draft: marked, counted, and sent by Save', async () => {
    await open('security')
    const sw = () => byLabel(tsec.users.passkeyRequiredFor('名 amy'))!
    await settle(() => sw() !== null, 'the switch')
    await click(sw())
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    expect(patches()).toHaveLength(0)
    await savePage()
    await settle(() => patches().length === 1, 'patched')
    expect(JSON.parse(patches()[0].body!)).toEqual({ passkeyRequired: true })
  })
})
