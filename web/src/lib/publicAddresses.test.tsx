// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { AdminGate } from '@/components/admin/AdminGate'
import { InvitesPanel } from '@/components/admin/users/InvitesPanel'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import type { FixtureData } from '@/api/fixtures/data/model'
import { useMcpEndpoint } from '@/lib/mcpEndpoint'
import { leadsElsewhere, publicOrigin, usePublicPageAddress } from '@/lib/publicAddress'
import { tp } from '@/i18n/people'
import { tt } from '@/i18n/tenants'
import { t } from '@/i18n'
import { adoptCurrentTenantId } from '@/lib/currentTenant'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { APP_PAGES, pageAt } from '@/testing/pageAddress'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// What a person copies to give to someone else is on the server's public address, wherever the page itself is.

const SERVER = 'https://notes.example.com'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let back: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  back?.()
  back = undefined
  scene = undefined
  adoptCurrentTenantId(null)
})

// What a test adds to the server's data.
let scene: ((d: FixtureData) => void) | undefined
const server = (d: FixtureData) => {
  d.auth.publicUrl = SERVER
  scene?.(d)
}
// The tab acts in an organization that has a host of its own.
function inAcme(d: FixtureData) {
  const org = addTenant(d, 'acme', 'Acme')
  const member = {
    userId: d.auth.users[0]!.id,
    role: 'admin',
    via: 'created',
    state: 'active',
    emergency: false,
  } as const
  d.admin.members[org.id] = [{ ...member, joined: '2026-11-01T09:00:00Z' }]
  d.auth.tenantHosts[org.id] = 'acme.example'
  adoptCurrentTenantId(org.id)
}
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null
const dialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!

function clipboard() {
  const write = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
  return write
}

async function invites() {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<InvitesPanel />} />
      </Routes>
    </SidebarProvider>,
    { entries: ['/admin/users/invites'], signIn: true, fixtures: { mode: 'accounts', data: server } },
  )
  await settle(() => button(tp.add) !== null, 'the add button')
  await click(button(tp.add))
  await settle(() => document.querySelector('[role="dialog"]') !== null, 'the dialog')
}

async function inviteByHand(): Promise<string> {
  await invites()
  await click(button(t.users.createInvite, dialog()))
  await settle(() => dialog().textContent!.includes(t.users.linkTitle), 'the link')
  const input = () => [...dialog().querySelectorAll('input')].find((i) => i.value.includes('/invite#'))
  await settle(() => input() !== undefined, 'the address')
  return input()!.value
}

async function inviteByFile(): Promise<string> {
  await invites()
  const write = clipboard()
  await click([...dialog().querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabCsv))
  await type(dialog().querySelector<HTMLTextAreaElement>('textarea')!, 'email,role\nnew@example.test,member')
  // The check, then the run, as the server answers them without mail: the link is handed over.
  const invited = { row: 1, user: 'new@example.test', status: 'invited' as const }
  const answer = { summary: { invited: 1 }, mail: { configured: false, sender: '' as const } }
  m!.fx.reply('POST', '/api/admin/members/batch', { dryRun: true, results: [invited], ...answer }, { times: 1 })
  await click(button(tp.csv.check, dialog()))
  await settle(() => button(tp.csv.apply(1), dialog()) !== null, 'the check')
  const results = [{ ...invited, mail: 'none' as const, token: 'invite-token-1' }]
  m!.fx.reply('POST', '/api/admin/members/batch', { dryRun: false, results, ...answer }, { times: 1 })
  await click(button(tp.csv.apply(1), dialog()))
  await settle(() => button(tp.csv.copyLink, dialog()) !== null, 'the link')
  await click(button(tp.csv.copyLink, dialog()))
  return write.mock.calls[0]![0]
}

async function inviteForOrganization(): Promise<string> {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      entries: ['/admin/tenants'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          server(d)
          tenancyOn(d)
        },
      },
    },
  )
  await settle(() => button(tt.list.create) !== null, 'the page')
  await click(button(tt.list.create))
  await settle(() => document.querySelector('[role="dialog"]') !== null, 'the form')
  const inputs = dialog().querySelectorAll<HTMLInputElement>('input')
  await type(inputs[0]!, 'Initech')
  await type(inputs[1]!, 'initech')
  await type(inputs[2]!, 'wu')
  await click(button(tt.list.create, dialog()))
  await settle(() => document.querySelector('[data-slot="tenant-invite"] code') !== null, 'the invite')
  await settle(() => document.querySelector('[data-slot="tenant-invite"] code')!.textContent !== '', 'the address')
  return document.querySelector('[data-slot="tenant-invite"] code')!.textContent!
}

async function publishingPreview(): Promise<string> {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    { entries: ['/settings/publishing'], signIn: true, fixtures: { mode: 'accounts', data: server } },
  )
  const help = () => document.querySelector('[data-slot="settings-dialog"]')?.textContent ?? ''
  await settle(() => document.querySelector('#publishing-site') !== null, 'the publishing panel')
  // The name of the address is asked for once public pages are on.
  await click(document.querySelector<HTMLElement>('#publishing-site'))
  await settle(() => document.querySelector('#publishing-slug') !== null, 'the name')
  await settle(() => help().includes(`${SERVER}/p/name/`), 'the address')
  return help()
}

function Endpoint() {
  const e = useMcpEndpoint(true)
  return e.pending ? null : <output data-configured={e.configured}>{e.address}</output>
}

// As in an app, where the server's discovery document is not carried to the page.
async function mcpAddress(): Promise<string> {
  m = await mount(<Endpoint />, {
    signIn: true,
    fixtures: { mode: 'accounts', data: server },
  })
  m.fx.fail('GET', '/.well-known/oauth-protected-resource/mcp', 404, { code: 'not_found' })
  await act(async () => void (await m!.qc.resetQueries({ queryKey: ['mcp'] })))
  await settle(() => /^https:.*\/mcp$/.test(document.querySelector('output')?.textContent ?? ''), 'the address')
  return document.querySelector('output')!.textContent!
}

describe.each(APP_PAGES)('with the page at %s', (page) => {
  beforeEach(() => void (back = pageAt(page)))

  it('an invitation made by hand', async () => {
    expect(await inviteByHand()).toMatch(new RegExp(`^${SERVER}/invite#`))
  })
  it('an invitation from a file', async () => {
    expect(await inviteByFile()).toMatch(new RegExp(`^${SERVER}/invite#`))
  })
  it("a new organization's first invitation", async () => {
    expect(await inviteForOrganization()).toMatch(new RegExp(`^${SERVER}/invite#`))
  })
  it("the public pages' address before it has a name", async () => {
    expect(await publishingPreview()).toContain(`${SERVER}/p/name/`)
  })
  it('the MCP address', async () => {
    expect(await mcpAddress()).toBe(`${SERVER}/mcp`)
    expect(document.querySelector('output')!.dataset.configured).toBe('true')
  })
})

// An organization's host takes the invitations of that organization only, and the server's MCP endpoint names itself by
// the server's own address, whichever host it is asked on.
describe('in an app, with the tab in an organization that has a host of its own', () => {
  beforeEach(() => {
    back = pageAt(APP_PAGES[0]!)
    scene = inAcme
  })

  it("a new organization's first invitation is on the server's address", async () => {
    expect(await inviteForOrganization()).toMatch(new RegExp(`^${SERVER}/invite#`))
  })
  it("an invitation made by hand is on the server's address", async () => {
    expect(await inviteByHand()).toMatch(new RegExp(`^${SERVER}/invite#`))
  })
  it("the MCP address is the server's", async () => {
    expect(await mcpAddress()).toBe(`${SERVER}/mcp`)
  })
  it('the page being looked at is on its host', async () => {
    function Here() {
      return <output>{usePublicPageAddress()}</output>
    }
    m = await mount(<Here />, { signIn: true, fixtures: { mode: 'accounts', data: server } })
    await settle(() => document.querySelector('output')!.textContent === 'https://acme.example/', 'the address')
  })
})

describe('in an app, with a server that has no public address', () => {
  beforeEach(() => {
    back = pageAt(APP_PAGES[0]!)
    scene = (d) => void (d.auth.publicUrl = '')
  })

  it('an invitation made by hand says why there is no link', async () => {
    await invites()
    await click(button(t.users.createInvite, dialog()))
    await settle(() => dialog().textContent!.includes(t.users.noAddress), 'the reason')
    expect(button(t.users.copy, dialog())).toBeNull()
  })
})

describe('the page being looked at, for another person', () => {
  // jsdom cannot move within an address of an app's own scheme, so the page starts there.
  it('is on the server', async () => {
    back = pageAt('petalbook://app/s/x/p/y/print?a=1#b')
    function Here() {
      return <output>{usePublicPageAddress()}</output>
    }
    m = await mount(<Here />, { signIn: true, fixtures: { mode: 'accounts', data: server } })
    await settle(() => document.querySelector('output')!.textContent !== '', 'the address')
    expect(document.querySelector('output')!.textContent).toBe(`${SERVER}/s/x/p/y/print?a=1#b`)
  })

  it("is on the organization's host when the tab acts in one that has it", () => {
    back = pageAt('petalbook://app/')
    expect(publicOrigin(SERVER, 'acme.example')).toBe('https://acme.example')
    expect(publicOrigin(SERVER)).toBe(SERVER)
    expect(publicOrigin(undefined, 'acme.example')).toBeNull()
  })

  it("is the browser's own, whatever the server and the organization say", () => {
    expect(publicOrigin(SERVER, 'acme.example')).toBe(window.location.origin)
  })
})

describe('in a browser', () => {
  it("is the page's own address, and /api/meta is not asked for it", async () => {
    expect(await inviteByHand()).toMatch(new RegExp(`^${window.location.origin}/invite#`))
    expect(m!.requests.filter((r) => r.url === '/api/meta')).toHaveLength(0)
  })
})

describe('the questions about /mcp', () => {
  it('say which client asks, as every request of the person’s server does', async () => {
    m = await mount(<Endpoint />, { signIn: true, fixtures: { mode: 'accounts', data: server } })
    await settle(() => document.querySelector('output') !== null, 'the answers')
    const asked = vi.spyOn(globalThis, 'fetch')
    await act(async () => void (await m!.qc.resetQueries({ queryKey: ['mcp'] })))
    await settle(() => asked.mock.calls.length >= 2, 'both asked')
    for (const path of ['/.well-known/oauth-protected-resource/mcp', '/mcp']) {
      const call = asked.mock.calls.find(([url]) => url === path)!
      expect(new Headers(call[1]?.headers).get('PetalBook-Client')).toMatch(/^web\//)
    }
    asked.mockRestore()
  })
})

describe('leadsElsewhere', () => {
  it('knows the own address, and does not throw at one that is still being typed', () => {
    expect(leadsElsewhere('/settings')).toBe(false)
    expect(leadsElsewhere('https://github.com/new')).toBe(true)
    expect(leadsElsewhere('mailto:ann@example.com')).toBe(true)
    for (const typed of ['https://my host/x', 'https://git.example.com:99999/x'])
      expect(leadsElsewhere(typed)).toBe(true)
  })
})
