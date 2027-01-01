// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { chooseFrom, openLine } from '@/testing/settingsPage'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { connectForge, forgeHost } from '@/api/fixtures/data/connections'
import { tf } from '@/i18n/forge'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { tg } from '@/i18n/github'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { AdminGate } from '@/components/admin/AdminGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { NewSpaceDialog } from '@/components/layout/NewSpaceDialog'
import { useState } from 'react'

// What the app shows of the hosts with an OAuth application (GitLab, Gitea, Forgejo, Codeberg), against the fixture
// server: the administrators' cards, and the account's "connected accounts" row. The words come from the server's
// provider (its name, its capabilities); nothing here depends on a platform's name.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const text = () => document.body.textContent ?? ''
const dialog = () =>
  document.querySelector<HTMLElement>('[role="alertdialog"], [role="dialog"]:not([data-slot="settings-dialog"])')
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
// The forms of the host cards: the page has other fields of the same names (the App's, the storage rules').
const form = () =>
  document.querySelector<HTMLElement>('[data-testid="forge-add-form"], [data-testid="forge-edit-form"]')!
const field = (label: string) =>
  form().querySelector<HTMLInputElement>(
    `#${[...form().querySelectorAll('label')].find((l) => l.textContent === label)!.getAttribute('for')}`,
  )!
// The App's card has a guide of its own: this one is the hosts'.
const advancedOfForge = () => button(tgd.advanced, document.querySelector('[data-testid="forge-cards"]') ?? document)
const save = () => button(tf.admin.save, form())

const addForm = () => chooseFrom(tg.admin.add, tf.admin.typeGitLab)
const replace = (label: string) => click(document.querySelector(`[aria-label="${tg.admin.replaceOf(label)}"]`))

const adminRoutes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const settingsRoutes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const panel = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')

async function addHost(over: Partial<Record<'id' | 'host' | 'name' | 'id2' | 'secret', string>> = {}) {
  await addForm()
  // Adding a host starts with the guide; these tests use the plain form under "Advanced".
  await settle(() => advancedOfForge() !== undefined, 'the guide')
  await click(advancedOfForge())
  await settle(() => document.querySelector('[data-testid="forge-add-form"]') !== null, 'the form')
  await type(field(tf.admin.host), over.host ?? 'gitlab.acme.example')
  await type(field(tf.admin.id), over.id ?? 'gitlab-acme')
  if (over.name) await type(field(tf.admin.name), over.name)
  await type(field(tf.admin.clientId), 'client-123')
  await type(field(tf.admin.clientSecret), over.secret ?? 'a-secret')
  await click(save())
}

describe('the hosts in the administration', () => {
  it('has no line for a host until one is added, and adds one without ever showing its secret again', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    const hosts = () => document.querySelectorAll('[data-setting-id^="forge:"]').length
    await settle(() => document.querySelector('[data-setting-id="github:github"]') !== null, 'the list')
    expect(hosts()).toBe(0)
    await addHost({ name: 'Acme GitLab' })
    await openLine('forge:gitlab-acme')
    await settle(() => text().includes('Acme GitLab') && text().includes(tf.admin.usage(0, 0)), 'the card')
    const post = m.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/providers')!
    expect(JSON.parse(post.body!)).toEqual({
      id: 'gitlab-acme',
      type: 'gitlab',
      host: 'gitlab.acme.example',
      name: 'Acme GitLab',
      clientId: 'client-123',
      clientSecret: 'a-secret',
    })
    expect(text()).not.toContain('a-secret')
    expect(text()).toContain('/api/account/links/gitlab-acme/callback')
    expect(text()).toContain(tf.admin.partialUnknown)
    expect(text()).toContain(tf.admin.scopes(['api']))
    expect(hosts()).toBe(1)
  })

  it('guides adding a host: where it is, what to register on it with the address to copy, then the keys', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await addForm()
    const step = () => document.querySelector('[data-testid="forge-cards"] li[aria-current="step"]')!
    await settle(
      () => document.querySelector('[data-testid="forge-cards"] li[aria-current="step"]') !== null,
      'the guide',
    )
    expect(step().textContent).toContain(tsg.forge.host.title)
    // The host and the id come first: the address to register depends on them.
    const next = () => button(tgd.next, document.querySelector('[data-testid="forge-cards"]')!)!
    expect(next().disabled).toBe(true)
    const first = [...step().querySelectorAll<HTMLInputElement>('input')]
    await type(first[0], 'gitlab.acme.example')
    await type(first[1], 'gitlab-acme')
    await click(next())
    expect(step().textContent).toContain(tsg.forge.register.title)
    const link = step().querySelector<HTMLAnchorElement>('a[target="_blank"]')!
    expect(link.href).toBe('https://gitlab.acme.example/-/user_settings/applications')
    expect(step().textContent).toContain('https://notes.example.test/api/account/links/gitlab-acme/callback')
    expect(step().querySelector(`[aria-label="${tgd.copyOf(tsg.forge.register.callback)}"]`)).not.toBeNull()
    await click(next())
    expect(step().textContent).toContain(tsg.forge.keys.title)
    const inputs = [...step().querySelectorAll<HTMLInputElement>('input')]
    await type(inputs[0], 'client-123')
    await type(inputs[1], 'a-secret')
    await click(next())
    await click(button(tsg.forge.save.action))
    await settle(() => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/providers'), 'the save')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/providers')!.body!)).toEqual(
      {
        id: 'gitlab-acme',
        type: 'gitlab',
        host: 'gitlab.acme.example',
        clientId: 'client-123',
        clientSecret: 'a-secret',
      },
    )
  })

  it('shows the callback address the server gives for the id being typed', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await addForm()
    await click(advancedOfForge())
    const hint = () => document.querySelector('[data-testid="forge-add-callback"]')?.textContent
    await settle(() => hint() !== undefined, 'the hint')
    expect(hint()).toBe('https://notes.example.test/api/account/links/<id>/callback')
    await type(field(tf.admin.id), 'gitlab-acme')
    // The same address the provider is given once it exists (its view's callbackUrl).
    expect(hint()).toBe('https://notes.example.test/api/account/links/gitlab-acme/callback')
  })

  it('offers the two kinds of host and sends the one chosen', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await addForm()
    await click(advancedOfForge())
    await settle(() => document.querySelector('#forge-type') !== null, 'the kind')
    const select = document.querySelector<HTMLSelectElement>('#forge-type')!
    expect([...select.options].map((o) => o.value)).toEqual(['gitlab', 'gitea'])
    await type(select, 'gitea')
    await type(field(tf.admin.host), 'codeberg.org')
    await type(field(tf.admin.id), 'codeberg')
    await type(field(tf.admin.clientId), 'c')
    await type(field(tf.admin.clientSecret), 's')
    await click(save())
    await openLine('forge:codeberg')
    await settle(() => text().includes('codeberg.org') && text().includes(tf.admin.scopes([])), 'the card')
    const post = m.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/providers')!
    expect(JSON.parse(post.body!)).toMatchObject({ id: 'codeberg', type: 'gitea', host: 'codeberg.org' })
  })

  it('asks for what is missing, and says why the host refused in its own words', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await addForm()
    await click(advancedOfForge())
    await settle(() => document.querySelector('[data-testid="forge-add-form"]') !== null, 'the form')
    await click(save())
    await settle(() => text().includes(tf.admin.needFields), 'the hint')
    expect(m.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/providers')).toBe(false)
    await type(field(tf.admin.host), 'gitlab.acme.example')
    await type(field(tf.admin.id), 'x')
    await type(field(tf.admin.clientId), 'c')
    await type(field(tf.admin.clientSecret), 'wrong')
    m.fx.fail('POST', '/api/admin/providers', 400, { code: 'invalid', reason: 'client_rejected' }, { times: 1 })
    await click(save())
    await settle(() => text().includes(tf.admin.errors.reasons.client_rejected), 'the client refusal')
    m.fx.fail('POST', '/api/admin/providers', 400, { code: 'invalid', reason: 'host_not_public' }, { times: 1 })
    await click(save())
    await settle(() => text().includes(tf.admin.errors.reasons.host_not_public), 'the public-address refusal')
    m.fx.fail('POST', '/api/admin/providers', 400, { code: 'invalid', reason: 'host_unreachable' }, { times: 1 })
    await click(save())
    await settle(() => text().includes(tf.admin.errors.reasons.host_unreachable), 'the unreachable host')
    // The form is still there with what was typed, and nothing was saved.
    expect(field(tf.admin.id).value).toBe('x')
    expect(text()).not.toContain(tf.admin.usage(0, 0))
  })

  it('edits a host: the name and a new secret, and a refused secret is not kept', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void forgeHost(d) },
    })
    await openLine('forge:gitlab-acme')
    await replace(tf.admin.name)
    await replace(tf.admin.clientSecret)
    await type(field(tf.admin.name), 'Renamed')
    await type(field(tf.admin.clientSecret), 'wrong')
    m.fx.fail(
      'PATCH',
      '/api/admin/providers/gitlab-acme',
      400,
      { code: 'invalid', reason: 'client_rejected' },
      { times: 1 },
    )
    await click(save())
    await settle(() => text().includes(tf.admin.errors.reasons.client_rejected), 'the refusal')
    await type(field(tf.admin.clientSecret), 'a-new-secret')
    await click(save())
    await settle(() => text().includes('Renamed') && button(tf.admin.save) === undefined, 'the saved card')
    const patches = m.requests.filter((r) => r.method === 'PATCH' && r.url === '/api/admin/providers/gitlab-acme')
    expect(patches.map((r) => JSON.parse(r.body!))).toEqual([
      { name: 'Renamed', clientSecret: 'wrong' },
      { name: 'Renamed', clientSecret: 'a-new-secret' },
    ])
    expect(text()).not.toContain('a-new-secret')
  })

  it('checks a host again and removes it, but not while people are connected', async () => {
    m = await mount(adminRoutes, {
      entries: ['/admin/storage/connections'],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void forgeHost(d) },
    })
    await openLine('forge:gitlab-acme')
    await settle(() => button(tf.admin.check) !== undefined, 'the card')
    await click(button(tf.admin.check))
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/providers/gitlab-acme/check'),
      'the check',
    )
    // Someone connects: the host cannot be removed.
    connectForge(m.fx.data, 'gitlab-acme', 'tang-fg')
    await m.qc.invalidateQueries()
    await settle(() => text().includes(tf.admin.usage(0, 1)), 'the connection counted')
    await chooseFrom(tg.admin.more, tf.admin.remove)
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(tf.admin.removeBlocked(0, 1))
    expect(button(tf.admin.remove, dialog()!)!.disabled).toBe(true)
    await click(button(tf.admin.cancel, dialog()!))
    await settle(() => dialog() === null, 'the dialog closing')
    // When nobody is connected it goes.
    m.fx.call('DELETE', '/api/account/links/link-gitlab-acme/repos')
    await m.qc.invalidateQueries()
    await settle(() => text().includes(tf.admin.usage(0, 0)), 'the count back to none')
  })
})

describe('the connected accounts of the account page', () => {
  async function open(entry = '/settings/connections') {
    m = await mount(settingsRoutes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void forgeHost(d) },
      entries: [entry],
    })
    await settle(() => panel() !== null, 'the settings')
  }
  // What connecting takes is in the dialog that "Connect" opens.
  const asking = () => document.querySelector<HTMLElement>('[data-connecting]')!
  const askToConnect = async () => {
    await settle(() => panel()!.querySelector('[data-connect]') !== null, 'the button')
    await click(panel()!.querySelector<HTMLElement>('[data-connect]'))
    await settle(() => asking() !== null, 'the dialog')
  }
  const connect = async (extra: Parameters<typeof connectForge>[3] = {}) => {
    connectForge(m!.fx.data, 'gitlab-acme', 'tang-fg', extra)
    await m!.qc.invalidateQueries()
  }

  it('has a row for the host, in its own name, with one button to connect and no installation words', async () => {
    await open()
    await settle(() => panel()!.textContent!.includes('Acme GitLab'), 'the row')
    // Not connected, the row is the name and one button.
    expect(panel()!.textContent).not.toContain(tsg.connect.title('Acme GitLab'))
    await askToConnect()
    // The first connection is a guide; the plain button is under "Advanced".
    expect(asking().textContent).toContain(tsg.connect.ready.title('Acme GitLab'))
    await click(button(tgd.advanced, asking()))
    expect(asking().textContent).toContain(tf.account.notConnected('Acme GitLab'))
    expect(button(tf.account.connect('Acme GitLab'), asking())).toBeTruthy()
    expect(button(tg.account.authorizeOnly, asking())).toBeUndefined()
    expect(asking().textContent).not.toContain('GitHub')
    expect(asking().textContent).not.toContain('App')
  })

  it('starts connecting without the installation flag, and says where to come back to', async () => {
    await open()
    await askToConnect()
    await settle(() => button(tgd.advanced, asking()) !== undefined, 'the guide')
    await click(button(tgd.advanced, asking()))
    await click(button(tf.account.connect('Acme GitLab'), asking()))
    await settle(() => m!.requests.some((r) => r.url === '/api/account/links/gitlab-acme/start'), 'the request')
    const req = m!.requests.find((r) => r.url === '/api/account/links/gitlab-acme/start')!
    // No installation page to go through: the flag is left out.
    expect(JSON.parse(req.body!)).toEqual({ purpose: 'repos', return: '/settings/connections' })
  })

  it('guides the first connection: sign in on the host, then allow, with the button on the last step', async () => {
    await open()
    await askToConnect()
    await settle(() => asking().querySelector('li[aria-current="step"]') !== null, 'the guide')
    const step = () => asking().querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.connect.ready.title('Acme GitLab'))
    expect(button(tf.account.connect('Acme GitLab'), asking())).toBeUndefined()
    await click(button(tgd.next, asking()))
    expect(step().textContent).toContain(tsg.connect.allow.title('Acme GitLab'))
    await click(button(tf.account.connect('Acme GitLab'), asking()))
    await settle(() => m!.requests.some((r) => r.url === '/api/account/links/gitlab-acme/start'), 'the request')
    expect(JSON.parse(m!.requests.find((r) => r.url === '/api/account/links/gitlab-acme/start')!.body!)).toEqual({
      purpose: 'repos',
      return: '/settings/connections',
    })
  })

  it('shows a connection and disconnects it, with the host named in the words', async () => {
    await open()
    await connect()
    await settle(() => panel()!.textContent!.includes('tang-fg'), 'the connection')
    expect(panel()!.textContent).not.toContain(tg.account.needsInstallBody)
    await click(button(tg.account.disconnect, panel()!))
    await settle(() => dialog() !== null, 'the confirmation')
    expect(dialog()!.textContent).toContain(tf.account.disconnectTitle('Acme GitLab'))
    await click(button(tg.account.disconnectConfirm, dialog()!))
    await settle(
      () => m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/account/links/link-gitlab-acme/repos'),
      'the request',
    )
  })

  it('warns when the connected account is an administrator of the host, and only then', async () => {
    await open()
    await connect()
    await settle(() => panel()!.textContent!.includes('tang-fg'), 'the connection')
    expect(panel()!.textContent).not.toContain(tf.account.adminTitle)
    await connect({ admin: true })
    await settle(() => panel()!.textContent!.includes(tf.account.adminTitle), 'the warning')
    expect(panel()!.textContent).toContain(tf.account.adminBody('Acme GitLab'))
    expect(document.querySelector('[role="alert"]')).toBeTruthy()
  })

  it('shows an expired connection with the words of its host and offers to connect again', async () => {
    await open()
    await connect({ expired: true })
    await settle(() => panel()!.textContent!.includes(tf.account.expiredBody('Acme GitLab')), 'the notice')
    expect(button(tg.account.reconnect, panel()!)).toBeTruthy()
  })

  it('explains a failed attempt in the words of the host it was for, once', async () => {
    await open('/settings/connections?provider=gitlab-acme&connection_error=account_in_use')
    await settle(
      () => panel()!.textContent!.includes(tf.account.errors.account_in_use('Acme GitLab')),
      'the explanation',
    )
    expect(panel()!.textContent).toContain(tf.account.failed('Acme GitLab'))
    expect(panel()!.textContent).not.toContain('GitHub')
  })

  it('offers the host as a place to store a new space, by what it can do', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return <NewSpaceDialog open={open} onOpenChange={setOpen} onCreated={() => {}} />
    }
    m = await mount(<Harness />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void forgeHost(d) },
      entries: ['/'],
    })
    await settle(() => text().includes(tg.newSpace.whereSync('Acme GitLab')), 'the option')
    expect(text()).not.toContain(tg.newSpace.whereSync('GitHub'))
  })
})
