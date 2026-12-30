// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tpa } from '@/i18n/pushAdmin'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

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
const text = () => document.body.textContent ?? ''
const named = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input, textarea')].find(
    (i) => document.querySelector(`label[for="${i.id}"]`)?.textContent?.trim() === label,
  )!
const services = () => m!.fx.data.push.services
const SECRET = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'
const open = async () => {
  m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/admin/push/push'] })
  await settle(() => named(tpa.addFor(tpa.apple)) !== null, 'the page')
}

describe('the administration of push', () => {
  it('has no field on the page; a key is typed in a dialog and never shown again', async () => {
    await open()
    const section = named(tpa.addFor(tpa.apple))!.closest('section')!
    expect(section.querySelectorAll('input, textarea')).toHaveLength(0)
    expect(text()).not.toContain(tpa.missed)
    await click(named(tpa.addFor(tpa.apple)))
    await settle(() => !!field(tpa.key), 'the dialog')
    await type(field(tpa.key), SECRET)
    await type(field(tpa.keyId), 'ABCDE12345')
    await type(field(tpa.teamId), 'TEAM123456')
    expect(field(tpa.topic).value).toBe('app.petalbook.ios')
    await click(button(tpa.save))
    await settle(() => named(tpa.replaceFor(tpa.apple)) !== null, 'saved')
    expect(services().apns).toMatchObject({ keyId: 'ABCDE12345', teamId: 'TEAM123456' })
    expect(text()).toContain('ABCDE12345')
    expect(text()).not.toContain('PRIVATE KEY')
    // Nothing keeps what was sent.
    const sent = () =>
      JSON.stringify(
        m!.qc
          .getMutationCache()
          .getAll()
          .map((x) => x.state.variables ?? null),
      )
    await settle(() => !sent().includes('PRIVATE KEY'), 'forgotten')
    // Replacing: the key may stay empty, and nothing of it is there.
    await click(named(tpa.replaceFor(tpa.apple)))
    await settle(() => !!field(tpa.key), 'the dialog')
    expect(field(tpa.key).value).toBe('')
    expect(button(tpa.save)!.disabled).toBe(false)
  })

  it('takes a Google account file, says a refusal in words, and removes it', async () => {
    await open()
    await click(named(tpa.addFor(tpa.google)))
    await settle(() => !!field(tpa.account), 'the dialog')
    await type(field(tpa.account), 'nonsense')
    await click(button(tpa.save))
    await settle(() => text().includes(tpa.invalid), 'the refusal')
    await type(
      field(tpa.account),
      JSON.stringify({ type: 'service_account', project_id: 'petalbook', client_email: 'a@b.test', private_key: 'k' }),
    )
    await click(button(tpa.save))
    await settle(() => named(tpa.removeFor(tpa.google)) !== null, 'saved')
    await click(named(tpa.removeFor(tpa.google)))
    const asked = () =>
      [...document.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent === tpa.remove)
    await settle(() => !!asked(), 'the question')
    await click(asked() as HTMLElement)
    await settle(() => services().fcm === null, 'removed')
  })

  it('sends a test and says what became of it, and names what announcements missed only above zero', async () => {
    await open()
    await click(button(tpa.sendTest))
    await settle(() => text().includes(tpa.noDevices), 'no device')
    m!.fx.data.push.targets.push({
      user: m!.fx.data.auth.signedIn!,
      kind: 'webpush',
      device: '',
      address: 'x',
      key: '',
      auth: '',
    })
    await click(button(tpa.sendTest))
    await settle(() => text().includes(tpa.sent), 'sent')
  })

  it('shows the missed addresses', async () => {
    await open()
    m!.fx.reply('GET', '/api/admin/push', { ...(await (await fetch('/api/admin/push')).json()), missed: 3 })
    await m!.qc.invalidateQueries({ queryKey: ['admin', 'push'] })
    await settle(() => text().includes(tpa.missedCount(3)), 'the row')
  })
})
