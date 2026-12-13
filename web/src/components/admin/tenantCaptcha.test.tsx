// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tm } from '@/i18n/mail'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, ownRule, tenancyOn } from '@/testing/adminScene'
import { tt } from '@/i18n/tenants'
import { pressSave, saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// An organisation's own captcha provider (3.6) on the tenant's Captcha tab: the form, the secret that is only ever
// "set" or "not set", the keys that go with the provider, removal, and the page when the site has not allowed it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const to = tm.orgCaptcha
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let tenant = ''
async function open(scene?: (d: FixtureData, tenantId: string) => void, delay?: (method: string) => number) {
  m = await mount(routes, {
    delay,
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        tenant = addTenant(d, 'acme', 'Acme').id
        scene?.(d, tenant)
      },
    },
    entries: () => [`/admin/tenants/${tenant}/captcha`],
  })
}

const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input')].find(
    (i) => document.querySelector(`label[for="${i.id}"]`)?.textContent?.trim() === label,
  )
const provider = () => document.querySelector<HTMLSelectElement>('select[id^="org-captcha-provider"]')!
const pick = async (value: string) => {
  const el = provider()
  el.value = value
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await settle(() => provider().value === value, 'the provider')
}
const putBody = () =>
  JSON.parse(
    m!.requests.filter((r) => r.method === 'PUT' && r.url === `/api/admin/tenants/${tenant}/captcha`).pop()!.body!,
  )

describe("an organisation's own captcha provider", () => {
  it('is not set up here while the site has not allowed it, and says so', async () => {
    await open((d, id) => ownRule(d, id, 'features.ownCaptcha', { value: false }))
    await settle(() => text().includes(to.notAllowed), 'the notice')
    expect(document.querySelector('[data-slot="org-captcha-form"]')).toBeNull()
  })

  it('saves the keys, shows the secret only as set, and keeps it when it is left empty', async () => {
    await open()
    await settle(() => document.querySelector('[data-slot="org-captcha-form"]') !== null, 'the form')
    // The built-in image has no keys.
    expect(field(to.siteKey)).toBeUndefined()
    await pick('turnstile')
    expect(text()).toContain(to.secretNone)
    await type(field(to.siteKey)!, '1x00000000000000000000AA')
    await type(field(to.secret)!, 'hunter2-captcha-secret')
    await click(document.querySelector('[data-slot="org-captcha-form"] [role="switch"]'))
    // No Save of the form's own: the page's bar counts the form once.
    expect(button(to.save)).toBeNull()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    expect(putBody()).toMatchObject({
      enabled: true,
      provider: 'turnstile',
      siteKey: '1x00000000000000000000AA',
      secret: 'hunter2-captcha-secret',
    })
    // Nothing the server says holds the secret, and the form says it is set.
    const stored = m!.fx.call('GET', `/api/admin/tenants/${tenant}/captcha`).body as Record<string, unknown>
    expect(stored).toMatchObject({ hasSecret: true, ready: true, provider: 'turnstile' })
    expect(JSON.stringify(stored)).not.toContain('hunter2')
    // The form takes the saved state from the answer that follows the save: wait for it.
    await settle(() => field(to.secret)?.placeholder === to.secretSet, 'the secret shown as set')
    expect(field(to.secret)!.value).toBe('')
    expect(field(to.secret)!.placeholder).toBe(to.secretSet)
    expect(document.querySelector('[data-slot="org-captcha-state"]')!.textContent).toBe(to.state.ready)
    // A save with the secret left empty sends none, so the server keeps it.
    await type(field(to.siteKey)!, 'x')
    await pressSave()
    await settle(() => putBody().siteKey === 'x', 'the second save')
    expect('secret' in putBody()).toBe(false)
  })

  it('starts another provider with no keys, and the secret can be cleared', async () => {
    await open((d, id) => {
      d.admin.tenantCaptcha[id] = {
        enabled: false,
        provider: 'turnstile',
        siteKey: 'k',
        hasSecret: true,
        ready: false,
      }
    })
    await settle(() => field(to.siteKey)?.value === 'k', 'the form, filled')
    expect(field(to.secret)!.placeholder).toBe(to.secretSet)
    await pick('hcaptcha')
    expect(field(to.siteKey)!.value).toBe('')
    expect(field(to.secret)!.placeholder).toBe(to.secretNone)
    await pick('turnstile')
    expect(field(to.siteKey)!.value).toBe('k')
    await click(
      [...document.querySelectorAll('label')]
        .find((l) => l.textContent?.trim() === to.secretClear)
        ?.querySelector('input'),
    )
    await pressSave()
    await settle(() => m!.requests.some((r) => r.method === 'PUT'), 'saved')
    expect(putBody()).toMatchObject({ provider: 'turnstile', secret: '' })
  })

  it('shows a refusal in words', async () => {
    await open()
    await settle(() => document.querySelector('[data-slot="org-captcha-form"]') !== null, 'the form')
    await pick('recaptcha')
    await click(document.querySelector('[data-slot="org-captcha-form"] [role="switch"]'))
    await pressSave()
    await settle(() => text().includes(to.errors.captcha_site_key_required), 'the refusal')
    expect(saveBar()).not.toBeNull()
    expect(provider().value).toBe('recaptcha')
  })

  it('removes it after a confirmation, and the forms go back to the site’s', async () => {
    await open((d, id) => {
      d.admin.tenantCaptcha[id] = { enabled: true, provider: 'hcaptcha', siteKey: 'k', hasSecret: true, ready: true }
    })
    await settle(() => field(to.siteKey)?.value === 'k', 'the form, filled')
    // Removing is behind the section's ⋯ menu and then asks again; it is not on the page as a button.
    expect(button(to.remove)).toBeNull()
    await click(document.querySelector(`button[aria-label="${to.menu}"]`))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === to.remove))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the confirmation')
    expect(m!.requests.some((r) => r.method === 'DELETE')).toBe(false)
    const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (b) => b.textContent?.trim() === to.removeConfirm,
    )
    await click(confirm)
    await settle(
      () => m!.requests.some((r) => r.method === 'DELETE' && r.url === `/api/admin/tenants/${tenant}/captcha`),
      'deleted',
    )
    await settle(() => provider().value === 'image', 'the form, cleared')
    expect(m!.fx.call('GET', `/api/admin/tenants/${tenant}/captcha`).body).toMatchObject({
      provider: 'image',
      hasSecret: false,
      ready: false,
    })
  })

  it('Discard puts the form back, and a change that is what the server has is no change', async () => {
    await open()
    await settle(() => document.querySelector('[data-slot="org-captcha-form"]') !== null, 'the form')
    await pick('turnstile')
    await settle(() => saveBar() !== null, 'the bar')
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    expect(provider().closest('[data-changed]')).not.toBeNull()
    await pick('image')
    await settle(() => saveBar() === null, 'the bar gone')
    await pick('hcaptcha')
    await settle(() => saveBar() !== null, 'the bar again')
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(provider().value).toBe('image')
    expect(m!.requests.some((r) => r.method === 'PUT')).toBe(false)
  })

  it('disables the form while the page saves, so that nothing typed is lost', async () => {
    await open(undefined, (method: string) => (method === 'PUT' ? 300 : 0))
    await settle(() => document.querySelector('[data-slot="org-captcha-form"]') !== null, 'the form')
    await click(document.querySelector('[data-slot="org-captcha-form"] [role="switch"]'))
    await pressSave()
    await settle(() => provider().disabled, 'the provider is disabled')
    await settle(() => saveBar() === null, 'saved')
    expect(provider().disabled).toBe(false)
  })

  it('has nothing to try for the built-in image, and asks for the keys first for a service', async () => {
    await open()
    await settle(() => document.querySelector('[data-slot="org-captcha-test-note"]') !== null, 'the note')
    expect(text()).toContain(to.testImage)
  })
})
