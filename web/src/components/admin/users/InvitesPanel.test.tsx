// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { t } from '@/i18n'
import { asPhone, chooseChip, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '../AdminGate'

// The invitations page: a list with a role chip, the state of each as a dot, and Revoke only under "⋯".

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const invite = (d: FixtureData, id: string, role: 'member' | 'viewer', hours: number) =>
  d.admin.invites.push({
    id,
    role,
    created: new Date().toISOString(),
    expires: new Date(Date.now() + hours * 3_600_000).toISOString(),
    createdBy: d.auth.users[0]!.id,
    tenant: '0000000000',
  })

async function open() {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          invite(d, 'inv_a', 'member', 100)
          invite(d, 'inv_b', 'viewer', 5)
        },
      },
      entries: () => ['/admin/users/invites'],
    },
  )
  await settle(() => document.querySelectorAll('[data-invite]').length === 2, 'the invitations')
}
const row = (id: string) => document.querySelector<HTMLElement>(`[data-invite="${id}"]`)!

describe('the invitations list', () => {
  it('shows each as a dot with its state, and the one near its end as a warning', async () => {
    await open()
    expect(row('inv_a').querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('info')
    const soon = row('inv_b').querySelector('[data-slot="status-dot"]')!
    expect(soon.getAttribute('data-tone')).toBe('warning')
    expect(soon.textContent).toBe(tc.lists.invites.soon)
  })

  it('filters by role with a chip', async () => {
    await open()
    await chooseChip('role', t.roles.viewer)
    expect(document.querySelectorAll('[data-invite]')).toHaveLength(1)
    expect(row('inv_b')).not.toBeNull()
  })

  it('keeps Revoke under the row menu, never as a visible button', async () => {
    await open()
    // The row's only button is the menu's; "Revoke" is not a word on the row until the menu is open.
    expect(row('inv_a').querySelectorAll('button')).toHaveLength(1)
    expect(row('inv_a').textContent).not.toContain(t.users.revoke)
    await click(row('inv_a').querySelector(`button[aria-label^="${t.users.revoke}"]`))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === t.users.revoke))
    await settle(() => document.querySelectorAll('[data-invite]').length === 1, 'it is gone')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/invites/inv_a')).toBe(true)
  })

  it('is a stack of cards on a phone, with the state and a menu', async () => {
    const back = asPhone()
    try {
      await m?.unmount()
      m = undefined
      m = await mount(
        <SidebarProvider>
          <Routes>
            <Route path="/admin/*" element={<AdminGate />} />
          </Routes>
        </SidebarProvider>,
        {
          signIn: true,
          fixtures: { mode: 'accounts', data: (d) => invite(d, 'inv_a', 'member', 100) },
          entries: () => ['/admin/users/invites'],
        },
      )
      await settle(() => document.querySelectorAll('[data-slot="data-cards"] li[data-row]').length === 1, 'the card')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = document.querySelector('[data-slot="data-cards"] li[data-row]')!
      expect(card.querySelector('[data-slot="status-dot"]')).not.toBeNull()
      expect(card.querySelector(`button[aria-label^="${t.users.revoke}"]`)).not.toBeNull()
    } finally {
      back()
    }
  })
})
