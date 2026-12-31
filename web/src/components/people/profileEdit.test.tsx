// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { addPerson } from '@/api/fixtures/data/scenes'
import type { User } from '@/api/types'
import { EditPersonDialog } from '@/components/admin/users/PersonEditDialogs'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { LANG_KEY, content } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tp } from '@/i18n/people'
import { shortDate } from '@/lib/time'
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
const patches = () =>
  sent()
    .filter((r) => r.method === 'PATCH')
    .map((r) => JSON.parse(r.body!))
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
          // The server sends mail: an address can be changed here.
          fx.data.auth.forgot = true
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
    await settle(() => form()?.textContent!.includes(tp.profile.usernameTaken), 'the refusal')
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

  it('says at the username when it was changed too recently, and when it is reserved', async () => {
    await openProfile()
    const username = () =>
      document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="username"]')!
    const change = async (to: string) => {
      await click(button(tp.profile.editProfile))
      await settle(() => username() !== null, 'the dialog')
      await type(username(), to)
      await click(button(tp.profile.save, lastDialog()))
    }
    // The first change, of the username the server made, is not counted.
    for (const to of ['first-change', 'second-change']) {
      await change(to)
      await settle(() => document.querySelector('#edit-profile-form') === null, 'saved')
    }
    await change('third-change')
    const shown = () => document.querySelector(`[id="${username().id}-error"]`)?.textContent ?? ''
    await settle(() => shown() !== '', 'the refusal')
    const next = m!.fx.data.auth.usernameChanged[m!.fx.data.auth.signedIn!] + 30 * 86_400_000
    expect(shown()).toBe(apiErrorText('username_change_limit', { date: shortDate(new Date(next)) }))
    await type(username(), 'support')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => shown() === apiErrorText('username_reserved', {}), 'the other refusal')
  })

  it('changes the email in the edit dialog: the new address is asked to verify, and the facts have no Change button', async () => {
    await openProfile()
    expect(document.querySelector('[data-slot="profile-values"] button')).toBeNull()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'me@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().textContent!.includes(tp.profile.emailPending('me@example.test')), 'the result')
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

  it('sends the name and the email in one request, and leaves the email out when it was not touched', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    const email = () => document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!
    expect(email().value).toBe('admin@example.test')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!, 'Only Name')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form') === null, 'saved')
    expect(patches()).toEqual([{ name: 'Only Name' }])
    // Both changed: one request, so a refusal of either leaves nothing half saved.
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog again')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!, 'Two')
    await type(email(), 'two@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().textContent!.includes(tp.profile.emailPending('two@example.test')), 'the result')
    expect(patches()).toEqual([{ name: 'Only Name' }, { name: 'Two', email: 'two@example.test' }])
  })

  it('refuses an empty email with an inline error and sends nothing', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, '')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form p[role="alert"]') !== null, 'the refusal')
    expect(document.querySelector('#edit-profile-form p[role="alert"]')!.textContent).toBe(tp.profile.emailRequired)
    expect(patches()).toEqual([])
  })

  it('a refused email saves nothing: the name stays as it was and the refusal is shown', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!, 'Half')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'vera@example.test')
    m!.fx.fail('PATCH', '/api/account', 409, { code: 'exists', message: 'taken' }, { times: 1 })
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => document.querySelector('#edit-profile-form p[role="alert"]') !== null, 'the refusal')
    expect(document.querySelector('[data-slot="profile-values"]')!.textContent).not.toContain('Half')
  })

  it('a language chosen with an email change is kept however the dialog is closed after the result', async () => {
    await openProfile()
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    const select = document.querySelector<HTMLSelectElement>('#edit-profile-language')!
    await type(select, content === 'en-US' ? 'zh-CN' : 'en-US')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'lang@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => lastDialog().textContent!.includes(tp.profile.emailPending('lang@example.test')), 'the result')
    expect(localStorage.getItem(LANG_KEY)).toBeNull()
    // Closed by the X and not by Done.
    await click(lastDialog().querySelector('[data-slot="dialog-close"]'))
    await settle(() => localStorage.getItem(LANG_KEY) !== null, 'the language kept')
    expect(localStorage.getItem(LANG_KEY)).toBe(content === 'en-US' ? 'zh-CN' : 'en-US')
  })

  it('dims the Settings dialog under the edit dialog', async () => {
    await openProfile()
    const settings = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
    expect(settings().hasAttribute('data-nested-dialog-open')).toBe(false)
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    expect(settings().hasAttribute('data-nested-dialog-open')).toBe(true)
    expect(settings().className).toContain('data-nested-dialog-open:brightness-')
    expect(settings().className).toContain('group/depth')
    expect(settings().className).not.toContain('nested-dialog-open:scale-')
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

describe('my profile, a name the word filter refuses', () => {
  it('says so at the field, and no longer once it is changed', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/settings/profile'] },
    )
    await settle(() => document.querySelector('[data-slot="profile-values"]') !== null, 'the profile')
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    const name = () => document.querySelector<HTMLInputElement>('#edit-profile-form input[autocomplete="name"]')!
    // The mock's invented word.
    await type(name(), 'Zzrefuse')
    await click(button(tp.profile.save, lastDialog()))
    await settle(() => name().getAttribute('aria-invalid') === 'true', 'the refusal')
    await type(name(), 'A name')
    expect(name().getAttribute('aria-invalid')).not.toBe('true')
  })
})

describe('my profile, a new address', () => {
  it('waits for its link whoever holds it, with the same words, and the current address stays', async () => {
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
          fx.data.auth.forgot = true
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
    // One held verified is answered alike; only the message to it differs.
    await click(button(tp.profile.editProfile))
    await settle(() => document.querySelector('#edit-profile-form') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')!, 'VERA@example.test')
    await click(button(tp.profile.save, lastDialog()))
    await settle(
      () => lastDialog().textContent!.includes(tp.profile.emailPending('VERA@example.test')),
      'the same words',
    )
    expect(m.fx.sent.mail.map((x) => x.kind)).toEqual(['email_claim_primary', 'email_held'])
  })
})

describe('my profile on a server without mail', () => {
  it('does not let the address be typed, and says who can set it', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/settings/profile'] },
    )
    await settle(() => document.querySelector('[data-slot="profile-values"]') !== null, 'the profile')
    await click(button(tp.profile.editProfile))
    const email = () => document.querySelector<HTMLInputElement>('#edit-profile-form input[type="email"]')
    await settle(() => email()?.disabled === true, 'the field')
    expect(document.querySelector('#edit-profile-form')!.textContent).toContain(tp.profile.emailNoMail)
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
