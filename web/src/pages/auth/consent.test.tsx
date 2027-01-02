// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureServer } from '@/api/fixtures/server'
import type { ConsentRec } from '@/api/fixtures/data/model'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant } from '@/testing/adminScene'
import { oa } from '@/i18n/oauth'
import { ttp } from '@/i18n/thirdParty'
import ConsentPage from './ConsentPage'

// The page an MCP client sends the person to, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const leave = vi.fn<(url: string) => void>()
beforeEach(() => leave.mockReset())

const routes = (
  <Routes>
    <Route path="/oauth/consent" element={<ConsentPage leave={leave} />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label) ?? null
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
const decisions = () =>
  m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/oauth/consent').map((r) => JSON.parse(r.body!))

// An authorization request the client made: what the page asks the server about it. The server's answer to the
// decision (where the browser goes next) is declared by the test, with `answers`.
interface Start {
  clientName?: string
  clientId?: string
  redirectUri?: string
  scopes?: ('read' | 'write')[]
}
function startAuthorization(fx: FixtureServer, start: Start = {}): string {
  const req = `req-${fx.data.counter++}`
  const redirect = new URL(start.redirectUri ?? 'http://localhost:7777/callback')
  const client = new URL(start.clientId ?? 'http://localhost:7777/')
  const info: ConsentRec = {
    client: { name: start.clientName ?? 'Notes helper', id: client.href, host: client.host },
    redirectHost: redirect.host,
    punycode: redirect.host.includes('xn--'),
    scopes: start.scopes ?? ['read', 'write'],
    spaces: fx.data.spaces.map((x) => ({
      id: x.info.id,
      name: x.info.name,
      permissions: x.info.permissions,
      personal: x.info.personal,
      canExport: x.info.canExport !== false,
    })),
    user: { id: fx.data.auth.users[0].id, name: MOCK_ADMIN.name },
  }
  fx.data.auth.consents[req] = info
  return req
}
// What the server does with the decision: the address the browser is sent to.
const answers = (to: string) => m!.fx.reply('POST', '/api/oauth/consent', { redirect: to })
const ALLOWED = 'http://localhost:7777/callback?code=c0de&state=st4te&iss=https%3A%2F%2Fnotes.example.com'
const DENIED = 'http://localhost:7777/callback?error=access_denied&state=st4te'

// The policy of the site, as the server would hold it.
const policy = (values: Record<string, unknown>, more?: (d: FixtureData) => void) => (d: FixtureData) => {
  for (const [key, value] of Object.entries(values))
    d.admin.settings.find((s) => s.key === key)!.site.value = value as never
  more?.(d)
}
const openUnder = async (data: (d: FixtureData) => void) => {
  m = await mount(routes, {
    entries: (server) => [`/oauth/consent?req=${startAuthorization(server)}`],
    signIn: true,
    fixtures: { mode: 'accounts', data },
  })
}

const open = async (start: Start = {}, entry?: string) => {
  m = await mount(routes, {
    entries: (server) => [entry ?? `/oauth/consent?req=${startAuthorization(server, start)}`],
    signIn: true,
    fixtures: { mode: 'accounts' },
  })
}

describe('the consent page', () => {
  it('says who asks and where the answer goes, and starts with the personal space ticked', async () => {
    await open({ clientName: 'Notes helper', redirectUri: 'http://localhost:7777/callback' })
    await settle(() => text().includes('Notes helper'), 'the page')
    expect(document.querySelector('h1')!.textContent).toBe(oa.consent.titleFor('Notes helper'))
    expect(text()).toContain(oa.consent.unknown)
    expect(document.querySelector('[data-slot="consent-client"]')!.textContent).toContain('localhost:7777')
    expect(boxes()).toHaveLength(1)
    expect(boxes()[0].checked).toBe(true)
    expect(document.querySelector('[data-slot="punycode"]')).toBeNull()
    // Read is chosen to start with, and write is offered because it was asked for.
    expect(document.querySelector<HTMLSelectElement>('#consent-access')!.value).toBe('read')
    expect(text()).toContain(oa.consent.intro(MOCK_ADMIN.name ?? MOCK_ADMIN.username))
  })

  it('allows with the spaces and the access chosen, and goes to the address the server built', async () => {
    await open()
    answers(ALLOWED)
    await settle(() => boxes().length === 1, 'the page')
    await type(document.querySelector<HTMLSelectElement>('#consent-access')!, 'write')
    await click(button(oa.consent.allow))
    await settle(() => leave.mock.calls.length === 1, 'the way out')
    const d = decisions()
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ approve: true, access: 'write' })
    expect(d[0].spaces).toHaveLength(1)
    const to = new URL(leave.mock.calls[0][0])
    expect(to.origin + to.pathname).toBe('http://localhost:7777/callback')
    expect(to.searchParams.get('code')).toBe('c0de')
    expect(to.searchParams.get('state')).toBe('st4te')
    // It cannot be sent twice.
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true)
    expect(text()).toContain(oa.consent.going)
  })

  it('asks for a space before it allows anything', async () => {
    await open()
    await settle(() => boxes().length === 1, 'the page')
    await click(boxes()[0])
    await click(button(oa.consent.allow))
    expect(text()).toContain(oa.consent.spaceRequired)
    expect(decisions()).toEqual([])
    expect(leave).not.toHaveBeenCalled()
  })

  it('denies, and the client is told so', async () => {
    await open()
    answers(DENIED)
    await settle(() => boxes().length === 1, 'the page')
    await click(button(oa.consent.deny))
    await settle(() => leave.mock.calls.length === 1, 'the way out')
    expect(decisions()).toEqual([{ req: expect.any(String), approve: false }])
    const to = new URL(leave.mock.calls[0][0])
    expect(to.searchParams.get('error')).toBe('access_denied')
    expect(to.searchParams.get('code')).toBeNull()
  })

  it('offers no write when only read was asked for', async () => {
    await open({ scopes: ['read'] })
    answers(ALLOWED)
    await settle(() => boxes().length === 1, 'the page')
    expect(document.querySelector('#consent-access')).toBeNull()
    expect(text()).toContain(oa.consent.readOnlyAsked)
    await click(button(oa.consent.allow))
    await settle(() => leave.mock.calls.length === 1, 'the way out')
    expect(decisions()[0]).toMatchObject({ approve: true, access: 'read' })
  })

  it('warns of a punycode address and shows the host of a metadata document client', async () => {
    await open({ redirectUri: 'https://xn--e1afmkfd.example/cb', clientId: 'https://app.example/client.json' })
    await settle(() => document.querySelector('[data-slot="punycode"]') !== null, 'the warning')
    expect(document.querySelector('[data-slot="punycode"]')!.textContent).toBe(oa.consent.punycode)
    expect(document.querySelector('[data-slot="consent-client"]')!.textContent).toContain('app.example')
  })

  it('lists the spaces the person is in, and a name that is hostile or long is only text', async () => {
    const hostile = '<img src=x onerror=alert(1)>'.padEnd(90, 'x')
    m = await mount(routes, {
      entries: (server) => {
        sharedSpace(server.data, 'editor', 'Team')
        return [`/oauth/consent?req=${startAuthorization(server, { clientName: hostile })}`]
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    answers(ALLOWED)
    await settle(() => boxes().length === 2, 'both spaces')
    expect(
      boxes()
        .map((b) => b.checked)
        .sort(),
    ).toEqual([false, true]) // only the personal one is ticked
    expect(text()).toContain('Team')
    expect(text()).toContain(hostile)
    expect(document.querySelector('img[src="x"]')).toBeNull()
    // Ticking the shared space too, and allowing, names both.
    await click(boxes().find((b) => !b.checked))
    await click(button(oa.consent.allow))
    await settle(() => decisions().length === 1, 'the answer')
    expect(decisions()[0].spaces).toHaveLength(2)
  })

  it('shows a few spaces until all are asked for, with what is ticked kept, and No stands before Yes', async () => {
    m = await mount(routes, {
      entries: (server) => {
        for (let i = 0; i < 12; i++) sharedSpace(server.data, 'editor', `Team ${i}`)
        return [`/oauth/consent?req=${startAuthorization(server)}`]
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => boxes().length === 3, 'the first three')
    expect(boxes()[0].checked).toBe(true) // the person's own comes first
    await click(boxes()[1])
    await click(button(oa.consent.allSpaces(13)))
    await settle(() => boxes().length === 13, 'all of them')
    expect(boxes().filter((b) => b.checked)).toHaveLength(2)
    expect(document.querySelector('[data-slot="list-search"]')).not.toBeNull()
    const order = [...document.querySelectorAll('form button')].map((b) => b.textContent)
    expect(order.slice(-2)).toEqual([oa.consent.deny, oa.consent.allow])
  })

  it('says a request that is gone or never was is gone, without asking anything else', async () => {
    await open({}, '/oauth/consent?req=nope')
    await settle(() => text().includes(oa.consent.expired), 'the message')
    expect(boxes()).toHaveLength(0)
    await m!.unmount()
    m = await mount(routes, { entries: ['/oauth/consent'], signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => text().includes(oa.consent.expired), 'the message')
    expect(m.requests.filter((r) => r.url.startsWith('/api/oauth/consent'))).toEqual([])
  })

  it('holds a phone: one narrow column, and what can be long breaks', async () => {
    await open({ clientName: 'n'.repeat(100) })
    await settle(() => boxes().length === 1, 'the page')
    expect(document.querySelector('[data-slot="auth-card"]')!.className).toMatch(/max-w-\[26rem\]/)
    const form = document.querySelector('form')!
    expect(form.className).toMatch(/min-w-0/)
    expect(form.className).toMatch(/flex-col/)
    const addresses = [...document.querySelectorAll('[data-slot="consent-client"] dd')]
    expect(addresses.length).toBeGreaterThan(0)
    for (const dd of addresses) expect(dd.className).toMatch(/break-all/)
    for (const b of [button(oa.consent.allow)!, button(oa.consent.deny)!])
      expect(b.className).not.toMatch(/(?:^|\s)w-full/)
  })

  describe('with organizations', () => {
    // The person is in Acme and Globex, each with a space; the personal home has their own.
    const twoOrganizations = (d: FixtureData) => {
      for (const [slug, name, space] of [
        ['acme', 'Acme', 'Acme 手册'],
        ['globex', 'Globex', 'Globex 公告'],
      ] as const) {
        const org = addTenant(d, slug, name)
        d.admin.members[org.id] = [
          {
            userId: d.auth.users[0].id,
            role: 'admin',
            via: 'created',
            state: 'active',
            emergency: false,
            joined: '2026-11-01T09:00:00Z',
          },
        ]
        sharedSpace(d, 'owner', space).tenant = org.id
      }
    }
    const openIn = async () => {
      m = await mount(routes, {
        entries: (server) => [`/oauth/consent?req=${startAuthorization(server)}`],
        signIn: true,
        fixtures: { mode: 'accounts', data: twoOrganizations },
      })
    }
    const tenantSelect = () => document.querySelector<HTMLSelectElement>('#consent-tenant')
    const names = () => [...document.querySelectorAll('fieldset li')].map((li) => li.textContent)

    it('asks which one the grant is bound to, and offers only its spaces', async () => {
      await openIn()
      await settle(() => tenantSelect() !== null, 'the choice')
      // Where the person acts to start with (the first organization), and the places they may choose.
      const globex = m!.fx.data.admin.tenants.find((x) => x.slug === 'globex')!
      expect([...tenantSelect()!.options].map((o) => o.textContent)).toEqual([oa.consent.tenantHome, 'Acme', 'Globex'])
      expect(names()).toEqual(['Acme 手册'])
      await type(tenantSelect()!, globex.id)
      expect(names()).toEqual(['Globex 公告'])
      // Nothing is ticked to start with in an organization (there is no personal space there); a space is asked for.
      await click(button(oa.consent.allow))
      expect(text()).toContain(oa.consent.spaceRequired)
      await click(boxes()[0])
      answers(ALLOWED)
      await click(button(oa.consent.allow))
      await settle(() => leave.mock.calls.length === 1, 'the way out')
      const sent = decisions()[0]
      expect(sent).toMatchObject({ approve: true, tenant: globex.id })
      expect(sent.spaces).toEqual([m!.fx.data.spaces.find((x) => x.info.name === 'Globex 公告')!.info.id])
    })

    it('the personal home has the personal spaces, ticked to start with', async () => {
      await openIn()
      await settle(() => tenantSelect() !== null, 'the choice')
      await type(tenantSelect()!, '0000000000')
      expect(boxes().some((b) => b.checked)).toBe(true)
      expect(names().join()).not.toContain('Acme')
    })
  })

  it('shows a space the person may not export as not to be chosen, and says so when none is left', async () => {
    m = await mount(routes, {
      entries: (server) => {
        const req = startAuthorization(server)
        for (const s of server.data.auth.consents[req].spaces) s.canExport = false
        return [`/oauth/consent?req=${req}`]
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => boxes().length > 0, 'the page')
    expect(boxes().every((b) => b.disabled && !b.checked)).toBe(true)
    expect(text()).toContain(oa.consent.noExport)
    expect(text()).toContain(oa.consent.noneExport)
    expect(button(oa.consent.allow)!.disabled).toBe(true)
  })

  it('leaves a space that may not be exported out of what it sends, and names one refused since', async () => {
    let kept = ''
    let other = ''
    m = await mount(routes, {
      entries: (server) => {
        const req = startAuthorization(server)
        const spaces = server.data.auth.consents[req].spaces
        kept = spaces[0].name
        spaces.push({ ...spaces[0], id: 'closed', name: 'Closed', canExport: false })
        other = spaces[0].id
        return [`/oauth/consent?req=${req}`]
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => boxes().length === 2, 'the page')
    expect(boxes().map((b) => [b.disabled, b.checked])).toEqual([
      [false, true],
      [true, false],
    ])
    expect(text()).toContain(oa.consent.noExport)
    expect(text()).not.toContain(oa.consent.noneExport)
    m.fx.fail('POST', '/api/oauth/consent', 403, { code: 'export_forbidden', space: other })
    await click(button(oa.consent.allow))
    await settle(() => text().includes(oa.consent.notExportable(kept)), 'the refusal')
    expect(decisions()[0].spaces).toEqual([other])
    expect(leave).not.toHaveBeenCalled()
  })

  it('shows writing as not to be chosen, with the reason, and sends reading', async () => {
    await openUnder(policy({ 'thirdParty.access': 'read', 'thirdParty.maxDays': 30 }))
    await settle(() => boxes().length > 0, 'the page')
    const write = document.querySelector<HTMLOptionElement>('#consent-access option[value="write"]')!
    expect(write.disabled).toBe(true)
    expect(text()).toContain(ttp.consent.reasons.third_party_read)
    expect(text()).toContain(ttp.consent.lasts(30))
    answers(ALLOWED)
    await click(button(oa.consent.allow))
    await settle(() => leave.mock.calls.length === 1, 'the way out')
    expect(decisions()[0].access).toBe('read')
  })

  it('shows a space that takes no third-party apps, with the reason', async () => {
    await openUnder((d) => void (d.area.spaceThirdParty[d.spaces[0]!.info.id] = 'off'))
    await settle(() => boxes().length > 0, 'the page')
    expect(boxes()[0]!.disabled).toBe(true)
    expect(text()).toContain(ttp.consent.reasons.third_party_off)
    expect(text()).toContain(ttp.consent.nothing)
    expect(button(oa.consent.allow)!.disabled).toBe(true)
  })

  it('says in one sentence that an app is not allowed, and offers only the way back', async () => {
    await openUnder(policy({ 'thirdParty.apps': { mode: 'listed', allow: [], block: [] } }))
    await settle(() => text().includes(ttp.consent.notAllowed), 'the sentence')
    // The heading says it too: it asks nothing.
    const name = document.querySelector('h1')!.textContent!
    expect(name).not.toContain('?')
    expect(name).toBe(ttp.consent.cannot('Notes helper'))
    expect(document.querySelector('h1')!.nextElementSibling!.textContent).toBe(ttp.consent.notAllowed)
    expect(text().split(ttp.consent.notAllowed)).toHaveLength(2)
    expect(boxes()).toHaveLength(0)
    expect(document.querySelectorAll('select')).toHaveLength(0)
    expect(button(oa.consent.allow)).toBeNull()
    answers(DENIED)
    await click(button(ttp.consent.back))
    await settle(() => leave.mock.calls.length === 1, 'the way out')
    expect(leave).toHaveBeenCalledWith(DENIED)
    expect(decisions()[0]).toMatchObject({ approve: false })
  })
})
