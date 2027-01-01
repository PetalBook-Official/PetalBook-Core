// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { openLine, revealSetting, ruleModes, savePage, customValue } from '@/testing/settingsPage'
import { addTenant, setSite } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The sign-in policy an organization decides inside what the site allows: sessions.*, signin.passkeyRoles,
// captcha.contexts and signin.mode are on the tenant's page, under the site's minimum the same way as the others.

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
const rows = (key: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`),
]
const follow = (row: HTMLElement) => row.querySelector('[role="switch"][aria-label$="' + tt.settings.follow + '"]')

// The organization whose page is shown to the site: the default organization has none of its own (it follows the
// site's), so one is picked.
const ORG = '01TNOURSXX'
async function open(scene?: (d: FixtureData) => unknown, at = `/admin/tenants/${ORG}/settings?group=security`) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        addTenant(d, 'ours', 'Ours')
        scene?.(d)
      },
    },
    entries: () => [at],
  })
  await revealSetting('sessions.maxDays')
  for (const b of document.querySelectorAll('[data-slot="fold"] > button[aria-expanded="false"]')) await click(b)
}
// The site's own lines, for the same keys.
const openSite = (scene?: (d: FixtureData) => unknown) => open(scene, '/admin/security/settings')

describe('the sign-in policy on the tenant page', () => {
  it('has each key a tenant may decide, with the site at its own layer', async () => {
    await open()
    const keys = [
      'signin.mode',
      'signin.passkeyRoles',
      'sessions.idleDays',
      'sessions.maxDays',
      'apps.access',
      'apps.platforms',
      'apps.idleDays',
      'apps.maxDays',
      'captcha.contexts',
    ]
    for (const key of keys) expect(rows(key), key).toHaveLength(1)
    // The server-wide ones stay at the site's alone.
    for (const key of ['signin.lockout.enabled', 'signin.perMinute', 'captcha.provider']) {
      expect(rows(key), key).toHaveLength(0)
    }
    await openSite()
    for (const key of keys) expect(rows(key), key).toHaveLength(1)
    for (const key of ['signin.lockout.enabled', 'signin.perMinute']) expect(rows(key), key).toHaveLength(1)
    // A site-only mode never offers "minimum"; a key with an order does.
    await openLine('site:signin.mode')
    expect(ruleModes(rows('signin.mode')[0])).not.toContain('tighten')
    await openLine('site:sessions.maxDays')
    expect(ruleModes(rows('sessions.maxDays')[0])).toContain('tighten')
    // The captcha service is chosen on a page of its own.
    await m!.unmount()
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/admin/security/captcha'] })
    await openLine('security:provider')
    await settle(() => document.querySelector('#security-captcha-provider') !== null, 'the captcha service')
  })

  it('bounds the lifetimes by the site (a minimum of days, at most)', async () => {
    await open()
    await openLine(`tenant:${ORG}:sessions.maxDays`)
    const [max] = rows('sessions.maxDays')
    expect(max.textContent).toContain(tt.settings.tightenedBy)
    expect(max.textContent).toContain(tt.settings.atMost('90'))
    await click(follow(max))
    await customValue(max)
    await settle(() => max.querySelector('input[type="number"]') !== null, 'the number')
    expect(max.querySelector('input[type="number"]')!.getAttribute('max')).toBe('90')
  })

  it('keeps the roles of the site: they cannot be dropped, more can be added', async () => {
    await open((d) => setSite(d, 'signin.passkeyRoles', ['admin'], { mode: 'tighten' }))
    await openLine(`tenant:${ORG}:signin.passkeyRoles`)
    const [roles] = rows('signin.passkeyRoles')
    await click(follow(roles))
    await settle(() => roles.querySelector('input[type="checkbox"]') !== null, 'the boxes')
    const box = (role: string) =>
      [...roles.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((b) =>
        b.parentElement!.textContent!.includes(tt.settings.choices['signin.passkeyRoles'][role]),
      )!
    expect(box('admin').checked).toBe(true)
    expect(box('admin').disabled).toBe(true)
    expect(box('member').disabled).toBe(false)
  })

  it('says no bound where the site has none', async () => {
    await open()
    await openLine(`tenant:${ORG}:apps.maxDays`)
    const [max] = rows('apps.maxDays')
    expect(max.textContent).toContain(tt.settings.tightenedBy)
    expect(max.querySelector('[data-slot="rule-floor"]')).toBeNull()
  })

  const platform = (row: HTMLElement, name: string) =>
    [...row.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((b) =>
      b.parentElement!.textContent!.includes(tt.settings.choices['apps.platforms'][name]),
    )!

  it('has every platform checked for all of them, and stores a choice of some', async () => {
    await openSite()
    await openLine('site:apps.platforms')
    const box = (name: string) => platform(rows('apps.platforms')[0], name)
    expect(['desktop', 'ios', 'android'].map((p) => box(p).checked)).toEqual([true, true, true])
    await click(box('android'))
    expect(box('android').checked).toBe(false)
    await savePage()
    const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/settings/apps.platforms'))
    await settle(() => puts().length === 1, 'sent')
    expect(JSON.parse(puts()[0].body!).value).toEqual(['desktop', 'ios'])
    await settle(() => !box('android').checked && !box('android').disabled, 'the stored value')
    await click(box('android'))
    expect(box('android').checked).toBe(true)
    await savePage()
    await settle(() => puts().length === 2, 'sent again')
    expect(JSON.parse(puts()[1].body!).value).toEqual(['*'])
  })

  it('lets an organization choose only among the platforms of a stricter site', async () => {
    await open((d) => setSite(d, 'apps.platforms', ['desktop', 'ios'], { mode: 'tighten' }))
    await openLine(`tenant:${ORG}:apps.platforms`)
    const [row] = rows('apps.platforms')
    expect(row.textContent).toContain(tt.settings.choices['apps.platforms'].desktop)
    await click(follow(row))
    await settle(() => !platform(row, 'desktop').disabled, 'the boxes')
    expect(platform(row, 'android').disabled).toBe(true)
    expect(platform(row, 'ios').disabled).toBe(false)
  })

  it("keeps the forms the site asks, and sends only an organization's forms", async () => {
    await open((d) =>
      setSite(
        d,
        'captcha.contexts',
        {
          login: { on: true, when: 'always', failures: 3 },
          invite: { on: false, when: 'after_failures', failures: 3 },
          setup: { on: false, when: 'after_failures', failures: 3 },
          forgot: { on: false, when: 'after_failures', failures: 3 },
          register: { on: false, when: 'after_failures', failures: 3 },
        },
        { mode: 'tighten' },
      ),
    )
    await openLine(`tenant:${ORG}:captcha.contexts`)
    const [captcha] = rows('captcha.contexts')
    await click(follow(captcha))
    await settle(() => captcha.querySelector('[data-slot="captcha-forms"]') !== null, 'the forms')
    const form = (name: string) => captcha.querySelector<HTMLElement>(`[data-form="${name}"]`)!
    // The site asks login always: it cannot be switched off or asked less often.
    expect(form('login').querySelector('[role="switch"]')!.getAttribute('aria-disabled')).toBe('true')
    const when = form('login').querySelector<HTMLSelectElement>('select')!
    expect([...when.options].map((o) => [o.value, o.disabled])).toEqual([
      ['always', false],
      ['after_failures', true],
    ])
    // Only login, forgot and register are an organization's.
    expect([...captcha.querySelectorAll('[data-form]')].map((f) => f.getAttribute('data-form'))).toEqual([
      'login',
      'forgot',
      'register',
    ])
    await click(form('register').querySelector('[role="switch"]'))
    await savePage()
    await settle(() => captcha.textContent!.includes(tt.settings.saved), 'saved')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/captcha.contexts'))!
    const sent = JSON.parse(put.body!).value as Record<string, { on: boolean }>
    expect(Object.keys(sent).sort()).toEqual(['forgot', 'login', 'register'])
    expect(sent.register.on).toBe(true)
    expect(sent.login.on).toBe(true)
  })
})
