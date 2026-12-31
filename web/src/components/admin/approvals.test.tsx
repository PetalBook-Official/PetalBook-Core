// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { ApprovalRec } from '@/api/fixtures/data/safeguards'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tsg } from '@/i18n/safeguards'
import {
  asPhone,
  chooseChip,
  click,
  installDomShims,
  menuOf,
  mount,
  pickFromMenu,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { AdminGate } from './AdminGate'

// The approvals list (5.14 part 4): the requests another administrator made that wait for the signed-in one, as a tab
// of the users section: who asked, about whom, why, until when; Approve and Deny; the empty state; the count.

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
const waiting = (id: string, over: Partial<ApprovalRec> = {}): ApprovalRec => ({
  id,
  kind: 'view_as',
  tenant: { id: '0000000000', name: 'Default' },
  requester: { id: 'u2', name: 'Olive' },
  subject: { id: 'u3', name: 'Dave' },
  reason: 'Support ticket 12',
  created: Date.now() - 3_600_000,
  expires: Date.now() + 20 * 3_600_000,
  state: 'pending',
  key: 'u3',
  ...over,
})

async function open(scene?: (d: FixtureData) => void, path = '/admin/users/approvals') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: () => [path],
  })
}
const list = () => document.querySelector('[data-slot="approvals"]')
const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="approval"]')]
const tab = () =>
  [...document.querySelectorAll('nav a')].find((a) => a.textContent?.startsWith(tc.tabs.users.approvals)) ?? null
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null

describe('the approvals list', () => {
  it('shows who asked, about whom, why and until when, with the kind of request', async () => {
    await open((d) => {
      d.admin.safeguards.approvals.push(
        waiting('ap_A'),
        waiting('ap_B', { kind: 'export', reason: '', requester: { id: 'u4', name: 'Pam' }, created: Date.now() }),
      )
    })
    await settle(() => items().length === 2, 'the requests')
    const [a, b] = items()
    expect(a.textContent).toContain(tsg.approvals.kinds.view_as)
    expect(a.textContent).toContain('Olive')
    expect(a.textContent).toContain('Dave')
    expect(a.textContent).toContain('Support ticket 12')
    expect(a.textContent).toContain('Default')
    expect(b.textContent).toContain(tsg.approvals.kinds.export)
    expect(b.textContent).not.toContain(tsg.approvals.reason(''))
    expect(list()!.closest('main, body')!.textContent).toContain(tsg.approvals.count(2))
  })

  it('shows what an export would hold: the spaces by name, the recycled ones, and whether the history goes', async () => {
    await open((d) => {
      d.admin.safeguards.approvals.push(
        waiting('ap_A'),
        waiting('ap_B', {
          kind: 'export',
          export: {
            spaces: [
              { id: 's1', name: 'Handbook' },
              { id: 's2', name: 'Roadmap' },
            ],
            items: [{ id: 'i1', name: 'Old wiki' }],
            history: true,
          },
        }),
        waiting('ap_C', {
          kind: 'export',
          export: { spaces: [{ id: 's1', name: 'Handbook' }], items: [], history: false },
        }),
      )
    })
    await settle(() => items().length === 3, 'the requests')
    const [a, b, c] = items()
    expect(a.querySelector('[data-slot="approval-export"]')).toBeNull()
    const text = b.querySelector('[data-slot="approval-export"]')!.textContent!
    for (const name of ['Handbook', 'Roadmap', 'Old wiki']) expect(text).toContain(name)
    expect(text).toContain(tsg.approvals.history)
    const plain = c.querySelector('[data-slot="approval-export"]')!.textContent!
    expect(plain).toContain('Handbook')
    expect(plain).not.toContain(tsg.approvals.history)
  })

  it('says so when nothing waits', async () => {
    await open()
    await settle(() => document.querySelector('[data-slot="approvals-empty"]') !== null, 'the empty state')
    expect(document.body.textContent).toContain(tsg.approvals.empty)
  })

  it('does not list a request of the signed-in administrator', async () => {
    await open((d) =>
      d.admin.safeguards.approvals.push(waiting('ap_MINE', { requester: { id: d.auth.users[0]!.id, name: 'me' } })),
    )
    await settle(() => document.querySelector('[data-slot="approvals-empty"]') !== null, 'the empty state')
  })

  it('approves from the row menu and takes the request off the list', async () => {
    await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A'), waiting('ap_B', { reason: 'second' })))
    await settle(() => items().length === 2, 'the requests')
    await pickFromMenu(items()[0], tsg.approvals.approve)
    await settle(() => items().length === 1, 'the list shorter')
    const sent = m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/admin/approvals/ap_A')
    expect(sent.map((r) => JSON.parse(r.body!))).toEqual([{ approve: true }])
    expect(m!.fx.data.admin.safeguards.approvals[0].state).toBe('approved')
    expect(items()[0].textContent).toContain('second')
  })

  it('denies only after the question is answered', async () => {
    await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A')))
    await settle(() => items().length === 1, 'the request')
    await pickFromMenu(items()[0], tsg.approvals.denyAsk)
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/approvals/ap_A')).toBe(false)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(button(tsg.approvals.deny, document.querySelector('[role="alertdialog"]')!))
    await settle(() => items().length === 0, 'the list empty')
    expect(m!.fx.data.admin.safeguards.approvals[0].state).toBe('denied')
  })

  it('says it is not waiting any more when somebody decided it first, and reads the list again', async () => {
    await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A')))
    await settle(() => items().length === 1, 'the request')
    m!.fx.data.admin.safeguards.approvals[0].state = 'approved'
    await pickFromMenu(items()[0], tsg.approvals.approve)
    await settle(() => document.querySelector('[data-slot="approvals-empty"]') !== null, 'the list read again')
  })
})

describe('the approvals list as a list', () => {
  it('has no decision as a visible button: both are under the row menu, and denying asks first', async () => {
    await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A')))
    await settle(() => items().length === 1, 'the request')
    expect(button(tsg.approvals.approve, items()[0])).toBeNull()
    expect(button(tsg.approvals.denyAsk, items()[0])).toBeNull()
    expect(items()[0].querySelectorAll('button')).toHaveLength(1)
    expect(await menuOf(items()[0])).toEqual([tsg.approvals.approve, tsg.approvals.denyAsk])
    expect(m!.requests.some((r) => r.method === 'POST' && r.url.startsWith('/api/admin/approvals'))).toBe(false)
  })

  it('narrows by kind with a chip and by person with the search', async () => {
    await open((d) =>
      d.admin.safeguards.approvals.push(
        waiting('ap_A'),
        waiting('ap_B', { kind: 'export', requester: { id: 'u4', name: 'Pam' } }),
      ),
    )
    await settle(() => items().length === 2, 'the requests')
    await chooseChip('kind', tsg.approvals.kinds.export)
    expect(items()).toHaveLength(1)
    expect(items()[0].textContent).toContain('Pam')
    await chooseChip('kind', tc.lists.approvals.kindAll)
    await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'olive')
    await settle(() => items().length === 1 && items()[0].textContent!.includes('Olive'), 'the search')
  })

  it('shows a request that lapses within a day with a warning dot', async () => {
    await open((d) =>
      d.admin.safeguards.approvals.push(waiting('ap_A'), waiting('ap_B', { expires: Date.now() + 5 * 86_400_000 })),
    )
    await settle(() => items().length === 2, 'the requests')
    expect(items()[0].querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('warning')
    expect(items()[1].querySelector('[data-slot="status-dot"]')).toBeNull()
  })

  it('shows a long reason in full, in the table and on a card, and the soon word beside the dot', async () => {
    const long = 'Customer asked for this export because of a legal hold on ticket 12, see the thread of Monday'
    await open((d) =>
      d.admin.safeguards.approvals.push(waiting('ap_A', { reason: long, expires: Date.now() + 3_600_000 })),
    )
    await settle(() => items().length === 1, 'the request')
    const reason = [...items()[0].querySelectorAll<HTMLElement>('div')].find(
      (e) => e.textContent === tsg.approvals.reason(long),
    )!
    expect(reason.className).not.toContain('truncate')
    expect(items()[0].textContent).toContain(tc.lists.approvals.soon('').trim())
  })

  it('shows a long reason in full on a phone card too', async () => {
    const long = 'Customer asked for this export because of a legal hold on ticket 12, see the thread of Monday'
    const back = asPhone()
    try {
      await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A', { reason: long })))
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the card')
      const card = document.querySelector<HTMLElement>('[data-slot="data-cards"] li[data-row]')!
      const line = [...card.querySelectorAll<HTMLElement>('div')].find(
        (e) => e.textContent === tsg.approvals.reason(long),
      )!
      expect(line.className).not.toContain('truncate')
    } finally {
      back()
    }
  })

  it('is stacked cards on a phone, with the menu on each', async () => {
    const back = asPhone()
    try {
      await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A')))
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the card')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = document.querySelector<HTMLElement>('[data-slot="data-cards"] li[data-row]')!
      expect(card.textContent).toContain('Olive')
      expect(await menuOf(card)).toEqual([tsg.approvals.approve, tsg.approvals.denyAsk])
    } finally {
      back()
    }
  })
})

describe('the Approvals tab', () => {
  it('is in the users section, with the number waiting', async () => {
    await open((d) => d.admin.safeguards.approvals.push(waiting('ap_A'), waiting('ap_B')), '/admin/users')
    await settle(() => tab() !== null, 'the tab')
    await settle(() => tab()!.textContent === `${tc.tabs.users.approvals} (2)`, 'the count')
  })

  it('is there without a number when nothing waits, and not at all for someone who may decide neither kind', async () => {
    await open(undefined, '/admin/users')
    await settle(() => tab() !== null, 'the tab')
    expect(tab()!.textContent).toBe(tc.tabs.users.approvals)
    await m!.unmount()
    m = undefined
    await open((d) => {
      const me = d.auth.users[0]!
      me.permissions = (me.permissions ?? []).filter((k) => k !== 'tenant.users.viewAs' && k !== 'tenant.data.export')
    }, '/admin/users')
    await settle(() => document.querySelector('a[href="/admin/users/invites"]') !== null, 'the users page')
    expect(tab()).toBeNull()
  })
})
