// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { apiErrorText } from '@/i18n/apiErrors'
import { tw } from '@/i18n/welcome'
import { addPage, addSpace, addTenant, asTenantAdmin, ownRule, setSite } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { tt } from '@/i18n/tenants'
import { pressSave, saveBar, openRows } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The administration's Welcome pages (docs/api.md, "Welcome pages"): in the site's console and in an organization's, the
// space that is the template, measured against the caps, locked or not, with a link to look at it.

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
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let tenant = ''
let siteSpace = ''
let orgSpace = ''
let bigSpace = ''

async function open(
  path: 'site' | 'org',
  scene?: (d: FixtureData) => void,
  as?: 'tenantAdmin',
  delay?: (method: string) => number,
) {
  await m?.unmount()
  m = await mount(routes, {
    delay,
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        d.features['features.tenancy'] = true
        const t = addTenant(d, 'acme', 'Acme')
        tenant = t.id
        d.admin.scopeTenants.push(tenant)
        const site = addSpace(d, 'Site welcome')
        addPage(site, 'Start here')
        addPage(site, 'Try a table')
        siteSpace = site.info.id
        const org = addSpace(d, 'Acme welcome', { outside: true })
        org.tenant = tenant
        addPage(org, 'Acme basics')
        orgSpace = org.info.id
        const big = addSpace(d, 'Everything')
        for (let i = 0; i < 201; i++) addPage(big, `Page ${i}`)
        bigSpace = big.info.id
        scene?.(d)
        if (as === 'tenantAdmin') asTenantAdmin(d)
      },
    },
    entries: () => [path === 'site' ? '/admin/settings/welcome' : `/admin/t/${tenant}/settings/welcome`],
  })
  await settle(() => panel() !== null && document.querySelector('[data-slot="welcome-form"]') !== null, 'the page')
  await settle(() => [...pick().options].some((o) => o.value === siteSpace), 'the list of spaces')
}
const panel = () => document.querySelector<HTMLElement>('[data-slot="welcome-panel"]')
const pick = () => document.querySelector<HTMLSelectElement>('[data-slot="welcome-form"] select')!
// The form has no Save of its own: the page's bar saves it.
const ownSave = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tw.save)
const writes = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.includes('/settings/welcome.space'))
const apiErrorsText = apiErrorText('welcome_space_unknown', {})!
const status = () => document.querySelector<HTMLElement>('[data-slot="welcome-status"]')!

describe('the Welcome pages of the site’s console', () => {
  it('is a tab of the settings, with no template set at first', async () => {
    await open('site')
    expect(
      [...document.querySelectorAll('a')].some(
        (a) => a.getAttribute('href') === '/admin/settings/welcome' && a.textContent === tw.tab,
      ),
    ).toBe(true)
    expect(status().textContent).toContain(tw.status.unset)
    expect(document.querySelector('[data-slot="welcome-preview"]')).toBeNull()
    expect(ownSave()).toBeUndefined()
    expect(saveBar()).toBeNull()
  })

  it('picks a space, saves it as the site’s value and shows its size against the caps', async () => {
    await open('site')
    await type(pick(), siteSpace)
    expect(ownSave()).toBeUndefined()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    expect(pick().closest('[data-changed]')).not.toBeNull()
    await pressSave()
    await settle(() => writes().length === 1, 'the write')
    expect(JSON.parse(writes()[0]!.body!)).toEqual({ value: siteSpace, lower: { mode: 'allow' } })
    await settle(() => status().textContent!.includes('Site welcome'), 'the status')
    expect(status().textContent).toContain(tw.status.pages(2, 200))
    expect(status().textContent).toContain(tw.status.size('0 B', '50 MB'))
    expect(document.querySelector('[data-slot="welcome-state"]')!.getAttribute('data-state')).toBe('ok')
    // The preview opens the template space.
    expect(document.querySelector<HTMLAnchorElement>('[data-slot="welcome-preview"]')!.getAttribute('href')).toBe(
      `/s/${siteSpace}/`,
    )
  })

  it('disables the picker while the page saves, so that nothing is lost', async () => {
    await open('site', undefined, undefined, (method) => (method === 'PUT' ? 300 : 0))
    await type(pick(), siteSpace)
    await pressSave()
    await settle(() => pick().disabled, 'the picker is disabled')
    await settle(() => saveBar() === null, 'saved')
    expect(pick().disabled).toBe(false)
  })

  it('Discard puts the picker and the lock back, and nothing is written', async () => {
    await open('site')
    await type(pick(), siteSpace)
    await click(document.querySelector<HTMLElement>('[role="switch"]'))
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(pick().value).toBe('')
    expect(document.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
    expect(writes()).toHaveLength(0)
  })

  it('locks the template for everyone with the switch, in the same write', async () => {
    await open('site', (d) => setSite(d, 'welcome.space', ''))
    await type(pick(), siteSpace)
    await click(document.querySelector<HTMLElement>('[role="switch"]'))
    await pressSave()
    await settle(() => writes().length === 1, 'the write')
    expect(JSON.parse(writes()[0]!.body!)).toEqual({ value: siteSpace, lower: { mode: 'lock' } })
  })

  it('says a space that is gone is missing, with no preview', async () => {
    await open('site', (d) => setSite(d, 'welcome.space', '01GONE0001'))
    expect(document.querySelector('[data-slot="welcome-state"]')!.getAttribute('data-state')).toBe('missing')
    expect(status().textContent).toContain(tw.status.missing)
    expect(document.querySelector('[data-slot="welcome-preview"]')).toBeNull()
  })

  it('shows the server’s refusal of a space over the caps, and keeps what was saved', async () => {
    await open('site')
    await type(pick(), bigSpace)
    await pressSave()
    await settle(
      () => document.querySelector('[data-slot="welcome-form"]')!.textContent!.includes('200'),
      'the refusal',
    )
    expect(document.querySelector('[data-slot="welcome-form"]')!.textContent).toContain('50 MB')
    expect(status().textContent).toContain(tw.status.unset)
  })

  it('offers only spaces of the site’s own scope', async () => {
    await open('site')
    const names = [...pick().options].map((o) => o.textContent)
    expect(names).toContain('Site welcome')
    expect(names).not.toContain('Acme welcome')
    expect(names.some((n) => n?.includes('Acme'))).toBe(false)
  })

  it('lists no personal space', async () => {
    await open('site', (d) => addSpace(d, 'Mine alone', { personal: true }))
    const names = [...pick().options].map((o) => o.textContent)
    expect(names).not.toContain('Mine alone')
    expect(names).toContain('Site welcome')
  })
})

describe('the settings by layer', () => {
  it('leave the template to the Welcome pages: its key is no row of the generic list', async () => {
    await m?.unmount()
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true },
      entries: () => ['/admin/settings/people'],
    })
    await settle(() => document.querySelector('[data-slot="setting-row"]') !== null, 'the settings')
    await openRows()
    expect(document.querySelector('[data-slot="setting-row"][data-key="registration.mode"]')).not.toBeNull()
    expect(document.querySelector('[data-key="welcome.space"]')).toBeNull()
  })
})

describe('the Welcome pages of an organization’s console', () => {
  it('follows the site’s template until the organization names its own', async () => {
    await open('org', (d) => setSite(d, 'welcome.space', siteSpace))
    expect(status().textContent).toContain('Site welcome')
    expect(status().textContent).toContain(tw.status.site)
    expect(pick().value).toBe('__follow__')
    await type(pick(), orgSpace)
    await pressSave()
    await settle(() => writes().length === 1, 'the write')
    expect(writes()[0]!.url).toBe(`/api/admin/tenants/${tenant}/settings/welcome.space`)
    expect(writes()[0]!.scope).toBe(`tenant:${tenant}`)
    expect(JSON.parse(writes()[0]!.body!)).toEqual({ value: orgSpace })
    await settle(() => status().textContent!.includes('Acme welcome'), 'the status')
    expect(status().textContent).toContain(tw.status.own)
  })

  it('can choose none, which is not the same as following the site', async () => {
    await open('org', (d) => setSite(d, 'welcome.space', siteSpace))
    await type(pick(), '')
    await pressSave()
    await settle(() => writes().length === 1, 'the write')
    expect(JSON.parse(writes()[0]!.body!)).toEqual({ value: '' })
  })

  it('shows none, not following the site, for an organization that chose none (after a reload too)', async () => {
    await open('org', (d) => {
      setSite(d, 'welcome.space', siteSpace)
      ownRule(d, tenant, 'welcome.space', { value: '' })
    })
    expect(pick().value).toBe('')
    expect(status().textContent).toContain(tw.status.noneOwn)
    expect(status().textContent).not.toContain('Site welcome')
    // Following the site again stores nothing of the organization's own.
    await type(pick(), '__follow__')
    await pressSave()
    await settle(() => writes().length === 1, 'the write')
    expect(JSON.parse(writes()[0]!.body!)).toEqual({ value: null })
    await settle(() => status().textContent!.includes('Site welcome'), 'the site’s template')
    expect(pick().value).toBe('__follow__')
  })

  it('never shows another organization’s space, id or name', async () => {
    let other = ''
    await open('org', (d) => {
      const t = addTenant(d, 'globex', 'Globex')
      const s = addSpace(d, 'Globex secrets', { outside: true })
      s.tenant = t.id
      addPage(s, 'Plans')
      other = s.info.id
      setSite(d, 'welcome.space', other)
    })
    expect(document.querySelector('[data-slot="welcome-state"]')!.getAttribute('data-state')).toBe('not_allowed')
    expect(status().textContent).not.toContain('Globex')
    expect(status().textContent).not.toContain(other)
    expect(document.querySelector('[data-slot="welcome-preview"]')).toBeNull()
    expect(document.querySelector('[data-slot="welcome-size"]')).toBeNull()
  })

  it('shows the server’s refusal of a space that is not the organization’s (the same for one that is not there)', async () => {
    await open('org', undefined, 'tenantAdmin')
    await type(pick(), siteSpace)
    await pressSave()
    await settle(
      () => document.querySelector('[data-slot="welcome-form"]')!.textContent!.includes(apiErrorsText),
      'the refusal',
    )
    expect(writes()).toHaveLength(1)
  })

  it('is read only while the site locks its template', async () => {
    await open('org', (d) => setSite(d, 'welcome.space', siteSpace, { mode: 'lock' }))
    expect(pick().disabled).toBe(true)
    expect(saveBar()).toBeNull()
    expect(document.querySelector('[data-slot="welcome-locked"]')!.textContent).toContain(tw.lock.lockedBySite)
    expect(status().textContent).toContain('Site welcome')
  })

  it('is read only while the site locks the template for this organization', async () => {
    await open('org', (d) =>
      ownRule(d, tenant, 'welcome.space', {
        value: siteSpace,
        siteLocked: true,
        rules: [{ source: 'manual', value: siteSpace, inEffect: true, setBy: 'root', lower: { mode: 'lock' } }],
      }),
    )
    expect(pick().disabled).toBe(true)
    expect(document.querySelector('[data-slot="welcome-locked"]')).not.toBeNull()
  })
})

// A per-language template (docs/api.md, "Per language"): the folders with their pages, the folder each other offered
// language is given, what is ignored, and the built-in pages.
const inFolder = (space: ReturnType<typeof addSpace>, folder: string, title: string) => {
  const id = addPage(space, title)
  space.pages.find((p) => p.id === id)!.folder = folder
}
const folders = () => [...document.querySelectorAll<HTMLElement>('[data-slot="welcome-folder"]')]
const fallbacks = () => [...document.querySelectorAll<HTMLElement>('[data-slot="welcome-fallback"]')]
const builtinButton = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === tw.builtin.button) as HTMLElement | undefined
const builtinWrites = () =>
  m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/admin/welcome/builtin'))
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const dialogButton = (label: string) =>
  [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLElement

describe('the language folders of the template', () => {
  it('lists the folders with their pages, the fallback of each other language, and what is ignored', async () => {
    await open('site', (d) => {
      const s = addSpace(d, 'By language')
      inFolder(s, 'en-US', 'One')
      inFolder(s, 'en-US', 'Two')
      inFolder(s, 'zh-CN', '一')
      addPage(s, 'At the top')
      setSite(d, 'welcome.space', s.info.id)
    })
    await settle(() => folders().length === 2, 'the folders')
    expect(folders().map((f) => [f.dataset.tag, f.textContent])).toEqual([
      ['en-US', tw.languages.folder('English', 2, 200)],
      ['zh-CN', tw.languages.folder('简体中文', 1, 200)],
    ])
    expect(document.querySelector('[data-slot="welcome-outside"]')!.textContent).toBe(tw.languages.outside(1))
    // The caps are told per folder: no total, and the footer says so.
    expect(document.querySelector('[data-slot="welcome-size"]')).toBeNull()
    expect(status().textContent).toContain(tw.status.capsNoteFolders)
    expect(status().textContent).not.toContain(tw.status.capsNote)
  })

  it('says which folder a language without one is given', async () => {
    await open('site', (d) => {
      const s = addSpace(d, 'Only English')
      inFolder(s, 'en-US', 'One')
      setSite(d, 'welcome.space', s.info.id)
    })
    await settle(() => folders().length === 1, 'the folder')
    const zh = fallbacks().find((f) => f.dataset.tag === 'zh-CN')!
    expect(zh.dataset.folder).toBe('en-US')
    expect(zh.textContent).toBe(tw.languages.fallback('简体中文', 'English'))
  })

  it('says which language is given nothing when no folder fits', async () => {
    await open('site', (d) => {
      const s = addSpace(d, 'Only Chinese')
      inFolder(s, 'zh-CN', '一')
      setSite(d, 'welcome.space', s.info.id)
    })
    await settle(() => folders().length === 1, 'the folder')
    // en-US has no folder and nothing after it in its chain has one either.
    const en = fallbacks().find((f) => f.dataset.tag === 'en-US')!
    expect(en.dataset.folder).toBe('')
    expect(en.textContent).toBe(tw.languages.nothing('English'))
  })

  it('a template with no language folder shows none of this, and a folder over the cap makes it too large', async () => {
    await open('site', (d) => setSite(d, 'welcome.space', siteSpace))
    expect(document.querySelector('[data-slot="welcome-languages"]')).toBeNull()
    expect(document.querySelector('[data-slot="welcome-size"]')).not.toBeNull()
    expect(status().textContent).toContain(tw.status.capsNote)
    await open('site', (d) => {
      const s = addSpace(d, 'Too big')
      for (let i = 0; i < 201; i++) inFolder(s, 'en-US', `P${i}`)
      setSite(d, 'welcome.space', s.info.id)
    })
    await settle(() => folders().length === 1, 'the folder')
    expect(document.querySelector('[data-slot="welcome-state"]')!.getAttribute('data-state')).toBe('too_large')
    expect(document.querySelector('[data-slot="welcome-folder-large"]')).not.toBeNull()
  })
})

describe('the built-in welcome pages', () => {
  it('asks first, then makes the space and says so, and the status shows the folders', async () => {
    await open('site')
    await click(builtinButton())
    expect(dialog()!.textContent).toContain(tw.builtin.body)
    expect(dialog()!.textContent).not.toContain(tw.builtin.replaces)
    expect(builtinWrites()).toHaveLength(0)
    await click(dialogButton(tw.builtin.confirm))
    await settle(() => builtinWrites().length === 1 && dialog() === null, 'the call')
    await settle(() => folders().length === 2, 'the status')
    await settle(() => document.body.textContent!.includes(tw.builtin.made('Welcome pages')), 'the toast')
  })

  it('says that a template set now is replaced', async () => {
    await open('site', (d) => setSite(d, 'welcome.space', siteSpace))
    await click(builtinButton())
    expect(dialog()!.textContent).toContain(tw.builtin.replaces)
  })

  it('canceling calls nothing', async () => {
    await open('site')
    await click(builtinButton())
    await click(dialogButton(tw.builtin.cancel))
    await settle(() => dialog() === null, 'the dialog closes')
    expect(builtinWrites()).toHaveLength(0)
  })

  it('the second time says the existing space is used again, with its edits', async () => {
    await open('site')
    for (const word of [tw.builtin.made('Welcome pages'), tw.builtin.reused('Welcome pages')]) {
      await click(builtinButton())
      await click(dialogButton(tw.builtin.confirm))
      await settle(() => dialog() === null, 'the dialog closes')
      await settle(() => document.body.textContent!.includes(word), word)
      // The form starts again from what was set; a dialog opened before that goes with the old one.
      await settle(() => folders().length === 2, 'the status')
    }
    expect(builtinWrites()).toHaveLength(2)
  })

  it('shows a refusal in the dialog and keeps it open', async () => {
    await open('site')
    m!.fx.fail('POST', '/api/admin/welcome/builtin', 409, { code: 'quota_exceeded' }, { times: 1 })
    await click(builtinButton())
    await click(dialogButton(tw.builtin.confirm))
    await settle(() => dialog()!.textContent!.includes(apiErrorText('quota_exceeded', {})!), 'the error')
    expect(dialog()).not.toBeNull()
  })

  it('is not offered in an organization’s console, nor to a person without the key', async () => {
    await open('org')
    expect(builtinButton()).toBeUndefined()
    await open('site', (d) => {
      const me = d.auth.users[0]
      me.permissions = (me.permissions ?? []).filter((k) => k !== 'site.settings.manage')
    })
    expect(builtinButton()).toBeUndefined()
  })
})
