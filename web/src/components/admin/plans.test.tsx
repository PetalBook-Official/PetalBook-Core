// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { newDomain } from '@/api/fixtures/routes/admin'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tdom } from '@/i18n/domains'
import { tt } from '@/i18n/tenants'
import { tc } from '@/i18n/console'
import {
  asPhone,
  click,
  installDomShims,
  menuOf,
  mount,
  pickFromMenu,
  settle,
  type,
  type FxMounted,
  openTenantPage,
} from '@/testing/harness'
import { pickRule, openRows } from '@/testing/settingsPage'
import { addPlan, addTenant, ownRule, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The plans page (list, make, edit a plan's rules, the cap a limit must have), the plan of a tenant with the
// confirmation that lists the manual rules a change clears, and the site settings grouped by key prefix, against the
// fixture server. A plan that is in use, and the rules a change of plan clears, are the server's answers: a test says
// them with `fx.fail` and `fx.reply`.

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
const tp = tt.plans
const tx = tt.rules
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null
const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const writes = (method: string, url: string) =>
  m!.requests.filter((r) => r.method === method && r.url === url).map((r) => JSON.parse(r.body ?? 'null'))

async function open(
  path: string,
  scene: (d: FixtureData) => void = () => {},
  delay?: (method: string, url: string) => number,
) {
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        scene(d)
      },
    },
    entries: [path],
  })
}
describe('the plans page', () => {
  it('lists the plans, makes one, and opens it', async () => {
    await open('/admin/tenants/plans', (d) => void addPlan(d, 'team', 'Team'))
    await settle(() => document.querySelector('[data-plan="team"]') !== null, 'the list')
    expect(document.body.textContent).toContain('Team')
    await click(button(tp.create))
    await settle(() => dlg() !== null, 'the dialog')
    const inputs = dlg().querySelectorAll<HTMLInputElement>('input')
    await type(inputs[0], 'Business')
    await type(inputs[1], 'business')
    await click(button(tp.create, dlg()))
    await settle(() => document.querySelector('[data-slot="plan-detail"][data-plan="business"]') !== null, 'its page')
    expect(writes('POST', '/api/admin/plans')[0]).toMatchObject({ slug: 'business', name: 'Business' })
  })

  it('needs a maximum or a lock for a limit a tenant also sets, before anything is sent', async () => {
    await open('/admin/tenants/plans', (d) => void addPlan(d, 'team', 'Team'))
    await settle(() => document.querySelector('[data-plan="team"]') !== null, 'the list')
    await click(button(tp.manageFor('Team')))
    await settle(() => button(tp.addRule) !== null, 'the plan')
    await click(button(tp.addRule))
    await settle(() => dlg()?.querySelector('#plan-rule-key') !== null, 'the picker')
    await type(dlg().querySelector<HTMLSelectElement>('#plan-rule-key')!, 'registration.perHour')
    await settle(() => dlg().querySelector('#rule-value') !== null, 'the value')
    await type(dlg().querySelector<HTMLInputElement>('#rule-value')!, '20')
    // The form proposes a restriction; asking for no rule at all is what the server would refuse.
    await pickRule(dlg(), 'allow')
    await click(button(tx.save, dlg()))
    await settle(() => dlg().textContent!.includes(tx.needsCap), 'the refusal')
    expect(writes('PATCH', '/api/admin/plans/team')).toHaveLength(0)
    // A lock caps it.
    await pickRule(dlg(), 'lock')
    await click(button(tx.save, dlg()))
    await settle(() => document.querySelector('[role="dialog"]') === null, 'saved')
    expect(writes('PATCH', '/api/admin/plans/team')[0]).toEqual({
      rules: { 'registration.perHour': { value: 20, lower: { mode: 'lock' } } },
    })
    await settle(() => document.querySelector('[data-key="registration.perHour"]') !== null, 'the rule in the list')
    // Taking it out sends null for the key.
    await pickFromMenu(document.querySelector('[data-key="registration.perHour"]'), tp.removeAsk)
    // It leaves every tenant on the plan, so it asks first, naming the setting and the tenants.
    await settle(() => document.querySelector('[data-slot="rule-remove"]') !== null, 'the confirmation')
    expect(dlg().textContent).toContain(tp.removeTitle(tt.settings.names['registration.perHour']))
    expect(dlg().textContent).toContain(tp.removeHelp(0))
    expect(button(tp.remove, dlg())!.querySelector('svg')).toBeNull()
    expect(writes('PATCH', '/api/admin/plans/team')).toHaveLength(1)
    await click(button(tp.cancel, dlg()))
    await settle(() => document.querySelector('[data-slot="rule-remove"]') === null, 'canceled')
    expect(writes('PATCH', '/api/admin/plans/team')).toHaveLength(1)
    await pickFromMenu(document.querySelector('[data-key="registration.perHour"]'), tp.removeAsk)
    await settle(() => document.querySelector('[data-slot="rule-remove"]') !== null, 'asked again')
    await click(button(tp.remove, dlg()))
    await settle(() => document.querySelector('[data-key="registration.perHour"]') === null, 'removed')
    expect(writes('PATCH', '/api/admin/plans/team')[1]).toEqual({ rules: { 'registration.perHour': null } })
  })

  it('has one icon in a plan row, and deleting is under the menu, asking first', async () => {
    await open('/admin/tenants/plans', (d) => void addPlan(d, 'team', 'Team'))
    await settle(() => document.querySelector('[data-plan="team"]') !== null, 'the list')
    const row = document.querySelector<HTMLElement>('[data-plan="team"]')!
    expect([...row.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      tp.manageFor('Team'),
      tc.lists.plans.pickLabel('Team'),
    ])
    expect(await menuOf(row)).toEqual([tp.deleteAsk])
    expect(writes('DELETE', '/api/admin/plans/team')).toHaveLength(0)
    await pickFromMenu(row, tp.deleteAsk)
    await settle(() => dlg() !== null, 'the question')
    expect(writes('DELETE', '/api/admin/plans/team')).toHaveLength(0)
  })

  it('searches the plans and is stacked cards on a phone, a tap opening the plan', async () => {
    const back = asPhone()
    try {
      await open('/admin/tenants/plans', (d) => {
        addPlan(d, 'team', 'Team')
        addPlan(d, 'solo', 'Solo')
      })
      await settle(() => document.querySelectorAll('[data-slot="data-cards"] li[data-row]').length === 2, 'the cards')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'sol')
      await settle(() => document.querySelectorAll('[data-slot="data-cards"] li[data-row]').length === 1, 'one match')
      await click(document.querySelector('[data-slot="data-cards"] li[data-row] button'))
      await settle(() => document.querySelector('[data-slot="plan-detail"][data-plan="solo"]') !== null, 'its page')
    } finally {
      back()
    }
  })

  it("draws a plan's rule that cannot be edited here as plain text on a phone, not as a button", async () => {
    const back = asPhone()
    try {
      await open('/admin/tenants/plans', (d) =>
        addPlan(d, 'team', 'Team', {
          rules: {
            'registration.perHour': { value: 20, lower: { mode: 'lock' } },
            'registration.domains': { value: ['a.example'], lower: { mode: 'lock' } },
          },
        }),
      )
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row] button') !== null, 'the plans')
      await click(document.querySelector('[data-slot="data-cards"] li[data-row] button'))
      await settle(
        () => document.querySelector('[data-slot="plan-detail"] [data-key="registration.perHour"]') !== null,
        'rules',
      )
      const card = (k: string) => document.querySelector<HTMLElement>(`[data-slot="data-cards"] [data-key="${k}"]`)!
      expect(card('registration.perHour').querySelector(':scope > button:not([aria-haspopup])')).not.toBeNull()
      // The kinds come with the settings, a moment after the rules.
      await settle(
        () => card('registration.domains').querySelector(':scope > button:not([aria-haspopup])') === null,
        'the rule drawn as text',
      )
    } finally {
      back()
    }
  })

  it('refuses a plan a tenant still uses, with the count', async () => {
    await open('/admin/tenants/plans', (d) => {
      addPlan(d, 'team', 'Team')
      d.admin.tenants[0].plan = { slug: 'team', name: 'Team' }
    })
    // The server refuses to delete a plan a tenant has, and counts them.
    m!.fx.fail('DELETE', '/api/admin/plans/team', 409, { code: 'plan_in_use', tenants: 1 })
    await settle(() => document.querySelector('[data-plan="team"]') !== null, 'the list')
    await pickFromMenu(document.querySelector('[data-plan="team"]'), tp.deleteAsk)
    await settle(() => dlg() !== null, 'the dialog')
    await click(button(tp.delete, dlg()))
    await settle(() => dlg().textContent!.includes(tp.inUse(1)), 'the refusal')
  })
})

// An organization of the site's (the default organization has no plan: it follows the site's).
const OURS = '01TNOURSXX'

describe('the plan of a tenant', () => {
  it('asks before a change, lists the manual rules it clears, and says what was cleared', async () => {
    await open('/admin/tenants', (d) => {
      addPlan(d, 'team', 'Team')
      addTenant(d, 'ours', 'Ours')
      ownRule(d, OURS, 'quota.people', {
        value: 7,
        rules: [{ source: 'manual', value: 7, lower: null, inEffect: true }],
      })
    })
    // Changing the plan clears the manual rules; the server lists what it cleared.
    m!.fx.reply('PUT', '/api/admin/tenants/01TNOURSXX/plan', {
      plan: { slug: 'team', name: 'Team' },
      cleared: [{ key: 'quota.people', value: 7, lower: null }],
    })
    await openTenantPage(`${tt.list.open}: Ours`, tt.detail.tabs.plan)
    await settle(
      () => document.querySelector('[data-slot="tenant-plan"] option[value="team"]') !== null,
      'the plan block',
    )
    const select = document.querySelector<HTMLSelectElement>('[data-slot="tenant-plan"] select')!
    expect(button(tp.tenantPlan.change)!.hasAttribute('disabled')).toBe(true)
    await type(select, 'team')
    await click(button(tp.tenantPlan.change))
    await settle(() => document.querySelector('[data-slot="plan-change"]') !== null, 'the confirmation')
    // It lists what will go, and nothing is sent until it is confirmed.
    expect(dlg().querySelector('[data-slot="to-clear"] [data-key="quota.people"]')).not.toBeNull()
    expect(dlg().textContent).toContain(tp.tenantPlan.changeHelp)
    expect(writes('PUT', '/api/admin/tenants/01TNOURSXX/plan')).toHaveLength(0)
    await click(button(tp.tenantPlan.confirm, dlg()))
    await settle(() => document.querySelector('[data-slot="plan-change"]') === null, 'changed')
    expect(writes('PUT', '/api/admin/tenants/01TNOURSXX/plan')[0]).toEqual({ plan: 'team' })
    expect(document.querySelector('[data-slot="tenant-plan"]')!.textContent).toContain(
      tp.tenantPlan.cleared(tt.settings.names['quota.people']),
    )
  })
})

describe('a plan that switches off a feature the tenant uses', () => {
  it('shows what stops, asks for the count, and sends the change again with the confirmation', async () => {
    await open('/admin/tenants', (d) => {
      addPlan(d, 'basic', 'Basic', { rules: { 'features.domains': { value: false, lower: { mode: 'lock' } } } })
      addTenant(d, 'ours', 'Ours')
      d.admin.domains[OURS] = [newDomain('acme.example', '2026-11-20T08:00:00Z', '2026-11-20T08:00:00Z')]
    })
    await openTenantPage(`${tt.list.open}: Ours`, tt.detail.tabs.plan)
    await settle(
      () => document.querySelector('[data-slot="tenant-plan"] option[value="basic"]') !== null,
      'the plan block',
    )
    await type(document.querySelector<HTMLSelectElement>('[data-slot="tenant-plan"] select')!, 'basic')
    await click(button(tp.tenantPlan.change))
    await settle(() => document.querySelector('[data-slot="plan-change"]') !== null, 'the confirmation')
    await click(button(tp.tenantPlan.confirm, dlg()))
    await settle(
      () => document.querySelector('[data-slot="capability-plan"] [data-slot="plan-line"]') !== null,
      'the preview',
    )
    const box = document.querySelector<HTMLElement>('[role="dialog"]')!
    await type(box.querySelector<HTMLInputElement>('input')!, '1')
    await click(button(tdom.capability.confirm, box))
    await settle(() => document.querySelector('[data-slot="capability-plan"]') === null, 'the dialog closes')
    const puts = writes('PUT', '/api/admin/tenants/01TNOURSXX/plan')
    expect(puts.map((b) => b.confirm ?? null)).toEqual([null, expect.stringMatching(/^c_/)])
  })
})

describe('the plan change confirmation while the rules load', () => {
  it('cannot be confirmed until the tenant rules are read', async () => {
    await open(
      '/admin/tenants',
      (d) => {
        addPlan(d, 'team', 'Team')
        addTenant(d, 'ours', 'Ours')
      },
      (method, url) => (method === 'GET' && url.startsWith('/api/admin/tenants/01TNOURSXX/settings') ? 400 : 0),
    )
    await openTenantPage(`${tt.list.open}: Ours`, tt.detail.tabs.plan)
    await settle(
      () => document.querySelector('[data-slot="tenant-plan"] option[value="team"]') !== null,
      'the plan block',
    )
    await type(document.querySelector<HTMLSelectElement>('[data-slot="tenant-plan"] select')!, 'team')
    await click(button(tp.tenantPlan.change))
    await settle(() => document.querySelector('[data-slot="plan-change"]') !== null, 'the confirmation')
    expect(dlg().querySelector('[data-slot="rules-loading"]')).not.toBeNull()
    expect(dlg().querySelector('[data-slot="nothing-to-clear"]')).toBeNull()
    expect(button(tp.tenantPlan.confirm, dlg())!.hasAttribute('disabled')).toBe(true)
    await settle(() => dlg().querySelector('[data-slot="rules-loading"]') === null, 'the rules')
    expect(button(tp.tenantPlan.confirm, dlg())!.hasAttribute('disabled')).toBe(false)
    expect(writes('PUT', '/api/admin/tenants/01TNOURSXX/plan')).toHaveLength(0)
  })
})

describe('the site settings', () => {
  it('are split into tabs, and in a tab grouped by the first word of their key, one section for each', async () => {
    await open('/admin/settings/records')
    await settle(() => document.querySelector('[data-slot="setting-group"]') !== null, 'the groups')
    await openRows()
    const groups = [...document.querySelectorAll('[data-slot="setting-group"]')].map((g) =>
      g.getAttribute('data-group'),
    )
    expect(groups.slice(0, 3)).toEqual(['legal', 'moderation', 'daily'])
    // Each row is in the section of its key's prefix.
    const row = document.querySelector('[data-slot="setting-row"][data-key="daily.languages"]')!
    expect(row.closest('[data-slot="setting-group"]')!.getAttribute('data-group')).toBe('daily')
    // The sections are drawn one under the other: there is no strip of them to jump between.
    expect(document.querySelector('[data-slot="setting-groups"]')).toBeNull()
  })
})
