// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { keys } from '@/api/hooks'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import type { SecurityNotice, SecuritySettings } from '@/api/types'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import { ReverifyHost } from '@/components/auth/ReverifyDialog'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tr } from '@/i18n/reverify'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { addPerson, setSite } from '@/testing/adminScene'
import { byText, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openLine, pressSave, revealSetting, saveBar, savePage, customValue } from '@/testing/settingsPage'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const routes = (
  <SidebarProvider>
    <ReverifyHost />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const row = (key: string) => q(`[data-setting-id="site:${key}"]`)!
const isOpen = (key: string) => row(key).hasAttribute('data-open')
const text = () => document.body.textContent ?? ''
const SETTING = '/api/admin/settings/'
const writes = () =>
  m!.requests
    .filter((r) => r.method === 'PUT' && r.url.startsWith(SETTING))
    .map((r) => [r.url.slice(SETTING.length), JSON.parse(r.body!).value])

interface Scene {
  values?: Record<string, unknown>
  passkeysAvailable?: boolean
  notices?: SecurityNotice[]
  data?: (d: FixtureData) => void
  setup?: (fx: FixtureServer) => void
}
async function open(o: Scene = {}) {
  m = await mount(routes, {
    entries: (fx) => {
      o.setup?.(fx)
      return ['/admin/security/settings']
    },
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        for (const [k, v] of Object.entries(o.values ?? {})) setSite(d, k, v)
        if (o.passkeysAvailable === false) d.admin.security.passkeysAvailable = false
        if (o.notices) d.admin.security.notices = o.notices
        o.data?.(d)
      },
    },
  })
  await settle(() => q('[data-setting-id="site:signin.mode"]') !== null, 'the settings', 750)
}
const openOne = async (key: string) => {
  await revealSetting(key)
  await openLine(`site:${key}`)
  await customValue(row(key))
}
const radio = (key: string, i: number) => row(key).querySelectorAll<HTMLInputElement>('input[type="radio"]')[i]!
const field = (key: string) => row(key).querySelector<HTMLInputElement>('input')!
const toggle = (key: string) => row(key).querySelector<HTMLElement>('[data-slot="switch"]')!

describe('the sign-in lines', () => {
  it('say what they hold without being opened, with their units', async () => {
    await open({ values: { 'signin.mode': 'sso_first', 'signin.perMinute': 7 } })
    expect(row('signin.mode').textContent).toContain(tsec.login.modes.sso_first.name)
    await revealSetting('signin.perMinute')
    expect(row('signin.perMinute').textContent).toContain(tsec.amount.requests('7'))
    expect(row('signin.windowMinutes').textContent).toContain(tt.settings.amounts.minutes(15))
  })

  it('name each mode and say what it does', async () => {
    await open()
    await openOne('signin.mode')
    for (const m of ['dual', 'sso_first', 'sso_redirect', 'local_only'] as const) {
      expect(row('signin.mode').textContent).toContain(tsec.login.modes[m].name)
      expect(row('signin.mode').textContent).toContain(tsec.login.modes[m].help)
    }
    await click(radio('signin.mode', 2))
    await savePage()
    expect(writes()).toEqual([['signin.mode', 'sso_redirect']])
  })

  it('warn that no provider is enabled, and that single sign-on only is then not in effect', async () => {
    await open({ values: { 'signin.mode': 'sso_redirect' } })
    expect(q('[data-slot="no-provider"]')!.textContent).toBe(tsec.login.noProvider(tsec.login.modes.local_only.name))
    expect(q('[data-slot="sso-only-not-in-effect"]')).toBeNull()
    await revealSetting('signin.ssoOnly')
    await click(toggle('signin.ssoOnly'))
    expect(q('[data-slot="sso-only-not-in-effect"]')!.textContent).toBe(tsec.login.ssoOnlyNotInEffect)
  })

  it('say without opening anything that no administrator has a password, and count those who have', async () => {
    await open()
    await openOne('signin.ssoOnly')
    await act(async () => {
      m!.qc.setQueryData<SecuritySettings>(keys.adminSecurity, (s) => s && { ...s, passwordAdmins: 2 })
    })
    await settle(() => q('[data-slot="password-admins"]')?.textContent === tsec.login.passwordAdmins(2), 'the count')
    expect(q('[data-slot="password-admins"]')!.textContent).toBe(tsec.login.passwordAdmins(2))
    await act(async () => {
      m!.qc.setQueryData<SecuritySettings>(keys.adminSecurity, (s) => s && { ...s, passwordAdmins: 0 })
    })
    await settle(() => q('[data-slot="no-password-admin"]') !== null, 'the warning')
    expect(q('[data-slot="no-password-admin"]')!.textContent).toBe(tsec.login.noPasswordAdmins)
  })

  it('put a refusal in words on its line, and open it and its group', async () => {
    await open({
      setup: (fx) => fx.fail('PUT', '/api/admin/settings/signin.ssoOnly', 409, { code: 'local_admin_required' }),
    })
    await revealSetting('signin.ssoOnly')
    await click(toggle('signin.ssoOnly'))
    await click(q('[data-fold="protection"] > button'))
    await pressSave()
    await settle(() => text().includes(tsec.errors.local_admin_required), 'the refusal')
    expect(row('signin.ssoOnly').textContent).toContain(tsec.errors.local_admin_required)
    expect(isOpen('signin.ssoOnly')).toBe(true)
    expect(q('[data-fold="protection"]')!.hasAttribute('data-open')).toBe(true)
  })

  it('say why passkeys cannot be required', async () => {
    await open({
      passkeysAvailable: false,
      setup: (fx) => fx.fail('PUT', '/api/admin/settings/signin.passkeyRoles', 409, { code: 'passkey_unavailable' }),
    })
    expect(text()).toContain(tsec.passkeys.unavailable)
    await openOne('signin.passkeyRoles')
    await type(row('signin.passkeyRoles').querySelector('select')!, 'admins')
    await pressSave()
    await settle(() => text().includes(tsec.errors.passkey_unavailable), 'the refusal')
  })

  it('count the people a passkey is required of', async () => {
    await open({ data: (d) => void addPerson(d, 'carol', { passkeyRequired: true }) })
    await openOne('signin.passkeyRoles')
    expect(q('[data-slot="passkeys-required"]')!.textContent).toBe(tsec.passkeys.required(1, 1))
    const select = row('signin.passkeyRoles').querySelector('select')!
    expect([...select.options].map((o) => o.value)).toEqual(['none', 'admins', 'members', 'everyone'])
  })

  it('keep a stored list of roles that is none of the three as a choice of its own', async () => {
    await open({ values: { 'signin.passkeyRoles': ['viewer'] } })
    await openOne('signin.passkeyRoles')
    const select = row('signin.passkeyRoles').querySelector('select')!
    expect(select.value).toBe('own')
    expect(saveBar()).toBeNull()
    await type(select, 'admins')
    await type(select, 'own')
    expect(saveBar()).toBeNull()
  })

  it('have no length or scope of a lockout while it is off, and write none of what was typed in them', async () => {
    await open()
    await revealSetting('signin.lockout.enabled')
    expect(q('[data-setting-id="site:signin.lockout.minutes"]')).toBeNull()
    await click(toggle('signin.lockout.enabled'))
    await openOne('signin.lockout.minutes')
    await type(field('signin.lockout.minutes'), '99999')
    await click(toggle('signin.lockout.enabled'))
    await settle(() => saveBar() === null, 'no change is left')
    await click(toggle('signin.lockout.enabled'))
    await openOne('signin.lockout.minutes')
    expect(field('signin.lockout.minutes').value).toBe('15')
    await savePage()
    expect(writes()).toEqual([['signin.lockout.enabled', true]])
  })

  it('ask before locking out by username, and keep the warning', async () => {
    await open({ values: { 'signin.lockout.enabled': true } })
    await openOne('signin.lockout.scope')
    await type(row('signin.lockout.scope').querySelector('select')!, 'account')
    expect(q('[data-slot="scope-warning"]')!.textContent).toBe(tsec.lockout.accountWarning)
    await pressSave()
    await settle(() => text().includes(tsec.lockout.confirmTitle), 'the question')
    expect(writes()).toEqual([])
    await click(byText('button', tsec.lockout.confirm))
    await settle(() => writes().length === 1, 'saved')
    expect(writes()).toEqual([['signin.lockout.scope', 'account']])
  })

  it('show the notices the server has', async () => {
    await open({ notices: [{ code: 'secret_unreadable', message: 'x', slug: 'company' }] })
    await settle(() => q('[data-slot="security-notices"]') !== null, 'the notices')
    const notices = q('[data-slot="security-notices"]')!.textContent!
    expect(notices).toContain(tsec.notices.secret_unreadable)
    expect(notices).toContain('company')
  })

  it.each(['verified', 'cancelled'])(
    'ask the person to verify again before a sign-in setting is written: %s',
    async (how) => {
      await open({ data: (d) => void (d.auth.reverify = reverifyData()) })
      await openOne('signin.perMinute')
      await type(field('signin.perMinute'), '7')
      await pressSave()
      const dialog = () => q('[data-testid="reverify-dialog"]')
      await settle(() => dialog() !== null, 'the verification')
      if (how === 'verified') {
        await type(dialog()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'right')
        await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === tr.passwordSubmit))
        // The refused request is made again by itself, and the row is clean.
        await settle(() => saveBar() === null, 'saved')
        expect(writes()).toEqual([
          ['signin.perMinute', 7],
          ['signin.perMinute', 7],
        ])
      } else {
        await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === tr.cancel))
        await settle(() => dialog() === null, 'closed')
        expect(field('signin.perMinute').value).toBe('7')
        expect(saveBar()).not.toBeNull()
        expect(writes()).toHaveLength(1)
      }
    },
  )
})

describe('the roles a passkey is required of', () => {
  it('offers members alone, and writes just that', async () => {
    await open()
    await openOne('signin.passkeyRoles')
    const select = row('signin.passkeyRoles').querySelector('select')!
    expect([...select.options].map((o) => o.textContent)).toContain(tsec.passkeys.roles.members)
    await type(select, 'members')
    await savePage()
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/signin.passkeyRoles'))!
    expect(JSON.parse(put.body!)).toEqual({ value: ['member'] })
  })
})

describe('what a lockout stops', () => {
  it('is said in words on its line', async () => {
    await open()
    await openOne('signin.lockout.enabled')
    expect(document.body.textContent).not.toContain('ip_account')
  })
})
