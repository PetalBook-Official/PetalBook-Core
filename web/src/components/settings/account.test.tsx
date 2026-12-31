// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import type { Link } from '@/api/types'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { installFakeShell } from '@/testing/fakeShell'
import { apiErrorText } from '@/i18n/apiErrors'
import { ts } from '@/i18n/signin'
import { tr } from '@/i18n/reverify'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import { reverifyLeave } from '@/components/auth/ReverifyDialog'
import { keys } from '@/api/hooks'
import type { AccountInfo, AccountMethod } from '@/api/types'
import {
  click,
  installDomShims,
  locationText,
  mount,
  pickFromMenu,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import SettingsRoute from './SettingsRoute'
import { expectCompactHit } from '@/testing/touch'

// The account's security page: one list of sign-in methods (the password, the linked sign-ins, the passkeys).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const routes = (
  <Routes>
    <Route path="/settings/*" element={<SettingsRoute />} />
    <Route path="/login" element={<div>sign in</div>} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const panelText = () => dialog()?.textContent ?? ''
const buttonWith = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-passkey]')]
const calls = (method: string, url: string) => m!.requests.filter((r) => r.method === method && r.url.startsWith(url))

const company = {
  slug: 'company',
  kind: 'oidc' as const,
  name: 'Company SSO',
  icon: 'preset:microsoft',
  oidc: { issuer: 'https://login.example/v2.0', clientId: 'id' },
}
const github = {
  slug: 'gh',
  kind: 'github' as const,
  name: 'GitHub',
  icon: 'preset:github',
  github: { clientId: 'id' },
}

async function open(path = '/settings/security', server: FixtureOptions = {}) {
  m = await mount(routes, { entries: [path], signIn: true, fixtures: { mode: 'accounts', ...server } })
  await settle(() => panelText().includes(ts.methods.title), 'the security page')
}

// Adding a sign-in method: the one button of the page opens a page below it, with a row for each that can be added.
const addButton = () => buttonWith(ts.methods.addTitle) as HTMLButtonElement
const choices = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot="methods-add"] button')]
const choice = (name: string) => choices().find((b) => b.textContent?.includes(name))
async function choose(name: string) {
  await settle(() => addButton() !== undefined, 'the button that adds')
  await click(addButton())
  await settle(() => choice(name) !== undefined, `${name} on the page`)
  await click(choice(name)!)
}

// A passkey: the name and "Continue" in the dialog after that one.
const nameField = () => document.querySelector<HTMLInputElement>('#add-passkey-form input')
const proceed = () => document.querySelector<HTMLElement>('button[form="add-passkey-form"]')
async function addPasskey(name = '') {
  await choose(ts.methods.passkey)
  await settle(() => nameField() !== null, 'the dialog for the name')
  if (name) await type(nameField()!, name)
  await click(proceed()!)
}

// The browser's side of creating a passkey.
function stubCreate(json: Record<string, unknown> = { id: 'cred-1', type: 'public-key', response: {} }) {
  const create = vi.fn(async () => ({ toJSON: () => json }))
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  vi.stubGlobal('navigator', { ...navigator, credentials: { create }, languages: ['zh-CN'], language: 'zh-CN' })
  return create
}

describe('the passkeys of the account', () => {
  it("starts with none, and adds one with a name through the browser's prompt", async () => {
    await open()
    expect(rows()).toHaveLength(0)
    const create = stubCreate({ id: 'cred-1', type: 'public-key', response: {}, synced: true })
    // The page itself has no field for it, only the button.
    expect(dialog()!.querySelector('input[maxlength="64"]')).toBeNull()
    await addPasskey('MacBook')
    await settle(() => rows().length === 1, 'the passkey')
    expect(JSON.parse(calls('POST', '/api/account/passkeys/begin')[0].body!)).toEqual({ name: 'MacBook' })
    // The options were decoded for the browser: the user handle and the challenge are bytes.
    const opts = (create.mock.calls[0] as unknown as [{ publicKey: { challenge: unknown; user: { id: unknown } } }])[0]
      .publicKey
    expect(opts.challenge).toBeInstanceOf(Uint8Array)
    expect(opts.user.id).toBeInstanceOf(Uint8Array)
    expect(calls('POST', '/api/account/passkeys/finish?ceremony=')).toHaveLength(1)
    expect(rows()[0].textContent).toContain('MacBook')
    // Whether the authenticator says it is synced is shown.
    expect(rows()[0].textContent).toContain(ts.passkeys.synced)
    expect(rows()[0].textContent).toContain(ts.methods.neverUsed)
  })

  it('gives focus back to what opened the dialog, for adding and for renaming; a passkey added leads back', async () => {
    stubCreate()
    await open()
    await choose(ts.methods.passkey)
    await settle(() => nameField() !== null, 'the dialog')
    await settle(() => document.activeElement === nameField(), 'focus in the field')
    await click(buttonWith(ts.passkeys.cancel, nameField()!.closest('[role="dialog"]')!))
    await settle(() => nameField() === null, 'closed')
    await settle(() => document.activeElement === choice(ts.methods.passkey), 'focus back on the row')
    // Given up, the person is still on the page.
    expect(locationText()).toBe('/settings/security/add')
    await click(choice(ts.methods.passkey)!)
    await settle(() => nameField() !== null, 'the dialog again')
    await type(nameField()!, 'MacBook')
    await click(proceed()!)
    await settle(() => locationText() === '/settings/security', 'back on Security')
    await settle(() => document.activeElement === addButton(), 'focus on "add"')
    await settle(() => rows().length === 1, 'the passkey')
    const row = document.querySelector('tbody [data-method^="passkey:"]')!
    const more = row.querySelector<HTMLButtonElement>(`[aria-label="${ts.methods.actionsFor('MacBook')}"]`)!
    await pickFromMenu(row, ts.passkeys.rename)
    const field = () => document.querySelector<HTMLInputElement>('#rename-passkey-form input')
    await settle(() => field() !== null && document.activeElement === field(), 'focus in the field')
    await click(buttonWith(ts.passkeys.cancel, field()!.closest('[role="dialog"]')!))
    await settle(() => field() === null, 'closed')
    await settle(() => document.activeElement === more, 'focus back on the menu button')
  })

  it('renames one', async () => {
    await open()
    stubCreate()
    await addPasskey()
    await settle(() => rows().length === 1, 'the passkey')
    await pickFromMenu(document.querySelector('tbody [data-method^="passkey:"]'), ts.passkeys.rename)
    await settle(() => document.querySelector('[data-slot="dialog-content"] input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('[data-slot="dialog-content"] input')!, 'Phone')
    await click(buttonWith(ts.passkeys.save, document.querySelector('[data-slot="dialog-content"]')!))
    await settle(() => rows()[0]?.textContent?.includes('Phone') === true, 'renamed')
    expect(JSON.parse(calls('PATCH', '/api/account/passkeys/')[0].body!)).toEqual({ name: 'Phone' })
  })

  it('renames from the footer of its dialog, not from a button in the middle of it', async () => {
    await open()
    stubCreate()
    await addPasskey()
    await settle(() => rows().length === 1, 'the passkey')
    await pickFromMenu(document.querySelector('tbody [data-method^="passkey:"]'), ts.passkeys.rename)
    await settle(() => document.querySelector('[data-slot="dialog-content"] input') !== null, 'the dialog')
    const box = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
    const foot = box.querySelector<HTMLElement>('[data-slot="dialog-footer"]')!
    expect(foot).not.toBeNull()
    expect(box.querySelector('[data-slot="dialog-body"]')!.querySelector('button')).toBeNull()
    expect(buttonWith(ts.passkeys.save, foot)).toBeDefined()
    expect(buttonWith(ts.passkeys.cancel, foot)).toBeDefined()
    const input = box.querySelector<HTMLInputElement>('input')!
    await type(input, 'Phone')
    await click(buttonWith(ts.passkeys.save, foot))
    await settle(() => rows()[0]?.textContent?.includes('Phone') === true, 'renamed')
  })

  it('deletes one after asking', async () => {
    await open()
    stubCreate()
    await addPasskey()
    await settle(() => rows().length === 1, 'the passkey')
    await pickFromMenu(document.querySelector('tbody [data-method^="passkey:"]'), ts.passkeys.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(buttonWith(ts.passkeys.removeConfirm, document.querySelector('[role="alertdialog"]')!))
    await settle(() => rows().length === 0, 'deleted')
    expect(calls('DELETE', '/api/account/passkeys/')).toHaveLength(1)
  })

  it('warns before the last passkey of the only ready emergency account of an organization goes', async () => {
    await open('/settings/security', {
      data: (d) => {
        d.area.account.lastEmergency = [{ id: 'T1', slug: 'acme', name: 'Acme' }]
      },
    })
    stubCreate()
    await addPasskey()
    await settle(() => rows().length === 1, 'the passkey')
    await pickFromMenu(document.querySelector('tbody [data-method^="passkey:"]'), ts.passkeys.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    const warning = document.querySelector('[role="alertdialog"] [data-slot="last-emergency"]')
    expect(warning?.textContent).toBe(ts.passkeys.lastEmergency('Acme'))
    // It is not refused: the account is theirs.
    await click(buttonWith(ts.passkeys.removeConfirm, document.querySelector('[role="alertdialog"]')!))
    await settle(() => rows().length === 0, 'deleted')
  })

  it('says nothing of emergency access when no organization depends on the person', async () => {
    await open()
    stubCreate()
    await addPasskey()
    await settle(() => rows().length === 1, 'the passkey')
    await pickFromMenu(document.querySelector('tbody [data-method^="passkey:"]'), ts.passkeys.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[data-slot="last-emergency"]')).toBeNull()
  })

  it('a session that is not fresh verifies again in the dialog, and the passkey goes on without a reload', async () => {
    await open('/settings/security', { data: (d) => void (d.auth.reverify = reverifyData({ methods: ['password'] })) })
    stubCreate()
    await choose(ts.methods.passkey)
    await settle(() => document.querySelector('[data-testid="reverify-dialog"]') !== null, 'the dialog')
    // First the person, then the name: the browser's prompt has to follow a click.
    expect(nameField()).toBeNull()
    await type(
      document.querySelector<HTMLInputElement>('[data-testid="reverify-dialog"] input[type="password"]')!,
      'pw',
    )
    await click(buttonWith(tr.passwordSubmit, document.querySelector('[data-testid="reverify-dialog"]')!))
    await settle(() => nameField() !== null, 'the dialog for the name, once the person verified')
    await type(nameField()!, 'Laptop')
    await click(proceed()!)
    await settle(() => rows().length === 1, 'the passkey')
    expect(calls('POST', '/api/session/reverify/password')).toHaveLength(1)
    expect(calls('POST', '/api/account/passkeys/begin').map((r) => JSON.parse(r.body!))).toEqual([{ name: 'Laptop' }])
  })

  it('says so when the server refuses one more (20 is the most there)', async () => {
    await open()
    m!.fx.fail('POST', '/api/account/passkeys/begin', 409, { code: 'too_many_passkeys' })
    stubCreate({ id: 'cred-21', type: 'public-key', response: {} })
    await addPasskey()
    await settle(() => document.body.textContent!.includes(ts.passkeys.tooMany), 'the limit')
    expect(rows()).toHaveLength(0)
  })

  it('a prompt the person closes says so, and nothing is added', async () => {
    await open()
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
    vi.stubGlobal('navigator', {
      ...navigator,
      credentials: {
        create: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }))),
      },
      languages: ['zh-CN'],
      language: 'zh-CN',
    })
    await addPasskey()
    await settle(() => document.body.textContent!.includes(ts.passkeys.canceled), 'the message')
    expect(rows()).toHaveLength(0)
  })

  it('closing the dialog takes the prompt of the browser away, and nothing is added', async () => {
    await open()
    let signal: AbortSignal | undefined
    const create = vi.fn(
      (o: CredentialCreationOptions) =>
        new Promise((_, no) => {
          signal = o.signal
          o.signal!.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))
        }),
    )
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
    vi.stubGlobal('navigator', { ...navigator, credentials: { create }, languages: ['zh-CN'], language: 'zh-CN' })
    await addPasskey('Phone')
    await settle(() => create.mock.calls.length === 1, 'the prompt')
    expect(document.body.textContent).toContain(ts.passkeys.confirmPrompt)
    await click(buttonWith(ts.passkeys.cancel, proceed()!.parentElement!))
    expect(signal!.aborted).toBe(true)
    await settle(() => nameField() === null, 'the dialog closed')
    expect(calls('POST', '/api/account/passkeys/finish')).toHaveLength(0)
    expect(rows()).toHaveLength(0)
    // Opened again it says nothing of the prompt that was taken away.
    await click(choice(ts.methods.passkey)!)
    await settle(() => nameField() !== null, 'the dialog again')
    expect(document.body.textContent).not.toContain(ts.passkeys.canceled)
  })

  it('says they cannot be used when the server has no address for them', async () => {
    await open('/settings/security', { passkeys: false })
    await click(addButton())
    await settle(() => choice(ts.passkeys.unavailable) !== undefined, 'the note')
    expect(choice(ts.methods.passkey)!.disabled).toBe(true)
  })
})

const linkOf = (extra: Partial<Link> = {}): Link => ({
  id: 'id1',
  providerId: 'company',
  provider: 'Company SSO',
  slug: 'company',
  kind: 'oidc',
  label: 'mock@example.com',
  signin: true,
  created: '2026-11-01T00:00:00Z',
  ...extra,
})

describe('the linked sign-ins', () => {
  it('offers to link each enabled provider, and starts the link on the account route', async () => {
    await open('/settings/security', { providers: [company, github] })
    // The page has the one button; the providers are on the page it opens, then the passkey.
    expect(document.querySelector('[data-slot="methods-add"]')).toBeNull()
    await click(addButton())
    await settle(() => choices().length === 3, 'what can be added')
    expect(choices().map((b) => b.textContent)).toEqual(['Company SSO', 'GitHub', ts.methods.passkey])
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    await click(choice('Company SSO')!)
    await settle(() => assign.mock.calls.length > 0, 'the redirect')
    expect(JSON.parse(calls('POST', '/api/account/links/company/start')[0].body!)).toEqual({
      purpose: 'signin',
      // Where the new row is.
      return: '/settings/security',
    })
    expect(assign.mock.calls[0][0]).toContain('/callback')
  })

  it('in an app a link to Apple says that its own sheet can be taken', async () => {
    const shell = installFakeShell({
      platform: 'ios',
      calls: ['signin.external'],
      answers: { 'signin.external': { result: 'canceled' } },
    })
    try {
      const apple = { ...company, slug: 'apple', name: 'Apple', icon: 'preset:apple', native: 'apple' as const }
      await open('/settings/security', { providers: [apple], data: (d) => void (d.auth.client = 'app') })
      await choose('Apple')
      await settle(() => shell.calls.length === 1, 'the sheet')
      expect(shell.calls[0]!.payload).toEqual({ provider: 'apple', link: 'ticket-1', native: 'apple' })
    } finally {
      shell.remove()
    }
  })

  it('in an app the link is taken to the provider by the app, and listed after it', async () => {
    const assign = vi.fn()
    const shell = installFakeShell({
      platform: 'ios',
      calls: ['signin.external'],
      answers: {
        'signin.external': () => {
          m!.fx.data.area.account.links.push(linkOf())
          return { result: 'signedIn' }
        },
      },
    })
    try {
      await open('/settings/security', { providers: [company], data: (d) => void (d.auth.client = 'app') })
      vi.stubGlobal('location', { ...window.location, assign })
      await choose('Company SSO')
      await settle(() => panelText().includes('mock@example.com'), 'the link')
      await settle(() => locationText() === '/settings/security' && choices().length === 0, 'back on Security')
      expect(shell.calls).toEqual([{ name: 'signin.external', payload: { provider: 'company', link: 'ticket-1' } }])
      expect(assign).not.toHaveBeenCalled()
    } finally {
      shell.remove()
    }
  })

  it('lists a linked account with its provider, and no link button for that provider; it can be removed', async () => {
    await open('/settings/security', {
      providers: [company, github],
      data: (d) => d.area.account.links.push(linkOf()),
    })
    await settle(() => panelText().includes('mock@example.com'), 'the link')
    expect(panelText()).toContain('Company SSO')
    await click(addButton())
    await settle(() => choice('GitHub') !== undefined, 'the other provider')
    expect(choice('Company SSO')).toBeUndefined()
    await click(buttonWith(t.settingsUi.back))
    await settle(() => choices().length === 0, 'back on Security')
    await pickFromMenu(rowOf('identity:id1'), t.settings.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(buttonWith(t.settings.removeConfirm, document.querySelector('[role="alertdialog"]')!))
    await settle(() => !panelText().includes('mock@example.com'), 'removed')
    expect(calls('DELETE', '/api/account/links/')).toHaveLength(1)
    await click(addButton())
    await settle(() => choice('Company SSO') !== undefined, 'offered again')
  })

  it('the server refusing a second link at a provider says so', async () => {
    await open('/settings/security', { providers: [company] })
    // Linked elsewhere since the page was loaded: the server answers 409.
    m!.fx.fail('POST', '/api/account/links/company/start', 409, { code: 'already_linked' })
    await choose('Company SSO')
    // Said on the page, where the person is.
    const said = () => choice('Company SSO')?.closest('[data-slot="settings-page"]')?.textContent ?? ''
    await settle(() => said().includes(apiErrorText('already_linked', {})!), 'the refusal')
  })

  it('unlinking the last way to sign in says it is the only way, and keeps the link', async () => {
    await open('/settings/security', { providers: [company], data: (d) => d.area.account.links.push(linkOf()) })
    await settle(() => panelText().includes('mock@example.com'), 'the link')
    m!.fx.fail('DELETE', '/api/account/links/id1', 409, { code: 'last_method' })
    await pickFromMenu(rowOf('identity:id1'), t.settings.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(buttonWith(t.settings.removeConfirm, document.querySelector('[role="alertdialog"]')!))
    await settle(() => panelText().includes(t.settings.onlyWay), 'the refusal')
    expect(panelText()).toContain('mock@example.com')
  })
})

describe('the page that adds a sign-in method', () => {
  const page = () => document.querySelector('[data-slot="methods-add"]')
  const add = '/settings/security/add'
  const openAdd = async (server: FixtureOptions = {}, delay?: Parameters<typeof mount>[1]['delay']) => {
    m = await mount(routes, { entries: [add], signIn: true, delay, fixtures: { mode: 'accounts', ...server } })
  }

  it('still has the passkey when every provider is linked', async () => {
    await openAdd({ providers: [company], data: (d) => d.area.account.links.push(linkOf()) })
    await settle(() => page() !== null, 'the page')
    expect(choices().map((b) => b.textContent)).toEqual([ts.methods.passkey])
    expect(document.body.textContent).toContain(ts.methods.addHelp)
  })

  it('has nothing of its rows before the providers are read: it comes as a whole', async () => {
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await openAdd({ providers: [company] }, (_, url) => (url === '/api/auth/providers' ? held : 0))
    await settle(() => m!.requests.some((r) => r.url === '/api/account'), 'the account')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(page()).toBeNull()
    await act(async () => answer())
    await settle(() => choices().length === 2, 'all the rows')
  })

  it('says that the account could not be read, and tries again', async () => {
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await openAdd({}, (_, url) => (url === '/api/account' ? held : 0))
    m!.fx.fail('GET', '/api/account', 500, { code: 'internal' })
    await act(async () => answer())
    const top = () => [...document.querySelectorAll('[data-slot="settings-page"]')].at(-1)
    const failed = () => top()?.querySelector('[data-slot="error-state"]')
    await settle(() => failed() != null, 'the error')
    // It stays: what says so is not taken away to ask again.
    const asked = () => m!.requests.filter((r) => r.url === '/api/account').length
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    const n = asked()
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect(asked()).toBe(n)
    expect(failed()).not.toBeNull()
    expect(page()).toBeNull()
    m!.fx.clear()
    await click([...failed()!.querySelectorAll('button')].at(-1))
    await settle(() => page() !== null, 'the page')
  })

  it('leads back to Security once a password is set, and not when that is given up', async () => {
    await openAdd({ data: (d) => void (d.auth.reverify = reverifyData({ methods: ['password'] })) })
    await settle(() => page() !== null, 'the page')
    await answer(
      [{ type: 'passkey', id: 'p', name: 'A', added: '2026-11-02T00:00:00Z', lastUsed: null, removable: false }],
      false,
    )
    await settle(() => choice(ts.methods.password) !== undefined, 'the password')
    const form = () => document.querySelector<HTMLFormElement>('#password-form')
    await click(choice(ts.methods.password)!)
    await settle(() => form() !== null, 'the form')
    await click(buttonWith(t.settings.cancel, form()!.closest('[role="dialog"]')!))
    await settle(() => form() === null, 'given up')
    expect(locationText()).toBe(add)
    await click(choice(ts.methods.password)!)
    await settle(() => form() !== null, 'the form again')
    for (const f of form()!.querySelectorAll<HTMLInputElement>('input[type="password"]'))
      await type(f, 'a-new-password')
    await click(document.querySelector('button[form="password-form"]')!)
    const verify = () => document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')
    await settle(() => verify() !== null, 'the verification')
    await type(verify()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'pw')
    await click(buttonWith(tr.passwordSubmit, verify()!))
    await settle(() => locationText() === '/settings/security', 'back on Security')
  })

  it('left while the provider was asked, what comes of it moves nobody and is still said', async () => {
    let done: (v: unknown) => void = () => {}
    const shell = installFakeShell({
      platform: 'ios',
      calls: ['signin.external'],
      answers: { 'signin.external': () => new Promise((r) => (done = r)) },
    })
    const said = vi.spyOn(toast, 'error')
    try {
      await open('/settings/security', { providers: [company], data: (d) => void (d.auth.client = 'app') })
      await choose('Company SSO')
      await settle(() => shell.calls.length === 1, 'the sheet')
      expect(choice('Company SSO')!.getAttribute('aria-busy')).toBe('true')
      await click(buttonWith(t.settingsUi.back))
      await settle(() => choices().length === 0, 'back on Security')
      await act(async () => done({ result: 'failed', code: 'denied' }))
      await settle(() => said.mock.calls.length === 1, 'the reason')
      expect(locationText()).toBe('/settings/security')
    } finally {
      said.mockRestore()
      shell.remove()
    }
  })
})

describe('a link that failed', () => {
  it('?sso_error= is said once, and taken out of the address', async () => {
    await open('/settings?sso_error=identity_in_use', { providers: [company] })
    await settle(() => panelText().includes(ts.ssoErrors.identity_in_use), 'the message')
    expect(panelText()).toContain(ts.identities.linkFailed)
    await settle(() => !locationText().includes('sso_error'), 'the address is clean')
  })
})

// A server answer for the account, for what the fixture does not make: the list as the server says it.
async function answer(methods: AccountMethod[], canUnlink: boolean) {
  const account = await m!.qc.fetchQuery<AccountInfo>({ queryKey: keys.account, staleTime: 0 })
  m!.fx.reply('GET', '/api/account', {
    ...account,
    hasPassword: methods.some((x) => x.type === 'password'),
    methods,
    canUnlink,
  })
  await m!.qc.invalidateQueries({ queryKey: keys.account })
}

const rowOf = (key: string) => document.querySelector<HTMLElement>(`tbody [data-method="${key}"]`)
const cardOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-slot="methods-cards"] [data-method="${key}"]`)

describe('the list of sign-in methods', () => {
  it('is one table of the password, the linked sign-ins and the passkeys, each with when it was added and last used', async () => {
    await open('/settings/security', {
      providers: [company],
      data: (d) => {
        d.area.account.links.push(linkOf())
        d.area.account.passkeys.push({ id: 'pk1', name: 'MacBook', created: '2026-11-02T00:00:00Z', synced: true })
      },
    })
    await settle(() => rowOf('passkey:pk1') !== null, 'the list')
    // The order is the server's: password, identities, passkeys.
    const order = [...document.querySelectorAll<HTMLElement>('tbody [data-method]')].map((r) => r.dataset.method)
    expect(order).toEqual(['password', 'identity:id1', 'passkey:pk1'])
    const table = document.querySelector('table')!
    expect([...table.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual([
      ts.methods.columns.method,
      ts.methods.columns.added,
      ts.methods.columns.lastUsed,
      ts.methods.columns.actions,
    ])
    // A linked sign-in says its provider and identity, and when it was linked; it was never used.
    const link = rowOf('identity:id1')!
    expect(link.textContent).toContain('Company SSO')
    expect(link.textContent).toContain('mock@example.com')
    expect(link.textContent).toContain(absoluteTime('2026-11-01T00:00:00Z'))
    expect(link.textContent).toContain(ts.methods.neverUsed)
    expect(rowOf('passkey:pk1')!.textContent).toContain(ts.passkeys.synced)
    // The password row has its time of use and a change action, but no remove.
    expect(rowOf('password')!.textContent).not.toContain(ts.methods.neverUsed)
    expect(rowOf('password')!.querySelector('button[aria-haspopup="menu"]')).not.toBeNull()
    // The old separate lists are gone.
    expect(document.querySelector('#passkeys-heading')).toBeNull()
  })

  it('says that the time is that of a sign-in: a method that only verified the person did not sign them in', async () => {
    await open('/settings/security', { providers: [company], data: (d) => d.area.account.links.push(linkOf()) })
    await settle(() => rowOf('identity:id1') !== null, 'the list')
    expect(document.querySelector('thead')!.textContent).toContain('上次登录')
    expect(rowOf('identity:id1')!.textContent).toContain('还没有用它登录过')
    expect(cardOf('password')!.textContent).toContain('上次登录')
  })

  it('shows when a method was last used, from the server', async () => {
    await open('/settings/security')
    await settle(() => rowOf('password') !== null, 'the list')
    await answer(
      [
        { type: 'password', added: '2026-11-01T00:00:00Z', lastUsed: '2026-11-20T10:00:00Z', removable: false },
        {
          type: 'identity',
          id: 'l1',
          provider: 'Company SSO',
          providerSlug: 'company',
          label: 'a@example.com',
          added: '2026-11-02T00:00:00Z',
          lastUsed: '2026-11-21T11:30:00Z',
          removable: true,
        },
      ],
      true,
    )
    await settle(() => rowOf('identity:l1') !== null, 'the new list')
    expect(rowOf('identity:l1')!.textContent).toContain(absoluteTime('2026-11-21T11:30:00Z'))
    expect(rowOf('password')!.textContent).toContain(absoluteTime('2026-11-20T10:00:00Z'))
  })

  it('the only way to sign in cannot be removed, and the row says why', async () => {
    await open('/settings/security')
    await settle(() => rowOf('password') !== null, 'the list')
    await answer(
      [
        {
          type: 'identity',
          id: 'l1',
          provider: 'Company SSO',
          providerSlug: 'company',
          label: 'a@example.com',
          added: '2026-11-02T00:00:00Z',
          lastUsed: null,
          removable: false,
        },
      ],
      false,
    )
    await settle(() => rowOf('identity:l1') !== null, 'the new list')
    expect(rowOf('identity:l1')!.textContent).toContain(ts.methods.onlyWay)
    await click(rowOf('identity:l1')!.querySelector('button[aria-haspopup="menu"]'))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    expect(document.querySelector('[role="menuitem"]')!.hasAttribute('data-disabled')).toBe(true)
    // No password: one is offered to be set.
    await press(document.activeElement!, 'Escape')
    await settle(() => document.querySelector('[role="menuitem"]') === null, 'the menu closed')
    await choose(ts.methods.password)
    await settle(() => buttonWith(t.settings.setPassword) !== undefined, 'the form')
  })

  it('each row of the table has one "…" menu and no lone icon button', async () => {
    await open('/settings/security', {
      providers: [company],
      data: (d) => {
        d.area.account.links.push(linkOf())
        d.area.account.passkeys.push({ id: 'pk1', name: 'MacBook', created: '2026-11-02T00:00:00Z', synced: false })
      },
    })
    await settle(() => rowOf('passkey:pk1') !== null, 'the table')
    for (const key of ['password', 'identity:id1', 'passkey:pk1']) {
      const buttons = rowOf(key)!.querySelectorAll('button')
      expect(buttons, key).toHaveLength(1)
      expect(buttons[0].getAttribute('aria-haspopup')).toBe('menu')
      expect(buttons[0].getAttribute('aria-label')).toMatch(/\S/)
      // A 44 px tap area on a touch screen.
      expectCompactHit(buttons[0])
    }
    await click(rowOf('passkey:pk1')!.querySelector('button'))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual([
      ts.passkeys.rename,
      ts.passkeys.remove,
    ])
  })

  it('on a phone each method is a card with its actions in a menu; the table is for wider boxes', async () => {
    await open('/settings/security', {
      data: (d) => {
        d.area.account.links.push(linkOf())
        d.area.account.passkeys.push({ id: 'pk1', name: 'MacBook', created: '2026-11-02T00:00:00Z', synced: false })
      },
    })
    await settle(() => cardOf('passkey:pk1') !== null, 'the cards')
    const cards = document.querySelector('[data-slot="methods-cards"]')!
    expect(cards.className).toContain('@min-[560px]/methods:hidden')
    expect(document.querySelector('[data-slot="methods-table"]')!.className).toContain('@min-[560px]/methods:block')
    expect(cards.querySelectorAll('[data-method]')).toHaveLength(3)
    // Each card says when it was added and when it was last used.
    expect(cardOf('identity:id1')!.textContent).toContain(ts.methods.added(absoluteTime('2026-11-01T00:00:00Z')))
    expect(cardOf('identity:id1')!.textContent).toContain(ts.methods.neverUsed)
    // The actions are in the menu of the card.
    expect(cardOf('passkey:pk1')!.querySelectorAll('button')).toHaveLength(1)
    await click(cardOf('passkey:pk1')!.querySelector('button'))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)
    expect(items).toEqual([ts.passkeys.rename, ts.passkeys.remove])
  })
})

describe('changing the password', () => {
  const verify = () => document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')
  const form = () => document.querySelector<HTMLFormElement>('#password-form')
  const bodies = (path: string) => calls('POST', path).map((r) => JSON.parse(r.body!))

  async function fill(password: string) {
    await pickFromMenu(document.querySelector('tbody [data-method="password"]'), t.settings.changePasswordMenu)
    await settle(() => form() !== null, 'the form')
    for (const f of form()!.querySelectorAll<HTMLInputElement>('input[type="password"]')) await type(f, password)
    await click(document.querySelector('button[form="password-form"]')!)
  }
  async function byPassword() {
    await settle(() => verify() !== null, 'the verification')
    await type(verify()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'the-old-one')
    await click(buttonWith(tr.passwordSubmit, verify()!))
  }

  it('asks who it is once, by the verification, and every time, however fresh the session is', async () => {
    await open('/settings/security', {
      data: (d) => void (d.auth.reverify = reverifyData({ stale: false, methods: ['password'] })),
    })
    for (const n of [1, 2]) {
      await fill(`a-new-password-${n}`)
      await byPassword()
      await settle(() => form() === null, 'changed')
      expect(bodies('/api/session/reverify/password')).toHaveLength(n)
    }
    expect(bodies('/api/session/reverify/password')[0]).toEqual({ password: 'the-old-one', purpose: 'password' })
    // Refused, then made again with the same: the new password and nothing else.
    expect(bodies('/api/account/password')).toEqual([1, 1, 2, 2].map((n) => ({ new: `a-new-password-${n}` })))
  })

  it('a code is mailed for this purpose', async () => {
    await open('/settings/security', {
      data: (d) => void (d.auth.reverify = reverifyData({ stale: false, methods: ['password', 'email'] })),
    })
    await fill('a-new-password')
    await settle(() => verify() !== null, 'the verification')
    await click(buttonWith(tr.emailMe, verify()!))
    await settle(() => verify()!.querySelector('input[name="code"]') !== null, 'the code field')
    await type(verify()!.querySelector<HTMLInputElement>('input[name="code"]')!, '123456')
    await click(buttonWith(tr.codeSubmit, verify()!))
    await settle(() => form() === null, 'changed')
    expect(bodies('/api/session/reverify/email/begin')).toEqual([{ purpose: 'password' }])
  })

  it('giving up the verification says that nothing was changed, and keeps what was typed', async () => {
    await open('/settings/security', { data: (d) => void (d.auth.reverify = reverifyData({ methods: ['password'] })) })
    await fill('a-new-password')
    await settle(() => verify() !== null, 'the verification')
    await click(buttonWith(tr.cancel, verify()!))
    await settle(() => form()!.textContent!.includes(tr.canceled), 'the message')
    expect(form()!.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('a-new-password')
  })

  it('at a provider, this session is verified there: the browser is sent to it', async () => {
    const to = vi.spyOn(reverifyLeave, 'to').mockImplementation(() => undefined)
    const signin = [
      { slug: 'company', name: 'Company SSO', icon: 'preset:google', start: '/api/auth/oidc/company/start' },
    ]
    await open('/settings/security', {
      data: (d) => void (d.auth.reverify = reverifyData({ methods: ['signin'], signin })),
    })
    await fill('a-new-password')
    await settle(() => verify() !== null, 'the verification')
    await click(buttonWith(tr.signInWith('Company SSO'), verify()!))
    await settle(() => to.mock.calls.length > 0, 'the provider')
    expect(to).toHaveBeenCalledWith('/api/auth/oidc/company/callback?reverify=1')
    expect(bodies('/api/session/reverify/signin/start')[0]).toMatchObject({ provider: 'company', purpose: 'password' })
  })

  it('no provider stands in for a password that the account has', async () => {
    const signin = [
      { slug: 'company', name: 'Company SSO', icon: 'preset:google', start: '/api/auth/oidc/company/start' },
    ]
    await open('/settings/security', {
      data: (d) => void (d.auth.reverify = reverifyData({ methods: ['password', 'signin'], signin })),
    })
    await fill('a-new-password')
    await settle(() => verify() !== null, 'the verification')
    expect(verify()!.textContent).not.toContain('Company SSO')
    await byPassword()
    await settle(() => form() === null, 'changed')
  })

  it('in an app the provider is asked in the sheet, with a ticket, and the change goes on', async () => {
    const signin = [
      { slug: 'company', name: 'Company SSO', icon: 'preset:google', start: '/api/auth/oidc/company/start' },
    ]
    const shell = installFakeShell({
      platform: 'ios',
      calls: ['signin.external'],
      answers: {
        'signin.external': () => {
          m!.fx.data.auth.reverify!.purpose = 'password'
          return { result: 'signedIn' }
        },
      },
    })
    try {
      await open('/settings/security', {
        data: (d) => {
          d.auth.client = 'app'
          d.auth.reverify = reverifyData({ methods: ['signin'], signin })
        },
      })
      await fill('a-new-password')
      await settle(() => verify() !== null, 'the verification')
      expect(verify()!.textContent).toContain(tr.signInHelpInApp)
      await click(buttonWith(tr.signInWith('Company SSO'), verify()!))
      await settle(() => form() === null, 'changed')
      expect(shell.calls.filter((c) => c.name === 'signin.external')).toEqual([
        { name: 'signin.external', payload: { provider: 'company', link: 'ticket-1' } },
      ])
    } finally {
      shell.remove()
    }
  })

  it('in an app a change verified with Apple says that its own sheet can be taken', async () => {
    const signin = [
      {
        slug: 'apple',
        name: 'Apple',
        icon: 'preset:apple',
        start: '/api/auth/oidc/apple/start',
        native: 'apple' as const,
      },
    ]
    const shell = installFakeShell({
      platform: 'ios',
      calls: ['signin.external'],
      answers: { 'signin.external': { result: 'canceled' } },
    })
    try {
      await open('/settings/security', {
        data: (d) => {
          d.auth.client = 'app'
          d.auth.reverify = reverifyData({ methods: ['signin'], signin })
        },
      })
      await fill('a-new-password')
      await settle(() => verify() !== null, 'the verification')
      await click(buttonWith(tr.signInWith('Apple'), verify()!))
      await settle(() => shell.calls.some((c) => c.name === 'signin.external'), 'the sheet')
      expect(shell.calls.find((c) => c.name === 'signin.external')!.payload).toEqual({
        provider: 'apple',
        link: 'ticket-1',
        native: 'apple',
      })
    } finally {
      shell.remove()
    }
  })

  it('?reverify_error= says that the verification failed, once', async () => {
    await open('/settings/security?reverify_error=different_account')
    expect(document.body.textContent).toContain(t.fmt.labeled(tr.providerFailed, ts.ssoErrors.different_account))
    await settle(() => !locationText().includes('reverify_error'), 'the address is clean')
  })
})
