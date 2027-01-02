import { ownLine, revealSetting } from '@/testing/settingsPage'
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tgd } from '@/i18n/guide'
import { tm } from '@/i18n/mail'
import { tsg } from '@/i18n/setup'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, ownRule, setSite, tenancyOn } from '@/testing/adminScene'
import { tt } from '@/i18n/tenants'
import { pressSave, saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// An organization's own mail server (3.6) on the tenant's Mail tab: the form, the password that is only ever "set" or
// "not set", a test message, removal, the page when the site has not allowed it, and mail.useSite with a site's lock.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const to = tm.org
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let tenant = ''
// An own server that is not set up starts with the guide; most tests use the plain form ("Advanced").
async function open(
  scene?: (d: FixtureData, tenantId: string) => void,
  delay?: (method: string, url: string) => number,
  guide = false,
) {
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
    entries: () => [`/admin/tenants/${tenant}/mail`],
  })
  if (guide) return
  await settle(
    () =>
      button(tgd.advanced) !== null ||
      document.querySelector('[data-slot="org-mail-form"], [data-slot="org-mail-off"]') !== null,
    'the page',
  )
  if (button(tgd.advanced)) await click(button(tgd.advanced))
}

const text = () => document.body.textContent ?? ''
const root = () => document.querySelector<HTMLElement>('[data-slot="tenant-mail"]')
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input')].find(
    (i) => document.querySelector(`label[for="${i.id}"]`)?.textContent?.trim() === label,
  )!
const allowed = (d: FixtureData, id: string) => ownRule(d, id, 'mail.ownSender', { value: true })
const sw = (label: string) => document.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)

const use = tt.settings.names['mail.useSite']!
// The line opened with a value of the organization's own, and its switch pressed.
const turn = async () => {
  await ownLine('mail.useSite')
  await click(sw(use))
}

describe("an organization's own mail server", () => {
  it('keeps what was typed when going back, on, or to Advanced', async () => {
    await open(allowed, undefined, true)
    await settle(() => document.querySelector('li[aria-current="step"]') !== null, 'the guide')
    await click(button(tgd.next))
    await type(field(to.host), 'smtp.acme.example')
    await type(field(to.password), 'hunter2-secret')
    await click(button(tgd.back))
    await click(button(tgd.next))
    expect(field(to.host).value).toBe('smtp.acme.example')
    expect(field(to.password).value).toBe('hunter2-secret')
    await click(button(tgd.advanced))
    expect(field(to.host).value).toBe('smtp.acme.example')
    expect(field(to.password).value).toBe('hunter2-secret')
  })

  it('guides the setup: what to ask the mail provider for, the form saved, then a test message', async () => {
    await open(allowed, undefined, true)
    await settle(() => document.querySelector('li[aria-current="step"]') !== null, 'the guide')
    const step = () => document.querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.mail.smtp.title)
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.mail.fill.title)
    expect((button(tgd.next) as HTMLButtonElement).disabled).toBe(true)
    await type(field(to.host), 'smtp.acme.example')
    await type(field(to.from), 'hello@acme.example')
    await savePage()
    await settle(() => (button(tgd.next) as HTMLButtonElement | null)?.disabled === false, 'saved')
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.mail.test.title)
  })

  it('is not set up here while the site has not allowed it, and says so', async () => {
    await open()
    await settle(() => root() !== null && text().includes(to.notAllowed), 'the notice')
    expect(document.querySelector('[data-slot="org-mail-form"]')).toBeNull()
    // Whether it may borrow the site's mail is still the organization's to read.
    expect(document.querySelector('[data-slot="setting-row"][data-key="mail.useSite"]')).not.toBeNull()
  })

  it('saves the settings, shows the password only as set, and sends a test message', async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    expect(text()).toContain(to.passwordNone)
    await type(field(to.host), 'smtp.acme.example')
    await type(field(to.username), 'bot')
    await type(field(to.password), 'hunter2-secret')
    await type(field(to.from), 'hello@acme.example')
    await click(document.querySelector('[data-slot="org-mail-form"] [role="switch"]'))
    // No Save of the form's own; the page's bar counts the form once, and the test message is not part of it.
    expect(button(to.save)).toBeNull()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url === `/api/admin/tenants/${tenant}/mail`)!
    expect(JSON.parse(put.body!)).toMatchObject({
      enabled: true,
      host: 'smtp.acme.example',
      security: 'starttls',
      password: 'hunter2-secret',
      from: 'hello@acme.example',
    })
    // Nothing the server says holds the password, and the form says it is set.
    const stored = m!.fx.call('GET', `/api/admin/tenants/${tenant}/mail`).body as Record<string, unknown>
    expect(stored).toMatchObject({ hasPassword: true, sender: 'tenant' })
    expect(JSON.stringify(stored)).not.toContain('hunter2')
    // The form shows what it reads again after the save: wait for that answer.
    await settle(() => field(to.password).placeholder === to.passwordSet, 'the password shown as set')
    expect(field(to.password).value).toBe('')
    await settle(
      () => document.querySelector('[data-slot="org-mail-sender"]')?.textContent === to.sender.tenant,
      'the sender shown as the organization',
    )

    await type(field(to.testTo), 'me@example.test')
    await click(button(to.testSend))
    await settle(() => text().includes(to.testOk), 'the test result')
    expect(m!.fx.sent.mail).toEqual([{ to: 'me@example.test', kind: 'test' }])
  })

  it('counts the form and the borrowing switch as two changes, and Discard puts both back', async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    await type(field(to.host), 'smtp.acme.example')
    await turn()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(2))
    expect(field(to.host).closest('[data-changed]')).not.toBeNull()
    expect(sw(use)!.closest('[data-changed]')).not.toBeNull()
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(field(to.host).value).toBe('')
    expect(sw(use)!.getAttribute('aria-checked')).toBe('true')
    expect(m!.requests.some((r) => r.method === 'PUT')).toBe(false)
  })

  it("does not stop borrowing the site's mail while the own server of the same save was refused", async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    await type(field(to.host), '127.0.0.1')
    await turn()
    await savePage()
    await settle(() => text().includes(to.errors.mail_host_not_public), 'the refusal')
    // The organization would be left with no sender at all: the switch is not sent, stays changed and says why.
    expect(m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/settings/mail.useSite'))).toBe(false)
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(2))
    expect(text()).toContain(tt.settings.skippedAfter)
    expect(sw(use)!.closest('[data-changed]')).not.toBeNull()
    expect(sw(use)!.getAttribute('aria-checked')).toBe('false')
  })

  it('decides on the switch after the own server even where the switch is drawn first', async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    await type(field(to.host), '127.0.0.1')
    await turn()
    // Draw the switch above the form: the order of the page no longer puts the form first.
    const wrap = document.querySelector<HTMLElement>('[data-slot="tenant-mail"]')!
    const switchPart = [...wrap.children].find((c) => c.contains(sw(use)!))!
    wrap.insertBefore(switchPart, wrap.firstChild)
    await savePage()
    await settle(() => text().includes(to.errors.mail_host_not_public), 'the refusal')
    expect(m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/settings/mail.useSite'))).toBe(false)
    expect(text()).toContain(tt.settings.skippedAfter)
  })

  it('sends the switch for borrowing when the own server went through', async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    await type(field(to.host), 'smtp.acme.example')
    await type(field(to.from), 'hello@acme.example')
    await turn()
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    expect(m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/settings/mail.useSite'))).toBe(true)
  })

  it('lets a switch that the site only allows off be turned on again before saving', async () => {
    await open((d, id) => {
      allowed(d, id)
      ownRule(d, id, 'mail.useSite', {
        value: true,
        rules: [{ source: 'manual', value: true, lower: { mode: 'restrict' }, inEffect: true, setBy: 'root' }],
      })
    })
    await turn()
    await settle(() => sw(use)!.getAttribute('aria-checked') === 'false', 'off')
    expect(sw(use)!.getAttribute('aria-disabled')).not.toBe('true')
    await turn()
    await settle(() => sw(use)!.getAttribute('aria-checked') === 'true', 'on again')
    expect(saveBar()).toBeNull()
  })

  it('disables the form while the page saves, so that nothing typed is lost', async () => {
    await open(allowed, (method) => (method === 'PUT' ? 300 : 0))
    await settle(() => field(to.host) !== undefined, 'the form')
    await type(field(to.host), 'smtp.acme.example')
    await pressSave()
    await settle(() => field(to.host).disabled, 'the field is disabled')
    await settle(() => saveBar() === null, 'saved')
    expect(field(to.host).disabled).toBe(false)
  })

  it('security is starttls or tls only, and a refusal is shown in words', async () => {
    await open(allowed)
    await settle(() => field(to.host) !== undefined, 'the form')
    const options = [...document.querySelectorAll<HTMLOptionElement>('select[id^="org-mail-security"] option')]
    expect(options.map((o) => o.value)).toEqual(['starttls', 'tls'])
    await type(field(to.host), '127.0.0.1')
    await pressSave()
    await settle(() => text().includes(to.errors.mail_host_not_public), 'the refusal')
    expect(saveBar()).not.toBeNull()
    expect(field(to.host).value).toBe('127.0.0.1')
  })

  it('removes it after a confirmation, and its messages go back to the site’s', async () => {
    await open((d, id) => {
      allowed(d, id)
      d.admin.mail.enabled = true
      d.admin.tenantMail[id] = {
        enabled: true,
        host: 'smtp.acme.example',
        port: 587,
        security: 'starttls',
        username: 'bot',
        hasPassword: true,
        from: 'hello@acme.example',
        fromName: '',
        replyTo: '',
        status: { ok: false, checked: null, message: '' },
        sender: 'tenant',
      }
    })
    await settle(() => field(to.host)?.value === 'smtp.acme.example', 'the form, filled')
    expect(field(to.password).placeholder).toBe(to.passwordSet)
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
      () => m!.requests.some((r) => r.method === 'DELETE' && r.url === `/api/admin/tenants/${tenant}/mail`),
      'deleted',
    )
    await settle(() => field(to.host).value === '', 'the form, cleared')
    const stored = m!.fx.call('GET', `/api/admin/tenants/${tenant}/mail`).body as Record<string, unknown>
    expect(stored).toMatchObject({ host: '', hasPassword: false, sender: 'site' })
  })
})

describe('borrowing the site’s mail (mail.useSite)', () => {
  it('is on by default, and the organization turns it off', async () => {
    await open(allowed)
    await ownLine('mail.useSite')
    expect(sw(use)!.getAttribute('aria-checked')).toBe('true')
    await turn()
    // Nothing is sent until the page is saved; the switch is a change like the rows of the Settings page.
    expect(m!.requests.some((r) => r.method === 'PUT')).toBe(false)
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await pressSave()
    await settle(
      () =>
        m!.requests.some((r) => r.method === 'PUT' && r.url === `/api/admin/tenants/${tenant}/settings/mail.useSite`),
      'the write',
    )
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/mail.useSite'))!
    expect(JSON.parse(put.body!)).toEqual({ value: false })
  })

  it('is fixed while the site has locked it, with the site’s note', async () => {
    await open((d, id) => {
      allowed(d, id)
      setSite(d, 'mail.useSite', true)
      ownRule(d, id, 'mail.useSite', {
        value: false,
        siteLocked: true,
        rules: [
          {
            source: 'manual',
            value: false,
            lower: { mode: 'lock', note: 'Use your own.' },
            inEffect: true,
            setBy: 'root',
          },
        ],
      })
    })
    await revealSetting('mail.useSite')
    const row = () => document.querySelector<HTMLElement>('[data-slot="setting-row"][data-key="mail.useSite"]')!
    await click(row().querySelector('[data-slot="open-row"]'))
    // The site's page of the organization: the site's force for it, which only this page changes.
    expect(row().textContent).toContain(tt.settings.siteLockedByYou)
    expect(row().textContent).toContain(tt.settings.off)
    expect(sw(`${use}: ${tt.settings.siteLock}`)!.getAttribute('aria-checked')).toBe('true')
    expect(row().textContent).toContain('Use your own.')
  })
})
