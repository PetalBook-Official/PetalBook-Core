// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/people'
import { tsec } from '@/i18n/security'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { addPerson, setSite } from '@/testing/adminScene'
import { savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The users list and a person's page: passkeys, the email and what a person has.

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
const calls = (method: string, url: string) => m!.requests.filter((r) => r.method === method && r.url.startsWith(url))

// A person with a passkey, made before the page opens (at `where`: the list, or a page of the person).
async function open(
  where: (id: string, d: FixtureData) => string = () => '/admin/users',
  scene?: (d: FixtureData) => void,
  carolExtra: Parameters<typeof addPerson>[2] = {},
) {
  let carol!: ReturnType<typeof addPerson>
  let at = ''
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        carol = addPerson(d, 'carol', carolExtra)
        d.admin.people[carol.id] = {
          sessions: [],
          links: [],
          passkeys: [{ id: 'cred-carol', name: 'Lost phone', created: '2026-11-20T08:00:00Z', synced: false }],
        }
        scene?.(d)
        at = where(carol.id, d)
      },
    },
    entries: () => [at],
  })
  return carol
}
const person = (tab: string) => (id: string) => `/admin/user/${id}${tab ? `/${tab}` : ''}`

describe('users and their sign-in', () => {
  it('shows how many passkeys and single sign-on identities each person has', async () => {
    await open()
    await settle(
      () =>
        [...document.querySelectorAll('[data-slot="user-counts"]')].some(
          (e) => e.textContent === tc.users.signInCounts(1, 0),
        ),
      'the counts',
    )
  })

  it('requiring a passkey is one switch, sent on its own', async () => {
    const carol = await open(person('security'))
    await settle(
      () => document.querySelector(`[aria-label="${tsec.users.passkeyRequiredFor('名 carol')}"]`) !== null,
      'the switch',
    )
    await click(byLabel(tsec.users.passkeyRequiredFor('名 carol')))
    // A change of the page: sent by its Save.
    expect(calls('PATCH', `/api/users/${carol.id}`)).toHaveLength(0)
    await savePage()
    await settle(() => calls('PATCH', `/api/users/${carol.id}`).length === 1, 'patched')
    expect(JSON.parse(calls('PATCH', `/api/users/${carol.id}`)[0].body!)).toEqual({ passkeyRequired: true })
    await settle(
      () => byLabel(tsec.users.passkeyRequiredFor('名 carol'))?.getAttribute('aria-checked') === 'true',
      'on',
    )
  })

  it("a passkey required by the person's role shows as on, cannot be switched off, and says why", async () => {
    const sw = (name: string) => byLabel(tsec.users.passkeyRequiredFor(name))
    await open(
      (_id, d) => `/admin/user/${d.auth.users[0].id}/security`,
      (d) => {
        setSite(d, 'signin.passkeyRoles', ['admin'])
        // The server counts the administrator as required, by their role.
        d.auth.users[0].passkeyRequired = true
      },
    )
    await settle(() => sw(MOCK_ADMIN.name)?.getAttribute('aria-disabled') === 'true', 'the switch, held by the role')
    expect(sw(MOCK_ADMIN.name)!.getAttribute('aria-checked')).toBe('true')
    expect(
      sw(MOCK_ADMIN.name)!.closest('[data-slot="settings-row"]')!.querySelector('[data-slot="passkey-by-role"]')
        ?.textContent,
    ).toBe(tsec.users.passkeyByRole)
  })

  it('a member is not required by the role: their switch works and says nothing of it', async () => {
    await open(person('security'), (d) => setSite(d, 'signin.passkeyRoles', ['admin']))
    await settle(() => byLabel(tsec.users.passkeyRequiredFor('名 carol')) != null, 'the switch')
    const sw = byLabel(tsec.users.passkeyRequiredFor('名 carol'))!
    expect(sw.getAttribute('aria-disabled')).toBeNull()
    expect(sw.closest('[data-slot="settings-row"]')!.querySelector('[data-slot="passkey-by-role"]')).toBeNull()
  })

  it("lists a person's passkeys, and deletes a lost one after asking", async () => {
    const carol = await open(person('security'))
    await settle(() => document.querySelector('[data-slot="person-security"] [data-passkey]') !== null, 'the passkey')
    expect(document.querySelector('[data-slot="person-security"]')!.textContent).toContain('Lost phone')
    await click(byLabel(tsec.users.deletePasskeyFor('Lost phone')))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(
      tsec.users.deletePasskeyHelp('Lost phone', '名 carol'),
    )
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')].find(
        (b) => b.textContent === tsec.users.deletePasskey,
      ),
    )
    await settle(() => document.querySelector('[data-slot="person-security"] [data-passkey]') === null, 'deleted')
    expect(calls('DELETE', `/api/users/${carol.id}/passkeys/`)).toHaveLength(1)
  })

  // The edit dialog of the person's page, opened.
  const openEdit = async () => {
    await settle(() => document.querySelector('[data-slot="person-values"]') !== null, 'the details')
    await click(
      [...document.querySelectorAll<HTMLElement>('[data-slot="person-profile"] button')].find(
        (b) => b.textContent === tp.profile.editProfile,
      ),
    )
    await settle(() => document.querySelector('#edit-person-form') !== null, 'the dialog')
  }
  const form = () => document.querySelector<HTMLFormElement>('#edit-person-form')!
  const emailInput = () => form().querySelector<HTMLInputElement>('input[type="email"]')!
  const nameInput = () => form().querySelector<HTMLInputElement>('input[autocomplete="off"]')!
  const saveEdit = () =>
    click(
      [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
        (b) => b.textContent === tp.profile.save,
      ),
    )
  const patchBodies = (id: string) => calls('PATCH', `/api/users/${id}`).map((r) => JSON.parse(r.body!))

  it('has the address in the edit dialog, with the words on verifying it, and no separate Change button', async () => {
    await open(person(''), undefined, { email: 'carol@example.test', emailVerified: true })
    await settle(() => document.querySelector('[data-slot="person-values"]') !== null, 'the details')
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-slot="person-values"] button')].map((b) => b.textContent),
    ).toEqual([])
    await openEdit()
    expect(emailInput().value).toBe('carol@example.test')
    // The words under the field say that a changed address is verified again, and what that touches.
    expect(form().textContent).toContain(tp.admin.emailNote)
    // The way of verifying is asked only once the address is changed.
    expect(form().querySelector('input[type="radio"]')).toBeNull()
    await type(emailInput(), 'carol@example.org')
    expect(form().querySelectorAll('input[type="radio"]')).toHaveLength(2)
  })

  it('sets the address of a person with none, asks it to verify, and says whether it is verified', async () => {
    // A person with no address yet, whose address is not verified.
    const carol = await open(person(''), undefined, { email: '', emailVerified: false })
    await openEdit()
    await type(emailInput(), 'carol@example.com')
    await saveEdit()
    await settle(() => calls('PATCH', `/api/users/${carol.id}`).length === 1, 'patched')
    // Verify is the default way: the person is sent a link; the old address is told by the server. Nothing else is sent.
    expect(patchBodies(carol.id)).toEqual([{ email: 'carol@example.com', emailMode: 'verify' }])
    await settle(() => form().textContent!.includes(tp.admin.edited), 'the result')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === tp.done),
    )
    // Setting an address without saying so leaves it unverified; the switch confirms it.
    await settle(() => byLabel(tsec.users.emailVerified)?.hasAttribute('disabled') === false, 'the switch is usable')
    await click(byLabel(tsec.users.emailVerified))
    await savePage()
    await settle(() => calls('PATCH', `/api/users/${carol.id}`).length === 2, 'verified')
    expect(patchBodies(carol.id)[1]).toEqual({ emailVerified: true })
    await settle(() => text().includes('carol@example.com'), 'shown in the header')
  })

  it('calls the email only when the address changed: a new name alone sends the name alone', async () => {
    const carol = await open(person(''), undefined, { email: 'carol@example.test', emailVerified: true })
    await openEdit()
    await type(nameInput(), 'Carol Two')
    await saveEdit()
    await settle(() => document.querySelector('#edit-person-form') === null, 'saved')
    expect(patchBodies(carol.id)).toEqual([{ name: 'Carol Two' }])
  })

  it('sends nothing when nothing changed, and the mark mode when it is chosen', async () => {
    const carol = await open(person(''), undefined, { email: 'carol@example.test', emailVerified: true })
    await openEdit()
    await saveEdit()
    await settle(() => document.querySelector('#edit-person-form') === null, 'closed')
    expect(patchBodies(carol.id)).toEqual([])
    await openEdit()
    await type(emailInput(), 'carol@example.org')
    await click(form().querySelectorAll<HTMLInputElement>('input[type="radio"]')[1])
    await saveEdit()
    await settle(() => calls('PATCH', `/api/users/${carol.id}`).length === 1, 'patched')
    expect(patchBodies(carol.id)).toEqual([{ email: 'carol@example.org', emailMode: 'mark' }])
  })

  it('shows a refused address on its field and keeps the name that was saved with it', async () => {
    const carol = await open(person(''), undefined, { email: 'carol@example.test', emailVerified: true })
    await openEdit()
    await type(nameInput(), 'Carol Two')
    // The administrator's own address: the server refuses it with email_taken.
    await type(emailInput(), 'admin@example.test')
    await saveEdit()
    await settle(() => emailInput().getAttribute('aria-invalid') === 'true', 'the refusal on the field')
    const field = emailInput().closest('div')!
    expect(field.querySelector('p[role="alert"], p.text-destructive')).not.toBeNull()
    expect(form().textContent).toContain(tp.admin.profileSaved)
    // The name went through on its own request, and the dialog stays open on the address.
    expect(patchBodies(carol.id)).toEqual([{ name: 'Carol Two' }, { email: 'admin@example.test', emailMode: 'verify' }])
    await settle(() => text().includes('Carol Two'), 'the new name is on the page')
    // Trying the address again does not send the name a second time.
    await type(emailInput(), 'carol@example.org')
    await saveEdit()
    await settle(() => calls('PATCH', `/api/users/${carol.id}`).length === 3, 'sent again')
    expect(patchBodies(carol.id)[2]).toEqual({ email: 'carol@example.org', emailMode: 'verify' })
  })

  it('refuses an address another account holds even unverified, on the field', async () => {
    const carol = await open(
      person(''),
      (d) => void addPerson(d, 'erin', { email: 'erin@example.test', emailVerified: false }),
      { email: 'carol@example.test', emailVerified: true },
    )
    await openEdit()
    await type(emailInput(), 'erin@example.test')
    await saveEdit()
    await settle(() => emailInput().getAttribute('aria-invalid') === 'true', 'the refusal on the field')
    expect(patchBodies(carol.id)).toEqual([{ email: 'erin@example.test', emailMode: 'verify' }])
  })

  it('shows a refused username on its field and sends no email request', async () => {
    const carol = await open(person(''), undefined, { email: 'carol@example.test', emailVerified: true })
    await openEdit()
    m!.fx.fail('PATCH', '/api/users/:id', 409, { code: 'exists', message: 'that username is taken' }, { times: 1 })
    await type(form().querySelectorAll<HTMLInputElement>('input[autocomplete="off"]')[1], 'taken')
    await type(emailInput(), 'carol@example.org')
    await saveEdit()
    await settle(() => form().querySelector('input[aria-invalid="true"]') !== null, 'the refusal')
    expect(form().querySelectorAll('input[aria-invalid="true"]')).toHaveLength(1)
    expect(emailInput().getAttribute('aria-invalid')).toBeNull()
    // The address was not tried: the request with the name and username failed.
    expect(patchBodies(carol.id)).toEqual([{ username: 'taken' }])
  })
})
