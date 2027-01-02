// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { loadMode } from '@/source/editMode'
import { UserMenu } from '@/components/layout/UserMenu'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { FileOpsProvider } from '@/components/files/FileOps'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import { tsg } from '@/i18n/setup'
import { ts as tst } from '@/i18n/storage'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { ts } from '@/i18n/signin'
import {
  openLines,
  pickInLine,
  profileRow,
  featuresAnswered,
  byLabel,
  byText,
  click,
  installDomShims,
  locationState,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { tu } from '@/i18n/usage'
import SettingsRoute from './SettingsRoute'

// The dialog is built only when it is open, and each section is a different
// piece of code: each one is opened here.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-palette')
  document.documentElement.classList.remove('dark')
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/*" element={<SettingsRoute />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)

const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
// What the page shows (the list beside it has the search field).
const page = () => dialog()!.querySelector<HTMLElement>('[data-slot="settings-page"]:not([data-motion-ghost])')!
const spaceFold = () => dialog()?.querySelector<HTMLElement>('[data-slot="space-fold"]') ?? null
const navLinks = () => [...(dialog()?.querySelectorAll('nav a') ?? [])].map((a) => a.textContent)
const heading = () => dialog()?.querySelector('header h2')?.textContent
const panelText = () => dialog()?.textContent ?? ''

describe('the settings dialog, accounts mode, administrator', () => {
  const open = async (path: string) => {
    m = await mount(routes, {
      entries: [path],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        providers: [{ slug: 'company', kind: 'oidc', name: 'Company SSO', icon: 'preset:microsoft' }],
      },
    })
    await settle(() => dialog() !== null && navLinks().length > 0, 'dialog')
    // The space's sections are one entry until it is opened.
    await settle(() => spaceFold() !== null, 'the space')
    if (spaceFold()!.getAttribute('aria-expanded') === 'false') await click(spaceFold())
  }

  it('saves the language chosen in the account too, and the browser keeps it whatever the server says', async () => {
    await open('/settings/preferences')
    // The section's code comes after the dialog.
    await settle(() => !!dialog()!.querySelector('#pref-language'), 'the language')
    await type(dialog()!.querySelector<HTMLSelectElement>('#pref-language')!, 'en-US')
    await settle(() => m!.requests.some((r) => r.method === 'PATCH' && r.url === '/api/account'), 'the account told')
    const patch = m!.requests.find((r) => r.method === 'PATCH' && r.url === '/api/account')!
    expect(JSON.parse(patch.body!)).toEqual({ lang: 'en-US' })
    expect(localStorage.getItem('pb.lang')).toBe('en-US')
  })

  it('lists the sections in groups', async () => {
    await open('/settings/profile')
    // No platform is set up on this server: connected accounts are not offered (see unavailable.test).
    const want = [
      t.settingsUi.sections.profile,
      t.settingsUi.sections.preferences,
      t.settingsUi.sections.notifications,
      t.settingsUi.sections.security,
      t.settingsUi.sections.tokens,
      t.settingsUi.sections.organizations,
      t.settingsUi.sections.general,
      t.settingsUi.sections.types,
      t.settingsUi.sections.templates,
      t.settingsUi.sections.members,
      t.settingsUi.sections.sync,
      t.settingsUi.sections.publishing,
      t.settingsUi.sections.import,
      t.settingsUi.sections.storage,
      t.settingsUi.sections.about,
    ]
    // Entries that depend on what the server offers (tokens…) arrive with their answers: wait for all of them.
    await settle(() => JSON.stringify(navLinks()) === JSON.stringify(want), 'the sections')
    expect(navLinks()).toEqual(want)
    const groups = [...dialog()!.querySelectorAll('nav [role="group"]')].map((g) => g.getAttribute('aria-label'))
    expect(groups).toEqual([t.settingsUi.groups.account, t.settingsUi.groups.space, t.settingsUi.groups.app])
  })

  it('scrolls the current tab into view when it opens, and again when another is chosen', async () => {
    const seen: string[] = []
    const real = Element.prototype.scrollTo
    Element.prototype.scrollTo = function (this: Element) {
      const current = this.closest('nav')?.querySelector('[aria-current="page"]')
      if (current) seen.push(current.textContent)
    } as typeof real
    try {
      await open('/settings/members')
      await settle(() => seen.length > 0, 'the first scroll')
      expect(seen).toEqual([t.settingsUi.sections.members])
      await click([...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.import))
      await settle(() => seen.length === 2, 'the next scroll')
      expect(seen[1]).toBe(t.settingsUi.sections.import)
    } finally {
      Element.prototype.scrollTo = real
    }
  })

  it('profile: the values are read-only, and editing is in dialogs', async () => {
    await open('/settings/profile')
    await settle(() => dialog()?.querySelector('[data-slot="profile-values"]') !== null, 'profile loaded')
    expect(heading()).toBe(t.settingsUi.sections.profile)
    expect(dialog()!.querySelector('input[autocomplete="name"]')).toBeNull()
    expect(dialog()!.querySelector('[data-slot="profile-values"]')!.textContent).toContain('管理员')
    await click(profileRow())
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    expect(document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!.value).toBe(
      '管理员',
    )
    expect(dialog()!.querySelector('input[type="password"]')).toBeNull()
    expect(panelText()).not.toContain(t.settings.identities)
    expect(dialog()!.querySelector('[aria-current="page"]')!.textContent).toBe(t.settingsUi.sections.profile)
  })

  it('security: the password form is not on the page until the button is pressed', async () => {
    await open('/settings/security')
    await settle(() => panelText().includes(ts.methods.addTitle), 'security loaded')
    expect(heading()).toBe(t.settingsUi.sections.security)
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await pickInLine(document.querySelector('[data-method="password"]'), t.settings.changePasswordMenu)
    await settle(() => document.querySelector('[data-slot="dialog-content"]') !== null, 'password dialog')
    const box = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
    expect(box.textContent).toContain(t.settings.newPassword)
    expect(box.textContent).toContain(t.auth.confirmPassword)
    // Who it is, the verification asks for: no field for the password in use.
    expect(box.querySelectorAll('input[type="password"]')).toHaveLength(2)
    expect(box.querySelector('[autocomplete="current-password"]')).toBeNull()
  })

  it('security: the password dialog has its action in the footer, not in the form', async () => {
    await open('/settings/security')
    await settle(() => panelText().includes(ts.methods.addTitle), 'security loaded')
    await pickInLine(document.querySelector('[data-method="password"]'), t.settings.changePasswordMenu)
    await settle(() => document.querySelector('[data-slot="dialog-content"] input[type="password"]') !== null, 'dialog')
    const box = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
    const foot = box.querySelector<HTMLElement>('[data-slot="dialog-footer"]')
    expect(foot).not.toBeNull()
    expect(box.querySelector('[data-slot="dialog-body"] button[type="submit"]')).toBeNull()
    expect(foot!.querySelector('button[type="submit"]')?.textContent).toBe(t.settings.changePassword)
    expect([...foot!.querySelectorAll('button')]).toHaveLength(2)
  })

  it('opened at a section, puts the focus on that section’s entry', async () => {
    await open('/settings/preferences')
    await settle(
      () => document.activeElement?.getAttribute('href') === '/settings/preferences',
      'the focus on the open section',
    )
  })

  it('the navigation has an icon for each entry', async () => {
    await open('/settings/profile')
    // Entries that depend on what the server offers come and go with their answers: wait for all of them.
    await settle(
      () => navLinks().length === 15 && !navLinks().includes(t.settingsUi.sections.connections),
      'the sections',
    )
    const items = [...dialog()!.querySelectorAll('nav a')]
    expect(items).toHaveLength(15)
    for (const a of items) expect(a.querySelector('[data-slot="section-icon"]'), a.textContent ?? '').not.toBeNull()
  })

  it('preferences: appearance, language and the editor', async () => {
    await open('/settings/preferences')
    await settle(() => !!dialog()?.querySelector('[data-palette-option]'), 'preferences')
    expect(heading()).toBe(t.settingsUi.sections.preferences)
    expect(dialog()!.querySelectorAll('[data-palette-option]')).toHaveLength(6)
    expect(dialog()!.querySelector('#pref-language')).not.toBeNull()
    expect(dialog()!.querySelector('[role="switch"]')).not.toBeNull()
    expect(dialog()!.querySelector('#pref-edit-mode')).not.toBeNull()
  })

  it('general: the space name and its inbox folder, both editable for the owner', async () => {
    await open('/settings/general')
    await settle(() => page().querySelectorAll('[data-spot-opens]').length >= 2, 'general')
    await openLines(page())
    const inputs = [...page().querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')]
    expect(inputs.map((i) => i.value)).toEqual(['我的笔记', expect.any(String)])
    expect(inputs.every((i) => !i.readOnly)).toBe(true)
  })

  it('general: over a quota the name is read only and the inbox folder stays editable', async () => {
    m = await mount(routes, {
      entries: ['/settings/general'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => void (d.spaces[0].info.readOnly = { quota: 'bytes', scope: 'person', limit: 10, used: 20 }),
      },
    })
    await settle(() => page().querySelector('[aria-labelledby="inbox-title"] [data-spot-opens]') !== null, 'general')
    await openLines(page())
    // The name is its value and why, with nothing to open.
    const name = page().querySelector('[aria-labelledby="space-name-title"]')!
    expect(name.querySelector('[data-spot-opens]')).toBeNull()
    expect(name.textContent).toContain(tu.readOnly.title('bytes', 'person'))
    const inputs = [...page().querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')]
    expect(inputs.map((i) => i.readOnly)).toEqual([false])
  })

  it('general: renaming the space saves it', async () => {
    await open('/settings/general')
    await settle(
      () => page().querySelector('[aria-labelledby="space-name-title"] [data-spot-opens]') !== null,
      'general',
    )
    await openLines(page().querySelector('[aria-labelledby="space-name-title"]')!)
    const name = page().querySelector<HTMLInputElement>('input')!
    await type(name, '新名字')
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.spaces.save))
    await settle(
      () => m!.requests.some((r) => r.method === 'PATCH' && r.url.startsWith('/api/spaces/')),
      'rename request',
    )
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({ name: '新名字' })
  })

  it('sync: where the space is stored, and its attachments', async () => {
    await open('/settings/sync')
    await settle(() => panelText().includes(tm.card.now.server), 'sync')
    expect(heading()).toBe(t.settingsUi.sections.sync)
    expect(panelText()).toContain(tm.card.title)
    expect(panelText()).toContain(tst.assets.title)
    // The guide is behind the button.
    expect(dialog()!.textContent).not.toContain(tsg.remote.repo.title)
  })

  it('import: the way to the import page', async () => {
    await open('/settings/import')
    await settle(() => panelText().includes(t.import.settingsTitle), 'import')
    await settle(() => dialog()!.querySelector('a[href="/s/default/import"]') !== null, 'the way there')
  })

  it('/settings with no section opens the first one', async () => {
    await open('/settings')
    await settle(() => locationText().startsWith('/settings/profile'), 'redirected')
    expect(locationText()).toBe('/settings/profile')
  })

  it('a link that failed comes back to plain /settings with the reason: it is shown where the linked sign-ins are', async () => {
    await open('/settings?sso_error=idp_error')
    await settle(() => panelText().includes(ts.identities.linkFailed), 'message')
    await settle(() => locationText() === '/settings/security', 'on security, error taken out of the address')
  })

  it('a failed sign-in link lands on security and says why, once', async () => {
    await open('/settings/security?sso_error=idp_error')
    await settle(() => panelText().includes(ts.identities.linkFailed), 'message')
    await settle(() => locationText() === '/settings/security', 'error taken out of the address')
  })

  it('a section that does not exist goes to the first', async () => {
    await open('/settings/bogus')
    await settle(() => locationText() === '/settings/profile', 'redirected')
  })

  it('moving between sections replaces the entry, so one Close leaves settings', async () => {
    m = await mount(routes, {
      entries: ['/s/default/recent', { pathname: '/settings/profile', state: { from: '/s/default/recent' } }],
      index: 1,
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => navLinks().length > 0, 'dialog')
    await click(
      [...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.preferences),
    )
    await settle(() => locationText() === '/settings/preferences', 'navigated')
    // The place to return to travels along.
    expect(locationState()).toEqual({ from: '/s/default/recent' })
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.settingsUi.close))
    await settle(() => document.querySelector('[data-testid="elsewhere"]') !== null, 'closed')
    expect(locationText()).toBe('/s/default/recent')
  })

  describe('the page below Security', () => {
    const names = () => [...dialog()!.querySelectorAll('header h2')].filter((h) => !h.closest('[inert]'))
    const start = async (entries: Parameters<typeof mount>[1]['entries']) => {
      m = await mount(routes, { entries, index: entries!.length - 1, signIn: true, fixtures: { mode: 'accounts' } })
      await settle(() => navLinks().length > 0, 'dialog')
    }
    const from = { from: '/s/default/recent' }
    const opened = async () => {
      await start(['/s/default/recent', { pathname: '/settings/security', state: from }])
      await settle(() => byText('button', ts.methods.addTitle) != null, 'Security')
      await click(byText('button', ts.methods.addTitle))
      await settle(() => locationText() === '/settings/security/add', 'the page')
    }
    const arrow = () => dialog()!.querySelector<HTMLElement>('[data-slot="settings-back"]')

    it('has a name and a way back in the header, once, with Security selected beside it', async () => {
      await opened()
      expect(names().map((h) => h.textContent)).toEqual([ts.methods.addTitle])
      expect(document.activeElement).toBe(names()[0])
      expect(document.title).toContain(ts.methods.addTitle)
      expect(dialog()!.querySelector('nav [aria-current="page"]')!.textContent).toBe(t.settingsUi.sections.security)
      const shown = [...dialog()!.querySelectorAll('h1, h2, h3, h4')].filter((h) => !h.closest('[inert]'))
      expect(shown.filter((h) => h.textContent === ts.methods.addTitle)).toHaveLength(1)
      const scroller = dialog()!.querySelector('[data-slot="settings-scroll"]')!
      scroller.scrollTop = 90
      await click(arrow())
      await settle(() => locationText() === '/settings/security', 'back on Security')
      expect(names().map((h) => h.textContent)).toEqual([t.settingsUi.sections.security])
      expect(dialog()!.querySelector('[data-slot="settings-scroll"]')).toBe(scroller)
      expect(scroller.scrollTop).toBe(90)
      expect(document.activeElement).toBe(byText('button', ts.methods.addTitle))
      // The step was taken back: one Close leaves.
      await click(byText('button', t.settingsUi.close))
      await settle(() => locationText() === '/s/default/recent', 'closed')
    })

    it('Escape and Close leave the settings from it, to where the person was', async () => {
      await opened()
      await press(dialog()!, 'Escape')
      await settle(() => locationText() === '/s/default/recent', 'closed')
    })

    it('another section takes its place, and Close still leads to where the person was', async () => {
      await opened()
      const link = (name: string) => [...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === name)
      await click(link(t.settingsUi.sections.preferences))
      await settle(() => locationText() === '/settings/preferences', 'the section')
      expect(names().map((h) => h.textContent)).toEqual([t.settingsUi.sections.preferences])
      await click(byText('button', t.settingsUi.close))
      await settle(() => locationText() === '/s/default/recent', 'closed')
    })

    it('Security beside it is the way back', async () => {
      await opened()
      await click(dialog()!.querySelector('nav [aria-current="page"]'))
      await settle(() => locationText() === '/settings/security', 'back on Security')
      await click(byText('button', t.settingsUi.close))
      await settle(() => locationText() === '/s/default/recent', 'closed')
    })

    it('opened by a link, back puts Security in its place', async () => {
      await start([{ pathname: '/settings/security/add', state: null }])
      await settle(() => names()[0]?.textContent === ts.methods.addTitle, 'the page')
      await click(arrow())
      await settle(() => locationText() === '/settings/security', 'Security')
      await settle(() => byText('button', ts.methods.addTitle) != null, 'its button')
    })
  })

  it('Escape closes it; a deep link with nowhere to return to closes to the top', async () => {
    await open('/settings/preferences')
    await press(dialog()!, 'Escape')
    await settle(() => document.querySelector('[data-testid="elsewhere"]') !== null, 'closed')
    expect(locationText()).toBe('/')
  })
})

describe('the settings dialog, single-user mode', () => {
  const open = async (path: string) => {
    m = await mount(routes, { entries: [path], fixtures: { mode: 'single' } })
    await settle(() => dialog() !== null && navLinks().length > 0, 'dialog')
  }

  it('shows only what applies', async () => {
    await open('/settings/preferences')
    expect(navLinks()).toEqual([
      t.settingsUi.sections.preferences,
      t.settingsUi.sections.notifications,
      t.settingsUi.sections.general,
      t.settingsUi.sections.types,
      t.settingsUi.sections.templates,
      t.settingsUi.sections.import,
      t.settingsUi.sections.about,
    ])
  })

  it('the page below a section that is not there goes where the section does', async () => {
    await open('/settings/security/add')
    await settle(() => locationText() === '/settings/preferences', 'the preferences')
  })

  it('/settings opens the preferences; the account, sync and users sections are not there', async () => {
    await open('/settings')
    await settle(() => locationText() === '/settings/preferences', 'default')
    for (const gone of ['profile', 'sync', 'users']) {
      await m!.unmount()
      await open(`/settings/${gone}`)
      await settle(() => locationText() === '/settings/preferences', gone)
    }
  })

  it('general: the name and the inbox are shown, not editable', async () => {
    await open('/settings/general')
    await settle(() => panelText().includes(t.inboxSetting.title), 'general')
    for (const row of ['space-name-title', 'inbox-title']) {
      const section = page().querySelector(`[aria-labelledby="${row}"]`)!
      expect(section.querySelector('[data-spot-opens], input')).toBeNull()
    }
    expect(panelText()).toContain(t.general.nameReadOnly)
    expect(panelText()).toContain(t.inboxSetting.readOnly)
  })

  it('general, on this computer: says nothing of a server or of single-user mode', async () => {
    m = await mount(routes, { entries: ['/settings/general'], fixtures: { mode: 'single', local: true } })
    await settle(() => panelText().includes(t.inboxSetting.title), 'general')
    expect(panelText()).not.toMatch(/服务器|单人模式|--inbox/)
    expect(panelText()).toContain(t.local.inboxReadOnly)
  })
})

describe('the preferences', () => {
  const open = async () => {
    m = await mount(routes, { entries: ['/settings/preferences'], fixtures: { mode: 'single' } })
    await settle(() => !!dialog()?.querySelector('[data-palette-option]'), 'preferences')
  }
  const palette = (id: string) => dialog()!.querySelector<HTMLElement>(`[data-palette-option="${id}"]`)!

  it('choosing a palette applies it to the page and remembers it; Default takes it off again', async () => {
    await open()
    expect(palette('default').getAttribute('aria-checked')).toBe('true')
    await click(palette('nord'))
    expect(document.documentElement.getAttribute('data-palette')).toBe('nord')
    expect(localStorage.getItem('pb.palette')).toBe('nord')
    expect(palette('nord').getAttribute('aria-checked')).toBe('true')
    await click(palette('default'))
    expect(document.documentElement.hasAttribute('data-palette')).toBe(false)
    expect(localStorage.getItem('pb.palette')).toBeNull()
  })

  it('light, dark and system', async () => {
    await open()
    const radio = (label: string) =>
      [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent === label)!
    await click(radio(t.theme.dark))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('theme')).toBe('dark')
    await click(radio(t.theme.light))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('the picture upload switch and the default edit mode go to the places the editor reads', async () => {
    await open()
    const toggle = dialog()!.querySelector<HTMLElement>('[role="switch"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await click(toggle)
    expect(localStorage.getItem('pb.upload.original')).toBe('1')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await type(dialog()!.querySelector<HTMLSelectElement>('#pref-edit-mode')!, 'split')
    // The editor's own reader sees what was set here.
    expect(loadMode()).toBe('split')
  })

  it('the language is a select with each language under its own name', async () => {
    await open()
    const options = [...dialog()!.querySelectorAll<HTMLOptionElement>('#pref-language option')].map(
      (o) => o.textContent,
    )
    expect(options).toEqual(['English', '简体中文', '繁體中文'])
  })

  it('survives storage that refuses', async () => {
    await open()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    await click(palette('gruvbox'))
    expect(document.documentElement.getAttribute('data-palette')).toBe('gruvbox')
    vi.restoreAllMocks()
  })
})

describe('where settings are opened from', () => {
  it('the user menu has Settings (no language or theme items) and Administration for an administrator', async () => {
    m = await mount(
      <>
        <UserMenu />
        {routes}
      </>,
      { entries: ['/s/default/recent'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')
    await settle(() => trigger() !== null, 'user menu')
    await featuresAnswered(m!.qc)
    await click(trigger())
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'menu open')
    const items = [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].map((e) =>
      e.textContent?.trim(),
    )
    expect(items).toEqual([t.userMenu.settings, t.userMenu.admin, tmo.rules.title, to.help.label, t.userMenu.signOut])
    await click(byLabelText(t.userMenu.admin))
    await settle(() => locationText() === '/admin', 'administration')
  })

  it('the sidebar footer has a settings button and no language switch', async () => {
    m = await mount(
      <SidebarProvider>
        <QuickCaptureProvider>
          <FileOpsProvider>
            <AppSidebar />
          </FileOpsProvider>
        </QuickCaptureProvider>
        {routes}
      </SidebarProvider>,
      { entries: ['/s/default/recent'], fixtures: { mode: 'single' } },
    )
    await settle(() => byLabel(t.nav.settings) !== null, 'footer')
    expect(byLabel(t.language.label)).toBeNull()
    // The small theme toggle stays.
    expect(byLabel(t.theme.toggle)).not.toBeNull()
    await click(byLabel(t.nav.settings))
    await settle(() => locationText() === '/settings/preferences', 'opened')
    expect(locationState()).toEqual({ from: '/s/default/recent' })
  })
})

function byLabelText(text: string): Element | null {
  return [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === text) ?? null
}

void act
