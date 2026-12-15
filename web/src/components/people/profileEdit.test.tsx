// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { addPerson } from '@/api/fixtures/data/scenes'
import type { User } from '@/api/types'
import { EditPersonDialog } from '@/components/admin/users/PersonEditDialogs'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// Editing a profile in dialogs, an administrator's edits of a person, and the temporary password's hold, against
// the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
const lastDialog = () => dialogs().at(-1)!
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const sent = () => m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login')

describe('my profile', () => {
  const openProfile = async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          addPerson(fx.data, 'olive')
          return ['/settings/profile']
        },
      },
    )
    await settle(() => document.querySelector('[data-slot="profile-values"]') !== null, 'the profile')
  }

  it('edits the name and username in a dialog, and says when the username is taken', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    const form = () => document.querySelector<HTMLFormElement>('#edit-profile-form')!
    await type(form().querySelector<HTMLInputElement>('input[autocomplete="username"]')!, 'olive')
    await type(form().querySelector<HTMLInputElement>('input[autocomplete="name"]')!, 'New Name')
    // Somebody else has that username: the server refuses once.
    m!.fx.fail('PATCH', '/api/account', 409, { code: 'exists', message: 'that username is taken' }, { times: 1 })
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => form()?.querySelector('p[role="alert"]') != null, 'the refusal')
    await type(form().querySelector<HTMLInputElement>('input[autocomplete="username"]')!, 'renamed')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form') === null, 'saved')
    const patch = sent()
      .filter((r) => r.method === 'PATCH' && r.url === '/api/account')
      .at(-1)!
    expect(JSON.parse(patch.body!)).toEqual({ name: 'New Name', username: 'renamed' })
    await settle(
      () => document.querySelector('[data-slot="profile-values"]')!.textContent!.includes('renamed'),
      'shown',
    )
  })

  it('changes the email in the edit dialog: the new address is asked to verify, and the facts have no Change button', async () => {
    await openProfile()
    expect(button(tp.profile.change, document.querySelector('[data-slot="profile-values"]')!)).toBeNull()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'me@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().textContent!.includes(tp.profile.emailNotSent), 'the result')
    expect(
      sent()
        .filter((r) => r.method === 'PATCH')
        .map((r) => JSON.parse(r.body!)),
    ).toEqual([{ email: 'me@example.test' }])
    // The result stays until Done; the form is not editable meanwhile.
    expect(button(tp.done, lastDialog())).not.toBeNull()
    await click(button(tp.done, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form') === null, 'closed')
  })

  it('sends the name and the email as separate changes, and leaves the email alone when it was not touched', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    expect(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!.value).toBe(
      'admin@example.test',
    )
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!, 'Only Name')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form') === null, 'saved')
    expect(
      sent()
        .filter((r) => r.method === 'PATCH')
        .map((r) => JSON.parse(r.body!)),
    ).toEqual([{ name: 'Only Name' }])
  })

  it('has one avatar control in the edit dialog, the avatar itself', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    const form = document.querySelector('#edit-profile-form')!
    expect(form.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1)
    expect(form.querySelectorAll('[data-slot="avatar-button"]')).toHaveLength(1)
    expect(form.querySelector('input[type="file"]')).not.toBeNull()
    expect(button(tp.picture.choose, form)).toBeNull()
  })
})

describe('my profile, an address another account holds unverified', () => {
  it('says the link was sent and keeps showing the current address', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          addPerson(fx.data, 'olive', { email: 'held@example.test', emailVerified: false })
          addPerson(fx.data, 'vera', { email: 'Vera@example.test', emailVerified: true })
          fx.data.admin.mail.enabled = true
          return ['/settings/profile']
        },
      },
    )
    await settle(() => document.querySelector('[data-slot="profile-values"]') !== null, 'the profile')
    const values = () => document.querySelector('[data-slot="profile-values"]')!
    const before = values().textContent
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'held@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().textContent!.includes(tp.profile.emailPending('held@example.test')), 'the notice')
    expect(lastDialog().textContent).not.toContain(tp.profile.emailNotSent)
    await click(button(tp.done, lastDialog()))
    await settle(() => document.querySelector('[data-slot="email-pending"]') !== null, 'the line under the address')
    expect(document.querySelector('[data-slot="email-pending"]')!.textContent).toContain(
      tp.profile.emailWaiting('held@example.test'),
    )
    // The account still shows its own address.
    expect(
      values()
        .textContent!.replace(tp.profile.emailWaiting('held@example.test'), '')
        .replace(tp.profile.emailWithdraw, ''),
    ).toBe(before)
    // Giving it up asks for the current address again; the line goes.
    await click(button(tp.profile.emailWithdraw, values()))
    await settle(() => document.querySelector('[data-slot="email-pending"]') === null, 'the claim withdrawn')
    expect(
      sent()
        .filter((r) => r.method === 'PATCH')
        .map((r) => JSON.parse(r.body!)),
    ).toEqual([{ email: 'held@example.test' }, { email: 'admin@example.test' }])
    // An address held verified is refused, in any case.
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'VERA@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().querySelector('p[role="alert"]') != null, 'the refusal')
  })
})

describe('an administrator edits a person', () => {
  it('shows what the organization sign-in manages, with the warning', async () => {
    const u: User = {
      id: 'x',
      username: 'carol',
      name: 'Carol',
      email: 'c@example.test',
      emailVerified: true,
      role: 'member',
      disabled: false,
      passkeyRequired: false,
      created: '2026-01-01T00:00:00Z',
      sso: 1,
    }
    m = await mount(<EditPersonDialog u={u} open onOpenChange={() => undefined} />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => document.querySelector('#edit-person-form') !== null, 'the dialog')
    expect(lastDialog().textContent).toContain(tp.admin.managed)
    expect(lastDialog().textContent).toContain(tp.admin.managedWarn)
  })
})
