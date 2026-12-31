// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { JoinRequest } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tdom } from '@/i18n/domains'
import { asPhone, chooseChip, click, installDomShims, menuOf, mount, settle, type FxMounted } from '@/testing/harness'
import { addTenant, ownRule, setSite, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// Approving new members (5.14): an organization's list of requests to join is there whenever its domains are on or its
// registration.approval is, and not when neither is; the site's own list (the personal home's requests) is a page of
// the site console only while the site's registration.approval is on.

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
const waiting = (id: string, username: string): JoinRequest => ({
  id,
  username,
  name: username,
  email: `${username}@example.test`,
  domain: '',
  state: 'pending',
  created: '2026-12-02T08:00:00Z',
  expires: '2027-01-01T08:00:00Z',
  decidedAt: null,
  decidedBy: null,
  user: null,
})

let tenant = ''
async function open(path: (id: string) => string, scene?: (d: FixtureData, tenantId: string) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        tenant = addTenant(d, 'acme', 'Acme').id
        scene?.(d, tenant)
      },
    },
    entries: () => [path(tenant)],
  })
}
const requestsList = () => document.querySelector('[data-slot="join-requests"]')
const signin = () => document.querySelector('[data-slot="tenant-signin"]')
const sectionOf = (id: string) => document.getElementById(`join-requests-${id}`)

describe("an organization's requests to join", () => {
  it('are listed with approval on and the domains off', async () => {
    await open(
      (id) => `/admin/tenants/${id}/signin`,
      (d, id) => {
        setSite(d, 'features.domains', false)
        ownRule(d, id, 'registration.approval', { value: true })
        d.admin.joinRequests[id] = [waiting('01JRWAIT01', 'bob')]
      },
    )
    await settle(() => document.querySelector('[data-slot="join-request"]') !== null, 'the requests')
    expect(requestsList()!.textContent).toContain('bob')
    expect(sectionOf(tenant)!.textContent).toContain(tdom.requests.title)
  })

  it('are listed, empty, with approval on and nobody waiting', async () => {
    await open(
      (id) => `/admin/tenants/${id}/signin`,
      (d, id) => {
        setSite(d, 'features.domains', false)
        ownRule(d, id, 'registration.approval', { value: true })
      },
    )
    await settle(() => document.querySelector('[data-slot="join-requests-empty"]') !== null, 'the empty list')
  })

  it('are not shown with approval off and the domains off', async () => {
    await open(
      (id) => `/admin/tenants/${id}/signin`,
      (d, id) => {
        setSite(d, 'features.domains', false)
        d.admin.joinRequests[id] = [waiting('01JRWAIT01', 'bob')]
      },
    )
    await settle(() => signin() !== null && m!.requests.some((r) => r.url.endsWith('/settings')), 'the page')
    await new Promise((r) => setTimeout(r, 100))
    expect(sectionOf(tenant)).toBeNull()
    expect(m!.requests.some((r) => r.url.includes('/join-requests'))).toBe(false)
  })

  it('are still there with the domains on', async () => {
    await open(
      (id) => `/admin/tenants/${id}/signin`,
      (d, id) => void (d.admin.joinRequests[id] = [waiting('01JRWAIT01', 'bob')]),
    )
    await settle(() => requestsList() !== null, 'the requests')
  })
})

describe("the site's requests to join", () => {
  const tab = () =>
    [...document.querySelectorAll('a')].find((a) => a.textContent?.trim() === tc.tabs.users.requests) ?? null

  it('are a page of the users section while the site holds new members for approval', async () => {
    await open(
      () => '/admin/users',
      (d) => {
        setSite(d, 'registration.approval', true)
        d.admin.joinRequests['0000000000'] = [waiting('01JRHOME001', 'dana')]
      },
    )
    await settle(() => tab() !== null, 'the tab')
    await click(tab())
    await settle(() => document.querySelector('[data-slot="join-request"]') !== null, 'the list')
    expect(requestsList()!.textContent).toContain('dana')
    expect(m!.requests.some((r) => r.url.startsWith('/api/admin/tenants/0000000000/join-requests'))).toBe(true)
  })

  it('open by their address while the approval is on', async () => {
    await open(
      () => '/admin/users/requests',
      (d) => {
        setSite(d, 'registration.approval', true)
        d.admin.joinRequests['0000000000'] = [waiting('01JRHOME001', 'dana')]
      },
    )
    await settle(() => requestsList() !== null, 'the list')
  })

  it('are no page while the approval is off', async () => {
    await open(() => '/admin/users')
    await settle(() => document.querySelector('a[href="/admin/users/invites"]') !== null, 'the tabs')
    expect(tab()).toBeNull()
  })

  it('cannot be opened by address while the approval is off', async () => {
    await open(() => '/admin/users/requests')
    await settle(() => document.querySelector('a[href="/admin/users/invites"]') !== null, 'the users page')
    expect(requestsList()).toBeNull()
  })
})

describe('the requests to join as a list', () => {
  const site = (d: FixtureData) => {
    setSite(d, 'registration.approval', true)
    d.admin.joinRequests['0000000000'] = [
      waiting('01JRHOME001', 'dana'),
      { ...waiting('01JRHOME002', 'eli'), state: 'denied', decidedAt: '2026-12-03T08:00:00Z', decidedBy: null },
    ]
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="join-request"]')]

  it('shows what waits, a chip adds the decided ones, and each state is a dot in its own tone', async () => {
    await open(() => '/admin/users/requests', site)
    await settle(() => rows().length === 1, 'the waiting one')
    expect(rows()[0].querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('warning')
    await chooseChip('show', tdom.requests.showAll)
    await settle(() => rows().length === 2, 'both')
    const eli = rows().find((r) => r.textContent!.includes('eli'))!
    expect(eli.querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('danger')
    // A decided request has nothing left to decide: no menu.
    expect(eli.querySelector('button[aria-haspopup="menu"]')).toBeNull()
  })

  it('keeps the decisions under the row menu, with no button of their own', async () => {
    await open(() => '/admin/users/requests', site)
    await settle(() => rows().length === 1, 'the waiting one')
    expect([...rows()[0].querySelectorAll('button')]).toHaveLength(1)
    expect(await menuOf(rows()[0])).toEqual([tdom.requests.approve, tdom.requests.denyAsk])
  })

  it('is stacked cards on a phone', async () => {
    const back = asPhone()
    try {
      await open(() => '/admin/users/requests', site)
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the card')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = document.querySelector<HTMLElement>('[data-slot="data-cards"] li[data-row]')!
      expect(card.textContent).toContain('dana')
      expect(card.querySelector('[data-slot="status-dot"]')).not.toBeNull()
      expect(await menuOf(card)).toEqual([tdom.requests.approve, tdom.requests.denyAsk])
    } finally {
      back()
    }
  })
})
