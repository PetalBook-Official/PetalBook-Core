// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { newHost } from '@/api/fixtures/routes/hosts'
import { SidebarProvider } from '@/components/ui/sidebar'
import { content } from '@/i18n'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { tdom } from '@/i18n/domains'
import { thost } from '@/i18n/hosts'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// An organization's own addresses (5.14), in its console (Settings, Hosts): the address the site gives it first and
// read only, its own domains with their state, the DNS to set (the TXT record shown once, with copy buttons), "Check
// now", removal after a question for a verified host, and the refusals the server gives.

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

const at = '2026-11-20T08:00:00Z'
const soon = '2099-01-01T00:00:00Z'
let tenant = ''
let other = ''
// Set to keep the next adds on their way until it settles.
let held: Promise<unknown> | null = null
async function open(scene?: (d: FixtureData, tenantId: string) => void, base = 'notes.example.test') {
  await m?.unmount()
  held = null
  m = await mount(routes, {
    signIn: true,
    delay: (method, url) => (method === 'POST' && url === '/api/admin/tenant/hosts' && held) || 0,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        d.admin.hostBase = base
        d.admin.serverHost = base ? `app.${base}` : ''
        tenant = addTenant(d, 'acme', 'Acme').id
        other = addTenant(d, 'globex', 'Globex').id
        scene?.(d, tenant)
      },
    },
    entries: () => [`/admin/t/${tenant}/settings/hosts`],
  })
  await settle(() => document.querySelector('[data-slot="tenant-hosts"]') !== null, 'the panel')
}
const card = (host: string) => document.querySelector<HTMLElement>(`[data-slot="host"][data-host="${host}"]`)
const buttonIn = (root: ParentNode | null, label: string) =>
  ([...(root?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null) as HTMLButtonElement | null
const form = () => document.querySelector<HTMLElement>('[data-slot="host-add"]')!
const opener = () => document.querySelector<HTMLButtonElement>('[data-add="host"]')!
const dialog = () => form().closest<HTMLElement>('[role="dialog"]')!
const ask = async () => {
  if (form()) return
  await click(opener())
  await settle(() => form() !== null, 'the dialog')
}
const add = async (host: string) => {
  await ask()
  await type(form().querySelector('input')!, host)
  await click(buttonIn(dialog(), thost.add.submit))
}
const refusal = (code: string) => {
  const table = (content === 'en-US' ? apiErrorsEn : apiErrorsZhCN) as Record<string, unknown>
  return table[code] as string
}
const adds = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/admin/tenant/hosts').length
const alertText = (root: ParentNode | null) => root?.querySelector('[role="alert"]')?.textContent ?? ''

describe("an organization's own addresses", () => {
  it('has one button on the line of the list, and asks for the domain in a dialog', async () => {
    await open()
    expect(document.querySelector('[data-slot="tenant-hosts"] input')).toBeNull()
    expect(opener().parentElement!.querySelector('h4')!.textContent).toBe(thost.own)
    await ask()
    await settle(() => document.activeElement === form().querySelector('input'), 'focus in the field')
    await add('docs.acme.example')
    await settle(() => form() === null, 'the dialog closes')
    expect(card('docs.acme.example')).not.toBeNull()
    await settle(() => document.activeElement === opener(), 'focus back on the button')
  })

  it('keeps what was typed when refused, and cannot be closed while the request is out', async () => {
    await open()
    m!.fx.fail('POST', '/api/admin/tenant/hosts', 500, { code: 'internal' }, { times: 1 })
    await add('docs.acme.example')
    await settle(() => alertText(form()) !== '', 'the failure')
    expect(form().querySelector('input')!.value).toBe('docs.acme.example')
    let release: () => void = () => {}
    held = new Promise<void>((r) => (release = r))
    await click(buttonIn(dialog(), thost.add.submit))
    await press(form().querySelector('input')!, 'Escape')
    expect(form()).not.toBeNull()
    expect(buttonIn(dialog(), tdom.remove.cancel)!.disabled).toBe(true)
    await act(async () => release())
    await settle(() => form() === null, 'the dialog closes')
    expect(card('docs.acme.example')).not.toBeNull()
  })

  it("lists the site's address first and read only, then its own hosts with their state", async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [
        {
          ...newHost('docs.acme.example', at, soon),
          state: 'verified',
          verifiedAt: at,
          url: 'https://docs.acme.example',
        },
        newHost('wiki.acme.example', at, soon),
        { ...newHost('old.acme.example', at, soon), state: 'missing', verifiedAt: at, missingSince: at },
      ]
    })
    expect(document.body.textContent).toContain(thost.tab)
    const slug = document.querySelector('[data-slot="host-slug"]')!
    expect(slug.getAttribute('data-host')).toBe('acme.notes.example.test')
    expect(slug.textContent).toContain(thost.slug.badge)
    expect(slug.querySelector('button')).toBeNull()
    // The site's row stands before the list of its own.
    const list = document.querySelector('[data-slot="hosts"]')!
    expect(slug.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const state = (h: string) => card(h)!.querySelector('[data-slot="host-state"]')!.getAttribute('data-state')
    expect(['docs.acme.example', 'wiki.acme.example', 'old.acme.example'].map(state)).toEqual([
      'verified',
      'unverified',
      'missing',
    ])
    expect(card('docs.acme.example')!.querySelector('a')!.getAttribute('href')).toBe('https://docs.acme.example')
    // What is not verified says how to point it at the server; a verified one needs nothing.
    expect(card('docs.acme.example')!.querySelector('[data-slot="host-dns"]')).toBeNull()
    expect(card('wiki.acme.example')!.querySelector('[data-record="cname"]')!.textContent).toContain(
      'app.notes.example.test',
    )
    // The console reads in the organization's scope.
    const read = m!.requests.find((r) => r.url === '/api/admin/tenant/hosts')!
    expect(read.scope).toBe(`tenant:${tenant}`)
  })

  it('is still there without the site giving a host and with no host of its own', async () => {
    await open(undefined, '')
    expect(document.querySelector('[data-slot="host-slug"]')).toBeNull()
    expect(document.querySelector('[data-slot="hosts-empty"]')).not.toBeNull()
    expect(opener()).not.toBeNull()
    // A host can be added all the same, and with no server host there is no CNAME value to show, only the words.
    await add('docs.acme.example')
    await settle(() => card('docs.acme.example') !== null, 'the host')
    expect(card('docs.acme.example')!.querySelector('[data-record="cname"] [data-slot="record-text"]')).toBeNull()
  })

  it('adds a host and shows its TXT record once, with copy buttons, then only the name of the record', async () => {
    await open()
    await add('docs.acme.example')
    await settle(() => card('docs.acme.example')?.querySelector('[data-record="txt"] code') != null, 'the records')
    const c = card('docs.acme.example')!
    const texts = [...c.querySelectorAll('[data-slot="record-text"]')].map((x) => x.textContent)
    expect(texts[0]).toBe('app.notes.example.test')
    expect(texts[1]).toBe('_petalbook-host.docs.acme.example')
    expect(texts[2]).toMatch(/^petalbook-host=[a-z2-7]{26}$/)
    expect(c.querySelectorAll(`button[aria-label^="${tdom.records.copy('').trim().slice(0, 2)}"]`).length).toBe(3)
    expect(c.querySelector('[data-slot="host-code-once"]')!.textContent).toBe(thost.dns.shownOnce)
    expect(c.querySelector('[data-slot="host-state"]')!.getAttribute('data-state')).toBe('unverified')
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/tenant/hosts')).toBe(true)
    // Checking does not bring the code back, and the page keeps showing it while it is open.
    await click(buttonIn(c, tdom.check.now))
    await settle(() => c.querySelector('[data-slot="host-check"]') !== null, 'the check')
    expect(c.querySelector('[data-slot="host-code-once"]')).not.toBeNull()
    // The page opened again has no code to show: the name of the record, and what to do when it is lost.
    await m!.unmount()
    await open((d, id) => {
      d.admin.hosts[id] = [newHost('docs.acme.example', at, soon)]
    })
    const again = card('docs.acme.example')!
    expect(again.querySelector('[data-slot="host-code-once"]')).toBeNull()
    expect(again.querySelector('[data-slot="host-code-hidden"]')!.textContent).toBe(thost.dns.lostCode)
    expect([...again.querySelectorAll('[data-slot="record-text"]')].map((x) => x.textContent)).toContain(
      '_petalbook-host.docs.acme.example',
    )
  })

  it('says when the code has expired and offers no check', async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [{ ...newHost('late.acme.example', at, at), codeExpired: true }]
    })
    const c = card('late.acme.example')!
    expect(c.querySelector('[data-slot="host-code"]')!.textContent).toBe(thost.dns.expired)
    expect(buttonIn(c, tdom.check.now)!.disabled).toBe(true)
  })

  it('"Check now" verifies a host whose record is there, then waits a minute', async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [newHost('wiki.acme.example', at, soon), newHost('none.acme.example', at, soon)]
      d.admin.publishedHosts.push('wiki.acme.example')
    })
    await click(buttonIn(card('none.acme.example'), tdom.check.now))
    await settle(() => card('none.acme.example')!.querySelector('[data-slot="host-check"]') !== null, 'the answer')
    expect(card('none.acme.example')!.querySelector('[data-slot="host-check"]')!.getAttribute('data-result')).toBe(
      'missing',
    )
    expect(card('none.acme.example')!.querySelector('[data-slot="host-state"]')!.getAttribute('data-state')).toBe(
      'unverified',
    )
    await click(buttonIn(card('wiki.acme.example'), tdom.check.now))
    await settle(
      () =>
        card('wiki.acme.example')!.querySelector('[data-slot="host-state"]')!.getAttribute('data-state') === 'verified',
      'verified',
    )
    const posts = m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/check')).map((r) => r.url)
    expect(posts).toEqual([
      '/api/admin/tenant/hosts/none.acme.example/check',
      '/api/admin/tenant/hosts/wiki.acme.example/check',
    ])
    const b = card('wiki.acme.example')!.querySelector<HTMLButtonElement>('[data-slot="check-now"]')!
    expect(b.disabled).toBe(true)
    expect(b.textContent).toMatch(/\d/)
  })

  it('asks before it removes a verified host, and removes an unverified one at once', async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [
        { ...newHost('docs.acme.example', at, soon), state: 'verified', verifiedAt: at },
        newHost('wiki.acme.example', at, soon),
      ]
    })
    const dlg = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
    const removes = () => m!.requests.filter((r) => r.method === 'DELETE').map((r) => r.url)
    await click(buttonIn(card('docs.acme.example'), thost.remove.label('docs.acme.example')))
    await settle(() => dlg() !== null, 'the question')
    expect(dlg()!.textContent).toContain(thost.remove.verifiedBody)
    await click(buttonIn(dlg(), tdom.remove.cancel))
    await settle(() => dlg() === null, 'the question closes')
    expect(removes()).toEqual([])
    expect(card('docs.acme.example')).not.toBeNull()
    await click(buttonIn(card('docs.acme.example'), thost.remove.label('docs.acme.example')))
    await settle(() => dlg() !== null, 'the question again')
    await click(buttonIn(dlg(), thost.remove.action))
    await settle(() => card('docs.acme.example') === null, 'removed')
    expect(removes()).toEqual(['/api/admin/tenant/hosts/docs.acme.example'])
    // An unverified one has nothing to stop: no question.
    await click(buttonIn(card('wiki.acme.example'), thost.remove.label('wiki.acme.example')))
    await settle(() => card('wiki.acme.example') === null, 'removed at once')
    expect(dlg()).toBeNull()
    expect(m!.fx.data.admin.hosts[tenant]).toEqual([])
  })

  it('tells that another organization holds the host (host_taken) and that it is added already (host_exists)', async () => {
    await open((d, id) => {
      d.admin.hosts[other] = [newHost('shared.example', at, soon)]
      d.admin.hosts[id] = [newHost('mine.acme.example', at, soon)]
    })
    await add('shared.example')
    await settle(() => alertText(form()) !== '', 'the refusal')
    expect(alertText(form())).toBe(refusal('host_taken'))
    expect(card('shared.example')).toBeNull()
    // One of the server's own is refused the same way.
    await add('app.notes.example.test')
    await settle(() => adds() === 2 && alertText(form()) === refusal('host_taken'), 'refused again')
    await add('mine.acme.example')
    await settle(() => adds() === 3, 'a third request')
    await settle(() => alertText(form()) === refusal('host_exists'), 'host_exists')
  })

  it('tells that an organization has at most five hosts (host_limit), and offers no more once it has them', async () => {
    await open()
    m!.fx.fail('POST', '/api/admin/tenant/hosts', 409, { code: 'host_limit' }, { times: 1 })
    await add('sixth.acme.example')
    await settle(() => alertText(form()) === refusal('host_limit'), 'the refusal')
    await m!.unmount()
    await open((d, id) => {
      d.admin.hosts[id] = ['a', 'b', 'c', 'd', 'e'].map((n) => newHost(`${n}.acme.example`, at, soon))
    })
    expect(opener().getAttribute('aria-disabled')).toBe('true')
    await click(opener())
    expect(form()).toBeNull()
    expect(document.querySelector('[data-slot="hosts-full"]')!.textContent).toBe(thost.add.full(5))
  })

  it('takes "checked a moment ago" (rate_limited) as a wait read from Retry-After', async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [newHost('slow.acme.example', at, soon)]
    })
    m!.fx.fail(
      'POST',
      '/api/admin/tenant/hosts/:host/check',
      429,
      { code: 'rate_limited' },
      { headers: { 'Retry-After': '42' }, times: 1 },
    )
    await click(buttonIn(card('slow.acme.example'), tdom.check.now))
    await settle(() => card('slow.acme.example')!.textContent!.includes(tdom.check.again(42)), 'the countdown')
    expect(card('slow.acme.example')!.textContent).toContain(thost.check.tooSoon)
    expect(card('slow.acme.example')!.querySelector('[role="alert"]')).toBeNull()
  })

  it('tells that the code has run out (host_code_expired) when the server says so', async () => {
    await open((d, id) => {
      d.admin.hosts[id] = [newHost('late.acme.example', at, soon)]
    })
    m!.fx.fail('POST', '/api/admin/tenant/hosts/:host/check', 409, { code: 'host_code_expired' }, { times: 1 })
    await click(buttonIn(card('late.acme.example'), tdom.check.now))
    await settle(() => alertText(card('late.acme.example')) === refusal('host_code_expired'), 'the refusal')
  })

  it("is not offered to someone who may not write the organization's settings", async () => {
    await m?.unmount()
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
          d.auth.users[0].permissions = d.auth.users[0].permissions!.filter((k) => k !== 'tenant.settings.write')
        },
      },
      entries: () => [`/admin/t/${tenant}/settings`],
    })
    await settle(() => document.querySelector('nav[aria-label] a[href$="/settings/general"]') !== null, 'the tabs')
    expect(document.querySelector('a[href$="/settings/hosts"]')).toBeNull()
  })
})
