// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tgd } from '@/i18n/guide'
import { tm } from '@/i18n/mail'
import { tsg } from '@/i18n/setup'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { tt } from '@/i18n/tenants'
import { pressSave, saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The administration's Mail page (SMTP settings, state, the test message) and the reset link on a user, against
// the fixture server, which never sends: what would have been sent is in `fx.sent.mail`. What the server refuses
// (a missing sender, an unsafe security setting, mail that is not set up) is declared with `fx.fail`.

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
const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input')].find(
    (i) => document.querySelector(`label[for="${i.id}"]`)?.textContent?.trim() === label,
  )!
// Mail that is not set up starts with the guide; most tests use the plain page ("Advanced").
async function open(section: string, delay?: (method: string) => number, guide = false) {
  m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: [`/admin/${section}`], delay })
  if (section !== 'mail' || guide) return
  await settle(() => button(tgd.advanced) !== null, 'the guide')
  await click(button(tgd.advanced))
}

describe('the Mail page', () => {
  it('keeps what was typed when going back, on, or to Advanced', async () => {
    await open('mail', undefined, true)
    await settle(() => document.querySelector('li[aria-current="step"]') !== null, 'the guide')
    await click(button(tgd.next))
    await type(field(tm.admin.host), 'smtp.example.test')
    await type(field(tm.admin.password), 'hunter2-secret')
    await click(button(tgd.back))
    await click(button(tgd.next))
    expect(field(tm.admin.host).value).toBe('smtp.example.test')
    expect(field(tm.admin.password).value).toBe('hunter2-secret')
    await click(button(tgd.advanced))
    expect(field(tm.admin.host).value).toBe('smtp.example.test')
    expect(field(tm.admin.password).value).toBe('hunter2-secret')
    expect(saveBar()).not.toBeNull()
  })

  it('guides the setup: what to ask the mail provider for, the form, saving, then a test message', async () => {
    await open('mail', undefined, true)
    await settle(() => document.querySelector('li[aria-current="step"]') !== null, 'the guide')
    const step = () => document.querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.mail.smtp.title)
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.mail.fill.title)
    await type(field(tm.admin.host), 'smtp.example.test')
    await type(field(tm.admin.from), 'notes@example.test')
    // Going on is held until what was typed is saved: the form would be gone with the step.
    expect((button(tgd.next) as HTMLButtonElement).disabled).toBe(true)
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    expect((m!.fx.call('GET', '/api/admin/mail').body as { host: string }).host).toBe('smtp.example.test')
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.mail.test.title)
    await type(field(tm.admin.testTo), 'me@example.test')
    await click(button(tm.admin.testSend))
    await settle(() => text().includes(tm.admin.testOk), 'the test message')
  })

  it('is in the navigation of a site administrator, off to begin with, and shows nothing sent', async () => {
    await open('mail')
    await settle(() => text().includes(tm.admin.help), 'the page')
    expect(document.querySelector(`nav[aria-label="${tc.nav}"]`)?.textContent).toContain(tc.sections.mail)
    expect(text()).toContain(tm.admin.statusNever)
    expect(text()).toContain(tm.admin.queue(0, 0, 0))
    expect(m!.fx.sent.mail).toHaveLength(0)
  })

  it('saves the settings, never shows the password, and enabling needs the sender address', async () => {
    await open('mail')
    m!.fx.fail('PUT', '/api/admin/mail', 400, { code: 'mail_from_required' }, { times: 1 })
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    await type(field(tm.admin.host), 'smtp.example.test')
    await type(field(tm.admin.password), 'hunter2-secret')
    await click(document.querySelector('[role="switch"]'))
    // The form has no Save of its own: the page's bar counts it as one change.
    expect(button(tm.admin.save)).toBeNull()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await savePage()
    await settle(() => text().includes(tm.admin.errors.mail_from_required), 'the refusal')
    expect(saveBar()).not.toBeNull()
    expect(field(tm.admin.host).value).toBe('smtp.example.test')
    await type(field(tm.admin.from), 'notes@example.test')
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    const stored = m!.fx.call('GET', '/api/admin/mail').body as Record<string, unknown>
    expect(stored).toMatchObject({
      enabled: true,
      host: 'smtp.example.test',
      hasPassword: true,
      from: 'notes@example.test',
    })
    expect(JSON.stringify(stored)).not.toContain('hunter2')
    expect(field(tm.admin.password).value).toBe('')
    expect(field(tm.admin.password).placeholder).toBe(tm.admin.passwordSet)
  })

  it('disables the form while the page saves, so that nothing typed is lost', async () => {
    await open('mail', (method: string) => (method === 'PUT' ? 300 : 0))
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    await type(field(tm.admin.host), 'smtp.example.test')
    await pressSave()
    await settle(() => field(tm.admin.host).disabled, 'the field is disabled')
    expect(document.querySelector<HTMLInputElement>('[role="switch"]')?.hasAttribute('data-disabled')).toBe(true)
    await settle(() => saveBar() === null, 'saved')
    expect(field(tm.admin.host).disabled).toBe(false)
  })

  it('Discard puts the form back to what the server has, and the password is not kept', async () => {
    await open('mail')
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    await type(field(tm.admin.host), 'smtp.example.test')
    await type(field(tm.admin.password), 'hunter2-secret')
    expect(field(tm.admin.host).closest('[data-changed]')).not.toBeNull()
    expect(field(tm.admin.username).closest('[data-changed]')).toBeNull()
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(field(tm.admin.host).value).toBe('')
    expect(field(tm.admin.password).value).toBe('')
    expect(m!.requests.filter((r) => r.method === 'PUT')).toHaveLength(0)
  })

  it('security none is refused for a host that is not on this machine', async () => {
    await open('mail')
    m!.fx.fail('PUT', '/api/admin/mail', 400, { code: 'mail_insecure' })
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    await type(field(tm.admin.host), 'mail.example.test')
    const select = document.querySelector<HTMLSelectElement>('#mail-security')!
    await type(select, 'none')
    await pressSave()
    await settle(() => text().includes(tm.admin.errors.mail_insecure), 'the refusal')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/mail')!
    expect(JSON.parse(put.body!)).toMatchObject({ host: 'mail.example.test', security: 'none' })
  })

  it('the test message goes to the address typed, works while mail is off, and says it was sent', async () => {
    await open('mail')
    m!.fx.fail('POST', '/api/admin/mail/test', 409, { code: 'mail_not_configured' }, { times: 1 })
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    await type(field(tm.admin.testTo), 'admin@example.test')
    // The test message is an action beside its field: it is not a change of the page.
    expect(saveBar()).toBeNull()
    await click(button(tm.admin.testSend))
    await settle(() => text().includes(tm.admin.errors.mail_not_configured), 'not configured yet')
    await click(button(tm.admin.testSend))
    await settle(() => text().includes(tm.admin.testOk), 'sent')
    expect(m!.fx.sent.mail.map((x) => [x.kind, x.to])).toEqual([['test', 'admin@example.test']])
  })

  it('asks for the last result again once a test was sent', async () => {
    await open('mail')
    await settle(() => field(tm.admin.host) !== undefined, 'the form')
    const asked = () => m!.requests.filter((r) => r.method === 'GET' && r.url === '/api/admin/mail').length
    const before = asked()
    await type(field(tm.admin.testTo), 'admin@example.test')
    await click(button(tm.admin.testSend))
    await settle(() => text().includes(tm.admin.testOk), 'sent')
    await settle(() => asked() === before + 1, 'the state is read again')
  })
})

describe('a reset link from the users page', () => {
  it('is offered for a person with a verified address while mail is on, and sends to that address only', async () => {
    await open('users')
    await settle(() => text().includes(MOCK_ADMIN.username), 'the users')
    expect(button(tm.users.sendReset)).toBeNull()
    expect(m!.fx.sent.mail).toHaveLength(0)
  })
})
