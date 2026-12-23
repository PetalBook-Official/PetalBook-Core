// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { ts } from '@/i18n/signin'
import { tu } from '@/i18n/usage'
import InvitePage from './InvitePage'

// The page that accepts an invite starts with what the invite fills in (a new tenant's first administrator).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.location.hash = ''
})

const routes = (
  <Routes>
    <Route path="/invite" element={<InvitePage />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const field = (autocomplete: string) =>
  document.querySelector<HTMLInputElement>(`input[autocomplete="${autocomplete}"]`)!

async function open(fill?: { name: string; email: string }) {
  window.location.hash = '#inv-fill'
  m = await mount(routes, {
    entries: ['/invite'],
    fixtures: { mode: 'accounts', invite: { token: 'inv-fill', role: 'admin', fill } },
  })
  await settle(() => document.querySelector('form input[autocomplete="name"]') !== null, 'the form')
}

describe('an invite that fills in the form', () => {
  it("starts the name with what it says, shows the address that will be the account's, and accepts with the password alone", async () => {
    await open({ name: 'Wu Wei', email: 'wu@acme.example' })
    await settle(() => field('name').value === 'Wu Wei', 'the name')
    expect(field('username')).toBeNull()
    expect(document.querySelector('[data-slot="invite-prefill"]')!.textContent).toContain(tu.invite.prefilled)
    expect(text()).toContain(tu.invite.email('wu@acme.example'))
    const pw = [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')]
    await type(pw[0], 'a-long-password')
    await type(pw[1], 'a-long-password')
    await click(document.querySelector('form button[type="submit"]'))
    // The address is not verified, so the page says what the person signs in with, then goes to the app.
    await settle(() => document.querySelector('[data-slot="account-made"]') !== null, 'the username')
    const made = m!.fx.data.auth.users.at(-1)!.username
    expect(made).toMatch(/^wu-wei-\d{5}$/)
    expect(document.querySelector('[data-slot="account-made"]')!.textContent).toBe(ts.accountMade.body(made))
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === ts.accountMade.go))
    await settle(() => document.querySelector('[data-testid="elsewhere"]') !== null, 'signed in')
    const accept = m!.requests.find((r) => r.url === '/api/invites/accept')!
    expect(JSON.parse(accept.body!)).toMatchObject({ name: 'Wu Wei' })
  })

  it('lets the person change what was filled in, and says nothing when the invite fills in nothing', async () => {
    await open({ name: 'Wu Wei', email: '' })
    await settle(() => field('name').value === 'Wu Wei', 'the name')
    await type(field('name'), 'Wu')
    expect(field('name').value).toBe('Wu')
    expect(text()).not.toContain(tu.invite.email(''))
    await m!.unmount()
    await open()
    expect(field('name').value).toBe('')
    expect(document.querySelector('[data-slot="invite-prefill"]')).toBeNull()
  })
})
